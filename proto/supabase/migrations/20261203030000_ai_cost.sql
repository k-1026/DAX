-- AI 비용 기록: Gemini를 부를 때마다 목적·모델·토큰 수를 남기고, 관리자 "AI 사용량" 화면에 예상 비용(원)을 보여 준다.
-- 근거: 12/3 LLM 운영 점검표 "관찰 가능성: 토큰·비용 기록 없음" → B가 얼마나 돈이 나가는지 확인하기로 함
-- ai_usage(사람별 한도 계산용)와 따로 둔다: 주 1회 작업(리뷰 분류·개선 묶기)과 다시 묻기도 비용이 들기 때문.
-- 회원 번호·입력 글은 저장하지 않는다(토큰 수만).
-- 되돌리기: supabase/rollback/20261203030000_ai_cost_rollback.sql

-- 1. 호출 기록 ----------------------------------------------------------------
create table public.ai_calls (
  id             bigint generated always as identity primary key,
  created_at     timestamptz not null default now(),
  -- 한국 시간 날짜
  used_on        date not null default ((now() at time zone 'Asia/Seoul')::date),
  -- search_text: 문장으로 찾기·공실이 / review_classify: 리뷰 분류 1차 / review_check: 2차 확인 / improvement_group: 개선 후보 묶기
  purpose        text not null check (purpose in ('search_text', 'review_classify', 'review_check', 'improvement_group', 'other')),
  provider       text not null default 'google' check (char_length(provider) <= 40),
  model          text not null check (char_length(model) between 1 and 80),
  ok             boolean not null,
  input_tokens   integer not null default 0 check (input_tokens >= 0),
  output_tokens  integer not null default 0 check (output_tokens >= 0),
  -- 생각 토큰은 출력 요금으로 청구된다.
  thought_tokens integer not null default 0 check (thought_tokens >= 0)
);

create index ai_calls_used_on_idx on public.ai_calls (used_on);

alter table public.ai_calls enable row level security;
revoke all on public.ai_calls from anon, authenticated;

-- 2. 요금표(설정값): 달러/100만 토큰, 원/달러 환율 — 관리자 "설정값" 화면에서 볼 수 있다(바꿀 때는 update 문으로).
-- 12/3 Google 요금표 기준(유료 구간). 3.6 Flash는 12/31까지 할인가(0.75/3.75)가 있지만 넉넉하게 정가로 둔다.
-- 무료 구간을 쓰는 동안 실제 청구는 0원일 수 있다. 화면 금액은 "유료라면 이만큼"이라는 예상치다.
insert into public.app_settings (key, value, description) values
  ('ai.price.gemini-3.5-flash-lite.input',  '0.30', 'AI 요금: gemini-3.5-flash-lite 입력 (달러/100만 토큰)'),
  ('ai.price.gemini-3.5-flash-lite.output', '2.50', 'AI 요금: gemini-3.5-flash-lite 출력·생각 (달러/100만 토큰)'),
  ('ai.price.gemini-3.6-flash.input',       '1.50', 'AI 요금: gemini-3.6-flash 입력 (달러/100만 토큰)'),
  ('ai.price.gemini-3.6-flash.output',      '7.50', 'AI 요금: gemini-3.6-flash 출력·생각 (달러/100만 토큰)'),
  ('ai.krw_per_usd',                        '1400', 'AI 요금: 원/달러 환율')
on conflict (key) do nothing;

