-- 매물 상세 "점수 근거": 매물 하나의 업종별 점수와 항목별 점수(층·면적·역 거리 등)를 돌려준다(읽기 전용).
-- 점수 표(listing_scores)는 관리자만 읽을 수 있어서, 앱 서버가 이 함수로만 읽는다(scoring_categories와 같은 방식).
-- 활성 점수 버전 기준. 점수 버전이 없으면 items가 빈 목록.
-- 표·칸 변경 없음.
-- 되돌리기: supabase/rollback/20261202020000_listing_score_detail_rollback.sql
create function public.listing_score_detail(p_listing uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ver as (
    select id, version, config from public.scoring_versions where status = 'active' limit 1
  )
  select jsonb_build_object(
    'version', (select version from ver),
    'labels', coalesce((select config -> 'factor_labels' from ver), '{}'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'category_id', c.id,
               'category', c.name,
               'total', s.total_score,
               'factors', coalesce(s.score_detail -> 'factors', '{}'::jsonb),
               'coverage', s.score_detail -> 'coverage',
               'notes', coalesce(s.score_detail -> 'notes', '[]'::jsonb),
               'excluded', s.score_detail ->> 'excluded'
             ) order by s.total_score desc nulls last, c.display_order, c.id)
      from public.listing_scores s
      join public.business_categories c on c.id = s.category_id
      join public.listings l on l.id = s.listing_id
      where s.listing_id = p_listing
        and s.version_id = (select id from ver)
        and c.is_active
        and l.status = 'active'
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.listing_score_detail(uuid) from public, anon, authenticated;
grant execute on function public.listing_score_detail(uuid) to authenticated, service_role;
