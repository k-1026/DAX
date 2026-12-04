-- 20261201050000_scoring_v1_speed 되돌리기: 이전(매물 1건씩) 계산 방식으로 돌린다. 점수 결과는 같고 속도만 느려진다.
-- 이전 scoring_recompute / scoring_use_signal 내용은 20261201040000_scoring_v1.sql 과 같다.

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
  for cat in select key from jsonb_each_text(p_cfg -> 'use_keywords') loop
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

create or replace function public.scoring_recompute()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ver record;
  inserted integer;
  per_category jsonb;
begin
  select id, version, config into ver from public.scoring_versions where status = 'active' limit 1;
  if ver.id is null then
    return jsonb_build_object('skipped', true, 'reason', '쓰는 점수 규칙(active)이 없음');
  end if;
  delete from public.listing_scores where version_id = ver.id;
  insert into public.listing_scores (listing_id, category_id, version_id, total_score, score_detail)
  select l.id, c.id, ver.id, (r ->> 'total')::numeric, r -> 'detail'
  from public.listings l
  cross join lateral (select public.scoring_use_signal(l.listing_data, ver.config) as signal) u
  cross join public.business_categories c
  cross join lateral (select public.scoring_score(l.listing_data, c.name, ver.config, u.signal) as r) s
  where l.status = 'active' and c.is_active and ver.config -> 'weights' ? c.name;
  get diagnostics inserted = row_count;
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

drop function if exists public.scoring_keyword_order(jsonb);

update public.scoring_versions set config = config - 'use_keyword_order' where version = 'v1-1201';