-- 3. 기록 함수: 서버(서비스 키)만 부른다 -----------------------------------------
create function public.ai_call_log(
  p_purpose text, p_model text, p_ok boolean,
  p_input integer, p_output integer, p_thought integer
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.ai_calls (purpose, model, ok, input_tokens, output_tokens, thought_tokens)
  values (
    case when p_purpose in ('search_text', 'review_classify', 'review_check', 'improvement_group') then p_purpose else 'other' end,
    left(coalesce(nullif(p_model, ''), 'unknown'), 80),
    coalesce(p_ok, false),
    greatest(coalesce(p_input, 0), 0), greatest(coalesce(p_output, 0), 0), greatest(coalesce(p_thought, 0), 0)
  );
$$;

revoke all on function public.ai_call_log(text, text, boolean, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.ai_call_log(text, text, boolean, integer, integer, integer) to service_role;

-- 4. 관리자 화면용 집계: 숫자 묶음만 돌려준다(줄을 다 보내지 않아 1,000줄 제한에 안 걸림) ---------
create function public.admin_ai_cost(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  month_start date := date_trunc('month', (now() at time zone 'Asia/Seoul'))::date;
  days integer := least(greatest(coalesce(p_days, 30), 1), 90);
  krw numeric := coalesce(public.pipeline_setting('ai.krw_per_usd'), 0);
  result jsonb;
begin
  if not public.is_admin() then
    raise exception '관리자만 볼 수 있습니다.' using errcode = '42501';
  end if;

  with priced as (
    select c.*,
      public.pipeline_setting('ai.price.' || c.model || '.input') as p_in,
      public.pipeline_setting('ai.price.' || c.model || '.output') as p_out
    from public.ai_calls c
    where c.used_on >= least(month_start, today - (days - 1))
  ), rows as (
    select *,
      case when p_in is null or p_out is null then null
           else (input_tokens * p_in + (output_tokens + thought_tokens) * p_out) / 1000000.0 * krw end as cost
    from priced
  ), sums as (
    select
      count(*) filter (where used_on = today) as calls_today,
      coalesce(sum(cost) filter (where used_on = today), 0) as cost_today,
      count(*) filter (where used_on >= month_start) as calls_month,
      coalesce(sum(cost) filter (where used_on >= month_start), 0) as cost_month,
      count(*) filter (where used_on > today - days) as calls_period,
      coalesce(sum(cost) filter (where used_on > today - days), 0) as cost_period,
      coalesce(sum(input_tokens + output_tokens + thought_tokens) filter (where used_on > today - days), 0) as tokens_period,
      count(*) filter (where used_on > today - days and not ok) as failed_period
    from rows
  )
  select jsonb_build_object(
    'days', days,
    'krw_per_usd', krw,
    'today', jsonb_build_object('calls', s.calls_today, 'cost', round(s.cost_today)),
    'month', jsonb_build_object('calls', s.calls_month, 'cost', round(s.cost_month)),
    'period', jsonb_build_object('calls', s.calls_period, 'cost', round(s.cost_period), 'tokens', s.tokens_period, 'failed', s.failed_period),
    'breakdown', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'purpose', purpose, 'model', model, 'calls', calls, 'input', input, 'output', output, 'thought', thought,
        'cost', case when priced then round(cost, 1) end
      ) order by cost desc nulls last, calls desc), '[]'::jsonb)
      from (
        select purpose, model, count(*) as calls, sum(input_tokens) as input, sum(output_tokens) as output,
               sum(thought_tokens) as thought, coalesce(sum(cost), 0) as cost, bool_and(cost is not null) as priced
        from rows where used_on > today - days group by purpose, model
      ) b
    ),
    'unpriced_models', (
      select coalesce(jsonb_agg(distinct model), '[]'::jsonb) from rows where used_on > today - days and cost is null
    ),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object('day', to_char(d.day, 'MM/DD'), 'cost', round(coalesce(c.cost, 0), 1), 'calls', coalesce(c.calls, 0)) order by d.day), '[]'::jsonb)
      from (select (today - g)::date as day from generate_series(0, days - 1) g) d
      left join (select used_on, sum(cost) as cost, count(*) as calls from rows group by used_on) c on c.used_on = d.day
    )
  ) into result
  from sums s;

  return result;
end;
$$;

revoke all on function public.admin_ai_cost(integer) from public, anon, authenticated;
grant execute on function public.admin_ai_cost(integer) to authenticated;
