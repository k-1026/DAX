-- 스코어링 v1 속도 개선: 점수 다시 계산(scoring_recompute)이 Supabase 화면 제한 시간(약 1분)을 넘던 문제
-- 원인: 매물 1건마다 용도 일치도 찾기 규칙 약 45개를 차례로 돌려, DB가 기억하는 규칙(32개)이 계속 밀려나 매번 새로 만들었다.
-- 고침: 규칙 하나를 모든 매물에 한꺼번에 적용한다(규칙마다 한 번만 만든다). 점수 계산 방식과 결과는 바꾸지 않는다.
-- 함께: 업종 말 찾는 순서를 classify_use.py와 같게 고정한다(use_keyword_order). jsonb는 글자 순서를 기억하지 않기 때문.
-- 되돌리기: supabase/rollback/20261201050000_scoring_v1_speed_rollback.sql

update public.scoring_versions
set config = config || '{"use_keyword_order": ["식음료", "소매", "뷰티", "의료", "운동시설", "교육", "사무업무", "공연문화"]}'::jsonb
where version = 'v1-1201';

-- 매물 1건용(시험·확인용). 업종 말 순서만 use_keyword_order 를 따르게 바꾼다.
create or replace function public.scoring_use_signal(p_data jsonb, p_cfg jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text := '';
  field text;
  rule jsonb;
  cats text[] := '{}';
  cat text;
begin
  for field in select jsonb_array_elements_text(p_cfg -> 'use_fit' -> 'fields') loop
    t := t || ' ' || coalesce(p_data ->> field, '');
  end loop;

  for rule in select jsonb_array_elements(p_cfg -> 'use_normalize') loop
    t := regexp_replace(t, rule ->> 0, rule ->> 1, 'g');
  end loop;

  for rule in select jsonb_array_elements(p_cfg -> 'use_compound') loop
    if t ~ (rule ->> 0) then
      if (rule ->> 1) <> '' and not (rule ->> 1) = any (cats) then
        cats := cats || (rule ->> 1);
      end if;
      t := regexp_replace(t, rule ->> 0, ' ', 'g');
    end if;
  end loop;

  for cat in select public.scoring_keyword_order(p_cfg) loop
    if t ~ (p_cfg -> 'use_keywords' ->> cat) then
      if not cat = any (cats) then
        cats := cats || cat;
      end if;
      t := regexp_replace(t, p_cfg -> 'use_keywords' ->> cat, ' ', 'g');
    end if;
  end loop;

  return jsonb_build_object('cats', to_jsonb(cats), 'multi', t ~ (p_cfg ->> 'use_multi'));
end;
$$;

-- 업종 말 찾는 순서: use_keyword_order 가 있으면 그 순서, 없으면 use_keywords 의 이름 순서
create function public.scoring_keyword_order(p_cfg jsonb)
returns setof text
language sql
immutable
set search_path = ''
as $$
  select value from jsonb_array_elements_text(p_cfg -> 'use_keyword_order')
  where p_cfg ? 'use_keyword_order'
  union all
  select key from jsonb_each_text(p_cfg -> 'use_keywords')
  where not p_cfg ? 'use_keyword_order';
$$;

-- 전체 다시 계산: 용도 일치도 신호를 "규칙 하나 → 모든 매물" 순서로 한꺼번에 만든 뒤 채점한다.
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
  field text;
  inserted integer;
  per_category jsonb;
begin
  select id, version, config into ver from public.scoring_versions where status = 'active' limit 1;
  if ver.id is null then
    return jsonb_build_object('skipped', true, 'reason', '쓰는 점수 규칙(active)이 없음');
  end if;
  -- 규칙 묶음은 표에 압축되어 저장된다. 한 번 풀어 둔 사본을 넘겨, 채점 2만여 번마다 다시 풀지 않게 한다.
  cfg := ver.config || '{}'::jsonb;

  create temporary table scoring_text (
    listing_id uuid primary key, data jsonb not null, t text not null default '', cats text[] not null default '{}', multi boolean
  ) on commit drop;

  insert into pg_temp.scoring_text (listing_id, data)
  select id, listing_data from public.listings where status = 'active';

  -- 글 모으기: scoring_use_signal 과 같은 모양(' ' + 칸1 + ' ' + 칸2)
  for field in select jsonb_array_elements_text(ver.config -> 'use_fit' -> 'fields') loop
    update pg_temp.scoring_text set t = t || ' ' || coalesce(data ->> field, '');
  end loop;

  for rule in select jsonb_array_elements(ver.config -> 'use_normalize') loop
    update pg_temp.scoring_text set t = regexp_replace(t, rule ->> 0, rule ->> 1, 'g') where t ~ (rule ->> 0);
  end loop;

  for rule in select jsonb_array_elements(ver.config -> 'use_compound') loop
    update pg_temp.scoring_text
    set cats = case when (rule ->> 1) <> '' and not (rule ->> 1) = any (cats) then cats || (rule ->> 1) else cats end,
        t = regexp_replace(t, rule ->> 0, ' ', 'g')
    where t ~ (rule ->> 0);
  end loop;

  for cat in select public.scoring_keyword_order(ver.config) loop
    pattern := ver.config -> 'use_keywords' ->> cat;
    update pg_temp.scoring_text
    set cats = case when not cat = any (cats) then cats || cat else cats end,
        t = regexp_replace(t, pattern, ' ', 'g')
    where t ~ pattern;
  end loop;

  update pg_temp.scoring_text set multi = t ~ (ver.config ->> 'use_multi');

  delete from public.listing_scores where version_id = ver.id;

  insert into public.listing_scores (listing_id, category_id, version_id, total_score, score_detail)
  select x.listing_id, c.id, ver.id, (r ->> 'total')::numeric, r -> 'detail'
  from pg_temp.scoring_text x
  cross join public.business_categories c
  cross join lateral (
    select public.scoring_score(x.data, c.name, cfg,
                                jsonb_build_object('cats', to_jsonb(x.cats), 'multi', x.multi)) as r
  ) s
  where c.is_active and ver.config -> 'weights' ? c.name;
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

revoke all on function public.scoring_keyword_order(jsonb) from public, anon, authenticated;
