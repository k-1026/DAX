-- [안전장치] 실서비스(uvepib)에서만 실행되게 막는 줄. 시험 DB(사라진 매물이 있음)에서 실행하면 오류를 내고 묶음 전체가 취소돼요.
do $guard$ begin
  if (select count(*) from public.listings where status = 'gone') > 0 then
    raise exception '여기는 시험 DB예요! 왼쪽 위 프로젝트를 dcmeoh-web''s Project(uvepib)로 바꾸고 다시 실행하세요.';
  end if;
end $guard$;

-- 실서비스(uvepib) 적용 묶음 D(스코어링): 저장소 new(fc50ac4)의 스코어링 migration 4개를 글자 그대로 순서대로 이어 붙임
-- 한 번에 Run 하면 하나의 묶음으로 처리돼요. 중간에 오류가 나면 이 묶음 전체가 취소돼요.
-- 들어 있는 파일(파일 · 지문 앞 12자리):
--   20261201040000_scoring_v1.sql · f34ee44a81fc
--   20261201050000_scoring_v1_speed.sql · 262c4894c5d4
--   20261201060000_scoring_categories.sql · 527bf01bbfcf
--   20261201070000_scoring_v1_use_fields.sql · 1ed07299592b


-- ===================== 20261201040000_scoring_v1.sql =====================
-- 스코어링 v1: 스코어링 팀 답(팀답_업종별_점수기준_1201.md, 권혜림 브랜치 data/09.스코어링/) 그대로 반영
-- 업종 8개, 점수 규칙 v1(active), 매물 × 업종 점수 계산 함수, 3일 갱신 때 자동 재계산.
-- 표·칸은 바꾸지 않는다. 이미 있는 business_categories / scoring_versions / listing_scores 를 채운다.
-- 지금 있는 매물 점수 채우기: 적용 뒤 SQL Editor에서  select public.scoring_recompute();  (B가 따로 실행)
-- 팀답에 없는 판단 3가지(역 거리 빈칸, 전체층, 건물 용도 빈칸)는 PR 설명에 C·D 확인 결과를 적는다.
-- 되돌리기: supabase/rollback/20261201040000_scoring_v1_rollback.sql

-- 1. 업종 8개 (화면 순서) ------------------------------------------------------------
insert into public.business_categories (name, display_order) values
  ('식음료', 1), ('소매', 2), ('뷰티', 3), ('공연문화', 4),
  ('사무업무', 5), ('교육', 6), ('의료', 7), ('운동시설', 8)
on conflict (name) do update set display_order = excluded.display_order, is_active = true;

-- 2. 점수 규칙 v1 -----------------------------------------------------------------
-- 규칙은 config(jsonb)에 통째로 둔다. 가중치를 바꾸면 함수는 그대로 두고 새 버전을 넣는다.
-- 항목 키: floor 층 · area 면적 · subway 지하철역 거리 · rent 임대료 부담 · value 가성비 · age 건물 연식 · use_fit 용도 일치도 · building 건물 용도
-- 층 점수 순서: [1층, 2층, 3층 이상, 지하]. 면적 점수: area_bounds 로 나눈 11구간.
do $check$
begin
  if exists (select 1 from public.scoring_versions where status = 'active' and version <> 'v1-1201') then
    raise exception '이미 쓰는 점수 규칙(active)이 있어요. 먼저 확인해 주세요.';
  end if;
end;
$check$;

