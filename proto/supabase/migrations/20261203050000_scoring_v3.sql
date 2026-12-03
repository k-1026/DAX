-- 스코어링 v3: 권혜림 브랜치 v3 엔진(점수_v3_config.json, c064688)으로 앱 매물 점수를 바꾼다.
-- 근거: 12/3 디자인1 요청(v3 연결 6가지 확인) → B 결정 "오늘 v3로 맞추자"
-- v3는 버스·상권 활성도(200m 상가 수)·배후 수요(300m 인구)와 매물끼리 비교(가성비·임대료)를 써서 DB 함수로 옮기지 않고,
-- 엔진을 그대로 돌린 결과를 넣는다(proto/scripts/scoring-v3/). 이 파일은 넣을 자리와 도구만 만든다. 점수는 아직 v1 그대로다.
--
-- 순서 (B가 SQL Editor에서):
--   1) 이 파일 실행 → v3-1203 버전이 '대기(shadow)'로 생긴다. 화면은 아직 v1.
--   2) v3_load_1.sql, v3_load_2.sql ... 차례로 실행 → v3 점수가 대기 버전에 쌓인다.
--   3) select public.scoring_v3_finish();  → 업종별 순위를 매기고 건수를 보여 준다.
--   4) 켜기(아래 '켜기' SQL) → 검색·목록·상세가 한 번에 v3로 바뀐다.  되돌리기도 아래에 있다.
--
-- 표·칸은 바꾸지 않는다. 바뀌는 함수: scoring_recompute(엔진 계산 버전이면 건너뜀), listing_score_detail(그룹·교통 나눔 추가).
-- 되돌리기: supabase/rollback/20261203050000_scoring_v3_rollback.sql

-- 1. v3 버전 (대기) -----------------------------------------------------------------
-- weights = 업종별 항목 비중(%) = 그룹 가중치 × 그룹 안 비중 ÷ 100 (엔진 PRESET에서 그대로 뽑음, 합 100)
insert into public.scoring_versions (version, engine_name, config, status, reason)
values ('v3-1203', 'scoring_engine_v3', $config$
{
 "engine": "external",
 "source": "스코어링 엔진 v3 (권혜림 브랜치 data/scripts/scoring_engine.py, c064688) — 앱 매물로 미리 계산해 scoring_v3_load로 넣음",
 "factor_labels": {
  "rent_deposit": "임대료·보증금",
  "value": "가성비",
  "floor": "층",
  "area_fit": "면적 적합도",
  "age": "건물 연식",
  "transit": "교통",
  "commerce": "상권 활성도",
  "demand": "배후 수요",
  "use_fit": "용도 일치도",
  "building": "건물 용도"
 },
 "group_labels": {
  "cost": "비용",
  "space": "공간",
  "location": "입지",
  "fit": "업종 적합"
 },
 "group_factors": {
  "cost": [
   "rent_deposit",
   "value"
  ],
  "space": [
   "floor",
   "area_fit",
   "age"
  ],
  "location": [
   "transit",
   "commerce",
   "demand"
  ],
  "fit": [
   "use_fit",
   "building"
  ]
 },
 "transit_labels": {
  "subway": "지하철",
  "bus": "버스"
 },
 "transit_subway_share": 0.6,
 "weights": {
  "식음료": {
   "rent_deposit": 12.25,
   "value": 12.75,
   "floor": 13.0,
   "area_fit": 3.0,
   "age": 4.0,
   "transit": 14.0,
   "commerce": 10.5,
   "demand": 10.5,
   "use_fit": 11.6,
   "building": 8.4
  },
  "소매": {
   "rent_deposit": 12.25,
   "value": 12.75,
   "floor": 15.0,
   "area_fit": 2.0,
   "age": 3.0,
   "transit": 14.0,
   "commerce": 10.5,
   "demand": 10.5,
   "use_fit": 10.8,
   "building": 9.2
  },
  "뷰티": {
   "rent_deposit": 12.25,
   "value": 12.75,
   "floor": 2.0,
   "area_fit": 12.0,
   "age": 6.0,
   "transit": 14.0,
   "commerce": 10.5,
   "demand": 10.5,
   "use_fit": 10.6,
   "building": 9.4
  },
  "공연문화": {
   "rent_deposit": 17.15,
   "value": 17.85,
   "floor": 6.0,
   "area_fit": 21.0,
   "age": 3.0,
   "transit": 8.0,
   "commerce": 6.0,
   "demand": 6.0,
   "use_fit": 7.05,
   "building": 7.95
  },
  "사무업무": {
   "rent_deposit": 17.15,
   "value": 17.85,
   "floor": 17.5,
   "area_fit": 5.0,
   "age": 2.5,
   "transit": 12.0,
   "commerce": 9.0,
   "demand": 9.0,
   "use_fit": 6.0,
   "building": 4.0
  },
  "교육": {
   "rent_deposit": 14.7,
   "value": 15.3,
   "floor": 13.0,
   "area_fit": 2.0,
   "age": 5.0,
   "transit": 7.5,
   "commerce": 5.0,
   "demand": 12.5,
   "use_fit": 14.0,
   "building": 11.0
  },
  "의료": {
   "rent_deposit": 9.8,
   "value": 10.2,
   "floor": 4.0,
   "area_fit": 9.0,
   "age": 7.0,
   "transit": 10.0,
   "commerce": 7.5,
   "demand": 7.5,
   "use_fit": 18.55,
   "building": 16.45
  },
  "운동시설": {
   "rent_deposit": 14.7,
   "value": 15.3,
   "floor": 7.5,
   "area_fit": 12.0,
   "age": 10.5,
   "transit": 8.0,
   "commerce": 6.0,
   "demand": 6.0,
   "use_fit": 9.6,
   "building": 10.4
  }
 },
 "group_weights": {
  "식음료": {
   "cost": 25,
   "space": 20,
   "location": 35,
   "fit": 20
  },
  "소매": {
   "cost": 25,
   "space": 20,
   "location": 35,
   "fit": 20
  },
  "뷰티": {
   "cost": 25,
   "space": 20,
   "location": 35,
   "fit": 20
  },
  "공연문화": {
   "cost": 35,
   "space": 30,
   "location": 20,
   "fit": 15
  },
  "사무업무": {
   "cost": 35,
   "space": 25,
   "location": 30,
   "fit": 10
  },
  "교육": {
   "cost": 30,
   "space": 20,
   "location": 25,
   "fit": 25
  },
  "의료": {
   "cost": 20,
   "space": 20,
   "location": 25,
   "fit": 35
  },
  "운동시설": {
   "cost": 30,
   "space": 30,
   "location": 20,
   "fit": 20
  }
 },
 "min_coverage": 60
}
$config$::jsonb, 'shadow', '스코어링 엔진 v3 (12/3)')
on conflict (version) do nothing;

