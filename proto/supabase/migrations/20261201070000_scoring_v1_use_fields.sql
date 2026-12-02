-- 스코어링 v1 용도 일치도 칸 변경: '추천 용도 · 현재 용도' → '추천 용도 · 특징'
-- 근거: 스코어링 팀이 12/1 14:34 팀답을 고침(권혜림 브랜치 ba5f9be). 현재 용도 칸은 97%가 '공실'이라 업종 정보가 없음.
-- 팀답 규칙: 두 칸 중 한 곳이라도 업종 말이 있으면 100, 업종 말 없이 '다용도'가 있으면 50, 그 밖 25.
--           특징 칸은 위치 표현('병원 앞', '학원가 인근', '카페 하던 자리' 등)을 지우고 본다(classify_use.py LOCATION).
-- 칸마다 따로 본다: 위치 표현 지우기는 특징 칸에만 한다. 추천 용도의 '병원 입점 가능' 같은 말은 지우지 않는다(엔진과 같게).
-- 이미 적용한 20261201040000 / 050000 파일은 고치지 않는다. 적용 뒤  select public.scoring_recompute();  로 점수를 다시 계산한다.
-- 되돌리기: supabase/rollback/20261201070000_scoring_v1_use_fields_rollback.sql

update public.scoring_versions
set config = jsonb_set(config, '{use_fit,fields}', '["recommended_use", "features"]'::jsonb)
             || $location$
{
  "use_location": [
    "\\S*(이마트|홈플러스|롯데마트|하나로마트|[eE]마트|탑마트|식자재마트)\\S*",
    "\\S*(대학교?병원|대병원|파티마병원|의료원|동산병원|성모병원)\\S*",
    "[가-힣]{2,}(병원|의원|치과|약국|한의원|학원|마트|은행|식자재)\\s*(바로)?\\s*(앞|옆|뒤|인근|근처|부근|건너편|맞은편|근접|인접|도보|밀집|라인|상권|거리|골목|입점|있는|많은|하던|이었던|자리였)",
    "메디컬\\s*(타워|빌딩|건물)\\s*(옆|앞|인근)|(사무실|식당|학원|병원|음식점)\\s*등?\\s*(많음|다수|수요)|학원\\s*[\\.·,]\\s*학교|마트\\s*\\d층|식당\\s*가\\s*에",
    "(병원|의원|치과|약국|한의원|학원|마트|식당|술집|카페|편의점|음식점|사무실|다이소)(\\s*[,·]?\\s*(병원|의원|치과|약국|한의원|학원|마트|식당|술집|카페|편의점|음식점))*\\s*(이|가|들)?\\s*(바로)?\\s*(앞|옆|뒤|인근|근처|부근|건너편|맞은편|근접|인접|도보|밀집|라인|상권|거리|골목|입점|있는|많은|하던|이었던|자리였)",
    "(식당|학원|카페|술집|먹자|병원)\\s*가(?![가-힣A-Za-z0-9_])|(식당|학원|카페|술집|병원)가\\s*(위치|인근|밀집|거리|형성)",
    "(오피스|업무시설|사무실|학원|병원|카페|술집|식당|먹자)\\s*(및\\s*\\S+\\s*)?(상권|밀집|타운|거리|골목|라인)",
    "오피스텔|동사무소|야외음악당|음악당|APT|[Aa]pt|수영장|도서관|의료\\s*시설\\s*외",
    "(편의점|카페|학원|미용실|식당|음식점|병원|의원|헬스장|어린이집|사무실)\\s*(하던|이었던|으로\\s*사용|으로\\s*쓰던|자리)",
    "\\S*(체육|스포츠)\\s*센터\\s*(앞|옆|인근|건너편|맞은편)|\\S*운동장\\S*|구\\s+[가-힣]+장(?=,|\\s)|조명\\s*시설|[가-힣]+\\s*제외|(병의원|병원|학원|음식점|식당)\\s*상가\\s*밀집\\S*"
  ],
  "use_location_fields": [
    "features"
  ]
}
$location$::jsonb
where version = 'v1-1201';

-- 칸 하나의 글에서 업종 말을 찾는다. 반환: {"cats": [...], "multi": true/false}
create function public.scoring_use_signal_text(p_text text, p_cfg jsonb, p_location boolean)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text := coalesce(p_text, '');
  rule jsonb;
  pattern text;
  cats text[] := '{}';
  cat text;
begin
  for rule in select jsonb_array_elements(p_cfg -> 'use_normalize') loop
    t := regexp_replace(t, rule ->> 0, rule ->> 1, 'g');
  end loop;

  if p_location then
    for pattern in select jsonb_array_elements_text(coalesce(p_cfg -> 'use_location', '[]')) loop
      t := regexp_replace(t, pattern, ' ', 'g');
    end loop;
  end if;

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

-- 매물 1건(시험·확인용): 칸마다 따로 찾고 합친다. 업종은 어느 칸이든 걸리면, 다용도도 어느 칸이든 있으면.
create or replace function public.scoring_use_signal(p_data jsonb, p_cfg jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with per_field as (
    select public.scoring_use_signal_text(p_data ->> f.field, p_cfg,
             coalesce(p_cfg -> 'use_location_fields', '[]') ? f.field) as s
    from jsonb_array_elements_text(p_cfg -> 'use_fit' -> 'fields') f(field)
  )
  select jsonb_build_object(
    'cats', coalesce((select jsonb_agg(distinct c) from per_field, jsonb_array_elements_text(per_field.s -> 'cats') c), '[]'::jsonb),
    'multi', coalesce((select bool_or((s ->> 'multi')::boolean) from per_field), false));
$$;

-- 전체 다시 계산: 칸마다 한 줄씩 만들어 "규칙 하나 → 모든 줄" 순서로 찾은 뒤, 매물별로 합쳐 채점한다.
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

revoke all on function public.scoring_use_signal_text(text, jsonb, boolean) from public, anon, authenticated;