insert into public.scoring_versions (version, engine_name, config, status, reason, approved_at)
values ('v1-1201', 'team_answer_1201', $config$
{
  "source": "스코어링 팀 답 2026-12-01 (권혜림 브랜치 data/09.스코어링/팀답_업종별_점수기준_1201.md)",
  "factor_labels": {"floor": "층", "area": "면적", "subway": "지하철역 거리", "rent": "임대료 부담", "value": "가성비",
                    "age": "건물 연식", "use_fit": "용도 일치도", "building": "건물 용도"},
  "weights": {
    "식음료":   {"floor": 13,   "area": 3,  "subway": 35, "rent": 12.2, "value": 12.8, "age": 4,    "use_fit": 11.6, "building": 8.4},
    "소매":     {"floor": 15,   "area": 2,  "subway": 35, "rent": 12.2, "value": 12.8, "age": 3,    "use_fit": 10.8, "building": 9.2},
    "뷰티":     {"floor": 2,    "area": 12, "subway": 35, "rent": 12.2, "value": 12.8, "age": 6,    "use_fit": 10.6, "building": 9.4},
    "공연문화": {"floor": 6,    "area": 21, "subway": 20, "rent": 17.1, "value": 17.9, "age": 3,    "use_fit": 7,    "building": 8},
    "사무업무": {"floor": 17.5, "area": 5,  "subway": 30, "rent": 17.1, "value": 17.9, "age": 2.5,  "use_fit": 6,    "building": 4},
    "교육":     {"floor": 13,   "area": 2,  "subway": 25, "rent": 14.7, "value": 15.3, "age": 5,    "use_fit": 14,   "building": 11},
    "의료":     {"floor": 4,    "area": 9,  "subway": 25, "rent": 9.8,  "value": 10.2, "age": 7,    "use_fit": 18.6, "building": 16.4},
    "운동시설": {"floor": 7.5,  "area": 12, "subway": 20, "rent": 14.7, "value": 15.3, "age": 10.5, "use_fit": 9.6,  "building": 10.4}
  },
  "floor_scores": {
    "식음료": [100, 39, 18, 62], "소매": [100, 27, 16, 56], "뷰티": [100, 90, 51, 82], "공연문화": [77, 100, 64, 91],
    "사무업무": [32, 80, 100, 51], "교육": [8, 72, 100, 40], "의료": [8, 60, 100, 28], "운동시설": [4, 76, 100, 50]
  },
  "area_bounds": [34.2, 43.3, 56.1, 69.6, 95.2, 119.5, 155.4, 212.1, 300.5, 397.6],
  "area_scores": {
    "식음료":   [62, 87, 100, 90, 85, 74, 60, 56, 48, 55, 40],
    "소매":     [77, 100, 88, 79, 81, 66, 56, 50, 35, 54, 90],
    "뷰티":     [79, 100, 80, 85, 64, 66, 53, 42, 19, 11, 5],
    "공연문화": [85, 100, 73, 93, 53, 70, 89, 63, 47, 66, 21],
    "사무업무": [47, 47, 45, 49, 68, 67, 92, 94, 98, 100, 89],
    "교육":     [11, 17, 24, 20, 44, 38, 58, 99, 80, 100, 60],
    "의료":     [0, 1, 5, 2, 6, 12, 22, 46, 59, 91, 100],
    "운동시설": [1, 4, 3, 4, 14, 21, 31, 54, 63, 100, 59]
  },
  "subway": [[163, 100], [355, 86], [633, 73]],
  "subway_by_category": {
    "의료": [[102, 100], [205, 42], [287, 38], [372, 34], [465, 27], [592, 24], [767, 25], [1030, 35], [1516, 30], [6242, 22]]
  },
  "subway_over_1km": {"default": 73, "의료": 30},
  "deposit_rate": 0.01,
  "rent": [[50.6, 100], [70, 90], [90, 80], [115, 70], [140, 60], [170, 50], [230, 40], [300, 30], [500, 20], [8800, 10]],
  "value_floor_median": [1.93, 1.15, 1.16, 1.06],
  "value": [[0.5, 100], [1.0, 50], [1.5, 25], [1.75, 0]],
  "age": [[3, 100], [8, 75], [12, 70], [18, 70], [23, 57], [29, 57], [32, 50], [37, 47]],
  "use_fit": {"explicit": 100, "multi": 50, "other": 25, "fields": ["recommended_use", "current_use"]},
  "use_normalize": [
    ["까페|카폐|커피솦|커피샾", "카페"], ["샾|샆|숖", "샵"], ["프렌차이[즈져저]|프랜차이[져저]", "프랜차이즈"], ["헬쓰", "헬스"],
    ["뷰타", "뷰티"], ["테닝", "태닝"], ["피시방|PC\\s*방|pc\\s*방|피씨방", "PC방"],
    ["[Pp]\\.?[Tt]\\s*샵|피티\\s*샵|피티", "PT샵"], ["(?<![A-Za-z])pt(?![A-Za-z])", "PT"], ["맛사지", "마사지"],
    ["병\\s*[.·,/]\\s*의원", "병의원"], ["센타", "센터"], ["학원원", "학원"]
  ],
  "use_compound": [
    ["스터디\\s*카페|북\\s*카페|독서실", "교육"],
    ["키즈\\s*카페|키즈\\s*룸|키즈\\s*업종|실내\\s*놀이터", ""],
    ["(애견|강아지)\\s*(유치원|호텔)|애견\\s*카페|애견\\s*미용|애견\\s*용품점?|애견\\s*샵|애견|반려\\s*동물|강아지\\s*유치원|동물\\s*병원", ""],
    ["요양\\s*병원", "의료"],
    ["(인터넷|온라인)\\s*쇼핑몰|쇼핑몰\\s*사무실|쇼핑몰", "사무업무"],
    ["(자동차|수입차|가구|대형)?\\s*전시\\s*(장|매장)", "소매"],
    ["골프\\s*(샵|용품|피팅)\\S*", "소매"],
    ["무인\\s*카페", "식음료"],
    ["무인\\s*(점포|매장|샵|상점|판매점?|판매장|편의점)|무인", "소매"],
    ["(음악|악기|댄스|보컬)\\s*연습실", "공연문화"],
    ["노래\\s*연습장|노래방|게임방|PC방|만화", ""],
    ["(음악|실용음악|미술|영어|수학|피아노|발레|댄스|무용|외국어|보습|입시|교과)\\s*학원", "교육"],
    ["부동산\\s*(사무실|중개|사무소)?|공인중개\\S*", "사무업무"],
    ["사무실\\s*겸?\\s*창고|창고\\s*겸?\\s*사무실", "사무업무"],
    ["주간\\s*보호\\s*(센터|시설)?|노유자\\s*시설|복지\\s*(시설|센터)|요양원|어린이집", ""],
    ["파티\\s*룸|공간\\s*대여업?", ""],
    ["피부\\s*과|피부\\s*비뇨기과", "의료"],
    ["배달\\s*대행", ""],
    ["의료\\s*기기\\S*|보청기", "소매"],
    ["발레", "교육"],
    ["점핑\\S*", "운동시설"]
  ],
  "use_keywords": {
    "식음료": "카페|커피|음식|식당|요식|외식|베이커리|제과|제빵|빵집|케[익이]크?집|술집|주점|호프|맥주|포차|이자카야|선술집|치킨|분식|김밥|휴게|고[깃기]집|횟집|레스토랑|브런치|디저트|빙수|아이스크림|패스트푸드|버거|테이크아웃|배달|한식|중식|일식|양식|외국식|한정식|중국집|국밥|국수|막창|돈[까가]스|파스타|샐러드|다방|루프탑|뷔페|요리|혼술|(?<![가-힣])[펍바](?![가-힣])",
    "소매": "소매|판매|매장|의류(?!관)|옷가게|패션|잡화|소품|편의점|마트|화장품|꽃집|플라워|휴대폰|핸드폰|통신(?!\\s*골목)|안경|대리점|쇼룸|편집\\s*샵|팝업|정육|식육|반찬|과일|농수산물|(?<!다)가구점?|가전(?!용)|조명(?!\\s*(수리|시설))|타이어|복권|다이소|굿즈|문구|악세사리|액세서리|야채|식자재|스토어",
    "뷰티": "미용|미장원|헤어|네일|에스테틱|뷰티|피부|속눈썹|왁싱|바버|반영구|타투|태닝|마사지|염색방|세신",
    "의료": "병원|의원|병의원|치과|한의원|메디컬|의료|클리닉|검진|[가-힣]*외과|[가-힣]*내과|소아과|안과|이비인후과|산부인과|비뇨기과|[가-힣]+의학과|소아청소년과|신경과",
    "운동시설": "요가|필라테스|피트니스|헬스|PT샵|(?<![A-Za-z])PT(?![A-Za-z])|체육|태권도|주짓수|복싱|골프|테니스|클라이밍|탁구|당구|농구|스포츠|운동|(?<![가-힣])짐(?![가-힣])|크로스핏|수영|볼링|배드민턴|검도|유도(?!인구)|합기도",
    "교육": "학원|교습|공부방|교육|스터디|과외|교과|외국어|유치원",
    "사무업무": "사무실|사무소|사무|오피스|업무|세무|회계|법무|변호사|노무사|행정사|건축사|법인|보험|금융|증권|은행(?!역)|영업소|본사|지사|회사|여행사|건설사|텔레마케팅|콜센터|사옥",
    "공연문화": "공연|소극장|연습실|스튜디오|갤러리|공방|작업실|전시|사진관|촬영|화실|아틀리에|댄스|무용"
  },
  "use_multi": "다용도|다용|다양도|다목적|업종\\s*무관|업종\\s*불문|모든\\s*업종|전\\s*업종|자유\\s*업종|어떤\\s*업종|아무\\s*업종|업종\\s*다양|다양\\s*한?\\s*업종|다양\\s*업종|다양한\\s*용도|용도\\s*다양|업종\\s*제한\\s*(없|[xX]|無)",
  "building_field": "building_use_class",
  "building_other": 80,
  "building_scores": {
    "제1종근린생활시설": {"식음료": 80, "소매": 100, "뷰티": 100, "공연문화": 80, "사무업무": 80, "교육": 80, "의료": 100, "운동시설": 80},
    "제2종근린생활시설": {"식음료": 100, "소매": 80, "뷰티": 80, "공연문화": 100, "사무업무": 100, "교육": 100, "의료": 80, "운동시설": 100},
    "근린생활시설":      {"식음료": 80, "소매": 80, "뷰티": 80, "공연문화": 80, "사무업무": 90, "교육": 90, "의료": 80, "운동시설": 80},
    "판매시설":          {"식음료": 40, "소매": 100, "뷰티": 40, "공연문화": 40, "사무업무": 40, "교육": 40, "의료": 40, "운동시설": 40},
    "업무시설":          {"식음료": 40, "소매": 40, "뷰티": 40, "공연문화": 40, "사무업무": 100, "교육": 40, "의료": 40, "운동시설": 40},
    "교육연구시설":      {"식음료": 80, "소매": 80, "뷰티": 80, "공연문화": 80, "사무업무": 80, "교육": 100, "의료": 80, "운동시설": 80},
    "의료시설":          {"식음료": 80, "소매": 100, "뷰티": 100, "공연문화": 40, "사무업무": 40, "교육": 80, "의료": 100, "운동시설": 40},
    "운동시설":          {"식음료": 60, "소매": 60, "뷰티": 60, "공연문화": 60, "사무업무": 60, "교육": 60, "의료": 60, "운동시설": 100},
    "자동차관련시설":    {"식음료": 40, "소매": 40, "뷰티": 40, "공연문화": 40, "사무업무": 40, "교육": 40, "의료": 40, "운동시설": 40},
    "공장":              {"식음료": 40, "소매": 40, "뷰티": 40, "공연문화": 40, "사무업무": 40, "교육": 40, "의료": 40, "운동시설": 40},
    "노유자시설":        {"식음료": 40, "소매": 40, "뷰티": 40, "공연문화": 40, "사무업무": 40, "교육": 40, "의료": 40, "운동시설": 40}
  },
  "min_coverage": 60
}
$config$::jsonb, 'active', '스코어링 팀 답(12/1) 반영. 매물 정보만 쓰는 간소판(상권·배후 수요·버스 제외)', now())
on conflict (version) do update
  set config = excluded.config, status = 'active', reason = excluded.reason, approved_at = excluded.approved_at;