-- 2. 점수 넣기: 엔진 도구가 만든 묶음을 받는다 ----------------------------------------------------
-- 한 줄 = [매물번호, [버스 점수, 건물용도 추정 0/1], [업종 8개 × [총점, 비용·공간·입지·업종적합 그룹 점수,
--          임대료·보증금, 가성비, 층, 면적 적합도, 건물 연식, 교통, 상권 활성도, 배후 수요, 용도 일치도, 건물 용도,
--          지하철 점수, 반영률, 제외 이유]]]  (업종 순서: 식음료·소매·뷰티·공연문화·사무업무·교육·의료·운동시설)
-- 판매 중(active) 매물만 매물번호로 찾아 넣는다. 같은 줄을 다시 넣으면 덮어쓴다.
create function public.scoring_v3_load(p_rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ver record;
  cats text[] := array['식음료', '소매', '뷰티', '공연문화', '사무업무', '교육', '의료', '운동시설'];
  factor_keys text[] := array['rent_deposit', 'value', 'floor', 'area_fit', 'age', 'transit', 'commerce', 'demand', 'use_fit', 'building'];
  group_keys text[] := array['cost', 'space', 'location', 'fit'];
  inserted integer;
  unmatched integer;
begin
  select id, config into ver from public.scoring_versions where version = 'v3-1203';
  if ver.id is null then
    raise exception 'v3-1203 버전이 없습니다. 20261203050000_scoring_v3.sql을 먼저 실행하세요.';
  end if;

  create temporary table v3_rows on commit drop as
  select r ->> 0 as source_id, r -> 1 as common, r -> 2 as per
  from jsonb_array_elements(p_rows) r;

  select count(*) into unmatched from pg_temp.v3_rows v
  where not exists (select 1 from public.listings l where l.source_listing_id = v.source_id and l.status = 'active');

  insert into public.listing_scores (listing_id, category_id, version_id, total_score, score_detail)
  select l.id, c.id, ver.id,
         (x ->> 0)::numeric,
         jsonb_build_object(
           'factors', (select jsonb_object_agg(factor_keys[i], jsonb_build_object(
                          'score', (x ->> (4 + i))::numeric,
                          'weight', (ver.config -> 'weights' -> c.name ->> factor_keys[i])::numeric))
                       from generate_series(1, 10) i),
           'groups', (select jsonb_object_agg(group_keys[i], jsonb_build_object(
                         'score', (x ->> i)::numeric,
                         'weight', (ver.config -> 'group_weights' -> c.name ->> group_keys[i])::numeric))
                      from generate_series(1, 4) i),
           'transit', jsonb_build_object('subway', (x ->> 15)::numeric, 'bus', (v.common ->> 0)::numeric,
                                         'subway_share', (ver.config ->> 'transit_subway_share')::numeric),
           'coverage', (x ->> 16)::numeric,
           'notes', case when (v.common ->> 1) = '1' then '["building_estimated"]'::jsonb else '[]'::jsonb end,
           'excluded', x ->> 17)
  from pg_temp.v3_rows v
  join public.listings l on l.source_listing_id = v.source_id and l.status = 'active'
  cross join lateral generate_series(1, 8) k
  cross join lateral (select v.per -> (k - 1) as x) px
  join public.business_categories c on c.name = cats[k] and c.is_active
  on conflict (listing_id, category_id, version_id)
  do update set total_score = excluded.total_score, score_detail = excluded.score_detail;
  get diagnostics inserted = row_count;

  drop table pg_temp.v3_rows;
  return jsonb_build_object('version', 'v3-1203', 'rows', inserted, 'listings', jsonb_array_length(p_rows),
                            'not_found', unmatched);
end;
$$;

-- 3. 마무리: 업종별 순위와 건수 --------------------------------------------------------------
create function public.scoring_v3_finish()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ver_id bigint := (select id from public.scoring_versions where version = 'v3-1203');
  per_category jsonb;
  missing integer;
begin
  if ver_id is null then
    raise exception 'v3-1203 버전이 없습니다.';
  end if;

  update public.listing_scores s
  set rank_in_category = ranked.position
  from (
    select listing_id, category_id,
           rank() over (partition by category_id order by total_score desc) as position
    from public.listing_scores
    where version_id = ver_id and total_score is not null
  ) ranked
  where s.version_id = ver_id and s.listing_id = ranked.listing_id and s.category_id = ranked.category_id;

  update public.listing_scores set rank_in_category = null
  where version_id = ver_id and total_score is null;

  select coalesce(jsonb_object_agg(name, counts order by display_order), '{}') into per_category
  from (
    select c.name, c.display_order, jsonb_build_object(
             'scored', count(*) filter (where s.total_score is not null),
             'excluded', count(*) filter (where s.total_score is null),
             'average', round(avg(s.total_score), 1)) as counts
    from public.listing_scores s
    join public.business_categories c on c.id = s.category_id
    where s.version_id = ver_id
    group by c.name, c.display_order
  ) t;

  -- 판매 중인데 v3 점수가 없는 매물 (도구에 넣은 파일과 DB 매물이 다르면 생김)
  select count(*) into missing from public.listings l
  where l.status = 'active'
    and not exists (select 1 from public.listing_scores s where s.listing_id = l.id and s.version_id = ver_id);

  return jsonb_build_object('version', 'v3-1203', 'categories', per_category, 'active_without_score', missing);
end;
$$;

revoke all on function public.scoring_v3_load(jsonb) from public, anon, authenticated;
revoke all on function public.scoring_v3_finish() from public, anon, authenticated;

-- 4. 갱신 때 자동 계산: 엔진 계산 버전이면 건너뛴다 (v1으로 되돌리면 다시 자동 계산) ----------------------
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

  -- v3: 점수는 엔진(Python)으로 미리 계산해 scoring_v3_load로 넣는다. 여기서 다시 계산하면 그 점수를 지우게 되므로 건너뛴다.
  if cfg ->> 'engine' = 'external' then
    return jsonb_build_object('skipped', true, 'version', ver.version,
      'reason', '점수 버전이 엔진 계산(v3)이라 갱신 때 자동 계산하지 않음 — 새 매물 점수는 scoring-v3 도구로 다시 넣기');
  end if;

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


-- 5. 매물 상세 "점수 근거": 그룹 점수·교통(지하철·버스) 나눔·그룹 이름을 함께 돌려준다 ------------------
-- v1 점수에는 groups·transit이 없어서 null로 나온다(화면은 있으면 쓰고 없으면 지금처럼).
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
    'group_labels', (select config -> 'group_labels' from ver),
    'group_factors', (select config -> 'group_factors' from ver),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'category_id', c.id,
               'category', c.name,
               'total', s.total_score,
               'factors', coalesce(s.score_detail -> 'factors', '{}'::jsonb),
               'groups', s.score_detail -> 'groups',
               'transit', s.score_detail -> 'transit',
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

-- ----------------------------------------------------------------------------------------
-- 켜기 (3번까지 확인한 뒤 B가 따로 실행):
--   begin;
--   update public.scoring_versions set status = 'retired' where version = 'v1-1201' and status = 'active';
--   update public.scoring_versions set status = 'active', approved_at = now() where version = 'v3-1203';
--   commit;
-- v1으로 되돌리기 (v3 점수는 남겨 둠):
--   begin;
--   update public.scoring_versions set status = 'shadow' where version = 'v3-1203';
--   update public.scoring_versions set status = 'active' where version = 'v1-1201';
--   commit;
