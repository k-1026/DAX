-- 20261203050000_scoring_v3 되돌리기
-- v1을 다시 켜고, v3 버전과 v3 점수(listing_scores)를 지운다. v1 점수는 그대로 남아 있다.
-- 자동 계산 함수와 점수 근거 함수는 v3 전 모양(20261201070000 · 20261202020000)으로 돌린다.
begin;
update public.scoring_versions set status = 'shadow' where version = 'v3-1203';
update public.scoring_versions set status = 'active' where version = 'v1-1201'
  and not exists (select 1 from public.scoring_versions where status = 'active');
commit;

delete from public.scoring_versions where version = 'v3-1203';
drop function if exists public.scoring_v3_load(jsonb);
drop function if exists public.scoring_v3_finish();

create or replace function public.scoring_recompute()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ver record;
  cfg jsonb;
  rule jsonb;
  cat text;
  pattern text;
  inserted integer;
  per_category jsonb;
begin
  select id, version, config into ver from public.scoring_versions where status = 'active' limit 1;
  if ver.id is null then
    return jsonb_build_object('skipped', true, 'reason', '쓰는 점수 규칙(active)이 없음');
  end if;
  cfg := ver.config || '{}'::jsonb;

  create temporary table scoring_text (
    listing_id uuid not null, field text not null, location boolean not null,
    t text not null, cats text[] not null default '{}', multi boolean,
    primary key (listing_id, field)
  ) on commit drop;

  insert into pg_temp.scoring_text (listing_id, field, location, t)
  select l.id, f.field, coalesce(cfg -> 'use_location_fields', '[]') ? f.field, coalesce(l.listing_data ->> f.field, '')
  from public.listings l
  cross join jsonb_array_elements_text(cfg -> 'use_fit' -> 'fields') f(field)
  where l.status = 'active';

  for rule in select jsonb_array_elements(cfg -> 'use_normalize') loop
    update pg_temp.scoring_text set t = regexp_replace(t, rule ->> 0, rule ->> 1, 'g') where t ~ (rule ->> 0);
  end loop;

  for pattern in select jsonb_array_elements_text(coalesce(cfg -> 'use_location', '[]')) loop
    update pg_temp.scoring_text set t = regexp_replace(t, pattern, ' ', 'g') where location and t ~ pattern;
  end loop;

  for rule in select jsonb_array_elements(cfg -> 'use_compound') loop
    update pg_temp.scoring_text
    set cats = case when (rule ->> 1) <> '' and not (rule ->> 1) = any (cats) then cats || (rule ->> 1) else cats end,
        t = regexp_replace(t, rule ->> 0, ' ', 'g')
    where t ~ (rule ->> 0);
  end loop;

  for cat in select public.scoring_keyword_order(cfg) loop
    pattern := cfg -> 'use_keywords' ->> cat;
    update pg_temp.scoring_text
    set cats = case when not cat = any (cats) then cats || cat else cats end,
        t = regexp_replace(t, pattern, ' ', 'g')
    where t ~ pattern;
  end loop;

  update pg_temp.scoring_text set multi = t ~ (cfg ->> 'use_multi');

  delete from public.listing_scores where version_id = ver.id;

  insert into public.listing_scores (listing_id, category_id, version_id, total_score, score_detail)
  select l.id, c.id, ver.id, (r ->> 'total')::numeric, r -> 'detail'
  from public.listings l
  join (
    -- 매물별로 칸들을 합친다: 업종은 어느 칸이든, 다용도도 어느 칸이든
    select t1.listing_id,
           jsonb_build_object(
             'cats', coalesce((select jsonb_agg(distinct c) from pg_temp.scoring_text t2, unnest(t2.cats) c
                               where t2.listing_id = t1.listing_id), '[]'::jsonb),
             'multi', bool_or(t1.multi)) as signal
    from pg_temp.scoring_text t1
    group by t1.listing_id
  ) u on u.listing_id = l.id
  cross join public.business_categories c
  cross join lateral (select public.scoring_score(l.listing_data, c.name, cfg, u.signal) as r) s
  where l.status = 'active' and c.is_active and cfg -> 'weights' ? c.name;
  get diagnostics inserted = row_count;

  drop table pg_temp.scoring_text;

  update public.listing_scores s
  set rank_in_category = ranked.position
  from (
    select listing_id, category_id,
           rank() over (partition by category_id order by total_score desc) as position
    from public.listing_scores
    where version_id = ver.id and total_score is not null
  ) ranked
  where s.version_id = ver.id and s.listing_id = ranked.listing_id and s.category_id = ranked.category_id;

  select coalesce(jsonb_object_agg(name, counts order by display_order), '{}') into per_category
  from (
    select c.name, c.display_order, jsonb_build_object(
             'scored', count(*) filter (where s.total_score is not null),
             'excluded', count(*) filter (where s.total_score is null),
             'average', round(avg(s.total_score), 1)) as counts
    from public.listing_scores s
    join public.business_categories c on c.id = s.category_id
    where s.version_id = ver.id
    group by c.name, c.display_order
  ) t;

  return jsonb_build_object('version', ver.version, 'rows', inserted, 'categories', per_category);
end;
$$;


create or replace function public.listing_score_detail(p_listing uuid)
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
