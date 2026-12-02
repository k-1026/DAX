-- 검색 화면의 업종 목록: 업종 표는 관리자만 읽을 수 있어, 지역 목록(search_areas)처럼 읽기 전용 함수로 내준다.
-- 시험 DB에서 앱 서버(service_role)가 업종 표를 직접 읽지 못해(SELECT 권한 없음) 업종 칸이 안 보이던 문제를 고친다.
-- 표·칸 변경 없음. 업종 이름·번호·순서만 돌려준다.
-- 되돌리기: supabase/rollback/20261201060000_scoring_categories_rollback.sql

create function public.scoring_categories()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by display_order, id), '[]'::jsonb)
  from public.business_categories
  where is_active;
$$;

revoke all on function public.scoring_categories() from public, anon, authenticated;
grant execute on function public.scoring_categories() to authenticated, service_role;