-- 3. 계산 도우미 -----------------------------------------------------------------
-- 꺾은선 점수: pts = [[x, 점수], ...] (x 오름차순). 처음보다 작으면 첫 점수, 끝보다 크면 끝 점수, 사이는 직선.
create function public.scoring_interp(x numeric, pts jsonb)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  n integer := jsonb_array_length(pts);
  i integer;
  x0 numeric; y0 numeric; x1 numeric; y1 numeric;
begin
  if x is null or n = 0 then
    return null;
  end if;
  if x <= (pts -> 0 ->> 0)::numeric then
    return (pts -> 0 ->> 1)::numeric;
  end if;
  for i in 1 .. n - 1 loop
    x0 := (pts -> (i - 1) ->> 0)::numeric; y0 := (pts -> (i - 1) ->> 1)::numeric;
    x1 := (pts -> i ->> 0)::numeric;       y1 := (pts -> i ->> 1)::numeric;
    if x <= x1 then
      return y0 + (y1 - y0) * (x - x0) / nullif(x1 - x0, 0);
    end if;
  end loop;
  return (pts -> (n - 1) ->> 1)::numeric;
end;
$$;

-- 층 글자 → 0:1층 · 1:2층 · 2:3층 이상 · 3:지하. "전체층"처럼 알 수 없으면 null.
create function public.scoring_floor_band(p_floor text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_floor is null then null
    when replace(p_floor, ' ', '') like '지하%' then 3
    when replace(p_floor, ' ', '') ~ '^[0-9]+층$' then
      case substring(replace(p_floor, ' ', '') from '^[0-9]+')::integer
        when 0 then null when 1 then 0 when 2 then 1 else 2 end
  end;
$$;

-- 날짜 글자(YYYY-MM-DD) → date. 잘못된 날짜는 null.
create function public.scoring_date(p_text text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_text is null or p_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then
    return null;
  end if;
  return left(p_text, 10)::date;
exception when others then
  return null;
end;
$$;

-- 용도 일치도 신호: 추천 용도·현재 용도 글에서 업종 말과 '다용도' 말을 찾는다(classify_use.py v3 규칙).
-- 반환: {"cats": ["교육", ...], "multi": true/false}
create function public.scoring_use_signal(p_data jsonb, p_cfg jsonb)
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

  -- 합성어 먼저: 찾으면 그 업종(빈 글자면 8업종 밖)으로 보고 글에서 지운다.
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

-- 4. 매물 1건 × 업종 1개 점수 ------------------------------------------------------------
-- 반환: {"total": 총점(소수 1자리) 또는 null, "detail": {...}}
-- 빈 항목은 빼고 남은 항목의 가중치 합으로 다시 나눈다(팀답 ③). 반영된 가중치 합이 60 미만이면 제외.
create function public.scoring_score(p_data jsonb, p_category text, p_cfg jsonb, p_signal jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  w jsonb := p_cfg -> 'weights' -> p_category;
  band integer := public.scoring_floor_band(p_data ->> 'floor');
  area numeric := public.pipeline_num(p_data ->> 'area_m2');
  rent numeric := public.pipeline_num(p_data ->> 'rent');
  deposit numeric := public.pipeline_num(p_data ->> 'deposit');
  station numeric := public.pipeline_num(p_data ->> 'station_distance_m');
  has_coord boolean := public.pipeline_num(p_data ->> 'lat') is not null and public.pipeline_num(p_data ->> 'lng') is not null;
  built date := public.scoring_date(p_data ->> 'approval_date');
  building text := nullif(btrim(coalesce(p_data ->> (p_cfg ->> 'building_field'), '')), '');
  converted numeric;
  scores jsonb := '{}';
  notes text[] := '{}';
  factor text;
  weight numeric;
  score numeric;
  used numeric := 0;
  total_weight numeric := 0;
  weighted numeric := 0;
  factors jsonb := '{}';
  excluded text;
begin
  if w is null then
    return jsonb_build_object('total', null, 'detail', jsonb_build_object('excluded', 'unknown_category'));
  end if;

  -- 층
  if band is not null then
    scores := scores || jsonb_build_object('floor', (p_cfg -> 'floor_scores' -> p_category ->> band)::numeric);
  else
    notes := array_append(notes, 'floor_unknown');
  end if;

  -- 면적: 구간 경계보다 크거나 같은 개수 = 구간 번호
  if area > 0 then
    scores := scores || jsonb_build_object('area', (p_cfg -> 'area_scores' -> p_category ->> (
      select count(*)::integer from jsonb_array_elements_text(p_cfg -> 'area_bounds') b where area >= b::numeric))::numeric);
  end if;

  -- 지하철역 거리. 역 거리가 비었는데 좌표가 있으면 "1km 넘음". 좌표도 없으면 추천에서 제외.
  if station is not null then
    scores := scores || jsonb_build_object('subway',
      public.scoring_interp(station, coalesce(p_cfg -> 'subway_by_category' -> p_category, p_cfg -> 'subway')));
  elsif has_coord then
    scores := scores || jsonb_build_object('subway',
      coalesce(p_cfg -> 'subway_over_1km' ->> p_category, p_cfg -> 'subway_over_1km' ->> 'default')::numeric);
    notes := array_append(notes, 'subway_over_1km');
  else
    excluded := 'no_location';
  end if;

  -- 임대료 부담: 환산 월세 = 월세 + 보증금 × 1% (관리비 제외)
  if rent is not null and deposit is not null then
    converted := rent + deposit * (p_cfg ->> 'deposit_rate')::numeric;
    scores := scores || jsonb_build_object('rent', public.scoring_interp(converted, p_cfg -> 'rent'));
    -- 가성비: ㎡당 환산 월세 ÷ 같은 층 대구 중앙값
    if area > 0 and band is not null then
      scores := scores || jsonb_build_object('value', public.scoring_interp(
        converted / area / (p_cfg -> 'value_floor_median' ->> band)::numeric, p_cfg -> 'value'));
    end if;
  end if;

  -- 건물 연식: 사용승인일부터 지난 햇수
  if built is not null then
    scores := scores || jsonb_build_object('age',
      public.scoring_interp(greatest((current_date - built) / 365.25, 0), p_cfg -> 'age'));
  end if;

  -- 용도 일치도: 빈칸도 빼지 않고 '그 밖' 점수
  scores := scores || jsonb_build_object('use_fit', (p_cfg -> 'use_fit' ->> case
    when p_signal -> 'cats' ? p_category then 'explicit'
    when (p_signal ->> 'multi')::boolean then 'multi'
    else 'other' end)::numeric);

  -- 건물 용도: 정보가 없으면 빼고 계산
  if building is not null then
    scores := scores || jsonb_build_object('building',
      coalesce(p_cfg -> 'building_scores' -> building ->> p_category, p_cfg ->> 'building_other')::numeric);
  else
    notes := array_append(notes, 'building_missing');
  end if;

  for factor, weight in select key, value::numeric from jsonb_each_text(w) loop
    total_weight := total_weight + weight;
    score := (scores ->> factor)::numeric;
    if score is not null then
      score := round(score, 1);
      used := used + weight;
      weighted := weighted + weight * score;
    end if;
    factors := factors || jsonb_build_object(factor, jsonb_build_object('score', score, 'weight', weight));
  end loop;

  if excluded is null and used < (p_cfg ->> 'min_coverage')::numeric then
    excluded := 'low_coverage';
  end if;

  return jsonb_build_object(
    'total', case when excluded is null and used > 0 then round(weighted / used, 1) end,
    'detail', jsonb_build_object(
      'factors', factors,
      'coverage', round(100 * used / nullif(total_weight, 0), 1),
      'notes', to_jsonb(notes),
      'excluded', excluded
    )
  );
end;
$$;

-- 5. 점수 다시 계산 (지금 쓰는 규칙으로 모든 활성 매물 × 업종) ----------------------------------
-- 지금 있는 매물에 처음 점수를 넣을 때와 3일 갱신 때 쓴다. 이 버전의 이전 점수는 지우고 새로 넣는다.
create function public.scoring_recompute()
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

-- 6. 3일 갱신 파이프라인의 점수 단계: 빈 자리를 실제 계산으로 바꾼다 ------------------------------
create or replace function public.pipeline_score(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.scoring_recompute();
end;
$$;

-- 7. 권한: 계산 함수는 서버(서비스 키)와 DB 관리자만 실행한다 -----------------------------------
revoke all on function public.scoring_interp(numeric, jsonb) from public, anon, authenticated;
revoke all on function public.scoring_floor_band(text) from public, anon, authenticated;
revoke all on function public.scoring_date(text) from public, anon, authenticated;
revoke all on function public.scoring_use_signal(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.scoring_score(jsonb, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.scoring_recompute() from public, anon, authenticated;
grant execute on function public.scoring_recompute() to service_role;

-- ===================== 20261201050000_scoring_v1_speed.sql =====================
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

-- ===================== 20261201060000_scoring_categories.sql =====================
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

-- ===================== 20261201070000_scoring_v1_use_fields.sql =====================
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
