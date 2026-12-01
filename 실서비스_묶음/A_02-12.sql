-- 실서비스(uvepib) 적용 묶음 A: 저장소 new(ed9c46f)의 migration 파일 2~12번을 글자 그대로 순서대로 이어 붙임
-- 한 번에 Run 하면 하나의 묶음으로 처리돼요. 중간에 오류가 나면 이 묶음 전체가 취소돼요.
-- 들어 있는 파일(번호 · 파일 · 지문 앞 12자리):
--   2 · 20261119000100_account_withdrawal.sql · 2eabcc00af16
--   3 · 20261119000200_membership_tiers.sql · 688a4a3c4e7a
--   4 · 20261119000300_agent_pipeline.sql · 516ef7c499d7
--   5 · 20261119000400_mail.sql · 4c2232a302fb
--   6 · 20261119000500_monitoring.sql · 9736127a4e5b
--   7 · 20261119000600_listing_feedback.sql · b9c58e466046
--   8 · 20261119000700_feedback_analysis.sql · 9c0032fb20db
--   9 · 20261119000800_quality_reports.sql · 6bd3299908df
--   10 · 20261119000900_improvements.sql · 1089c7c38370
--   11 · 20261119001000_collection.sql · 439466db6ccb
--   12 · 20261119001100_search.sql · f1e64da2680b


-- ===================== 2번: 20261119000100_account_withdrawal.sql =====================
-- 3단계: 회원 탈퇴
-- 근거: 앱 개발/04_회원_동의_권한_규칙.md 6절
-- 되돌리기: supabase/rollback/20261119000100_account_withdrawal_rollback.sql

-- 1. 탈퇴 후에도 동의 기록을 보관할 수 있도록 회원과의 연결을 끊을 수 있게 한다.
alter table public.user_consents alter column user_id drop not null;
alter table public.user_consents drop constraint user_consents_user_id_fkey;
alter table public.user_consents
  add constraint user_consents_user_id_fkey
  foreign key (user_id) references public.profiles (id) on delete set null;

-- 회원 정보와 연결되지 않는 임의의 값. 같은 사람의 기록끼리만 묶는다.
alter table public.user_consents add column anonymized_ref uuid;

-- 2. 탈퇴 사유 통계. 누가 탈퇴했는지는 저장하지 않는다.
create table public.account_withdrawals (
  id           bigint generated always as identity primary key,
  reason_code  text check (
                 reason_code in (
                   'no_listing', 'poor_recommendation', 'hard_to_use',
                   'price', 'plan_changed', 'privacy', 'other'
                 )
               ),
  withdrawn_at timestamptz not null default now()
);

alter table public.account_withdrawals enable row level security;
revoke all on public.account_withdrawals from anon, authenticated;
grant select on public.account_withdrawals to authenticated;

create policy "관리자만 탈퇴 사유 조회"
  on public.account_withdrawals for select to authenticated
  using ((select public.is_admin()));

-- 3. 탈퇴 처리: 본인 계정만 삭제할 수 있다.
-- 로그인 계정을 지우면 회원 정보는 함께 삭제되고, 동의 기록은 익명으로 남는다.
create function public.withdraw_account(reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid := (select auth.uid());
  record_ref uuid := gen_random_uuid();
begin
  if target_id is null then
    raise exception '로그인이 필요합니다.' using errcode = '28000';
  end if;

  insert into public.account_withdrawals (reason_code) values (reason);

  update public.user_consents
  set anonymized_ref = record_ref,
      withdrawn_at = coalesce(withdrawn_at, now())
  where user_id = target_id;

  delete from auth.users where id = target_id;
end;
$$;

revoke all on function public.withdraw_account(text) from public, anon;
grant execute on function public.withdraw_account(text) to authenticated;

-- ===================== 3번: 20261119000200_membership_tiers.sql =====================
-- 3단계: 등급별 권한 (구독 상태, 한도 설정값, 등급 판단)
-- 근거: 앱 개발/03_데이터_설계서.md 3절 D·G묶음, 4절 등급별 접근 권한
-- 되돌리기: supabase/rollback/20261119000200_membership_tiers_rollback.sql

-- 1. 구독 상태 ----------------------------------------------------------------
-- 결제 기능을 만들 때 서버만 이 표를 변경한다. 사용자는 조회만 할 수 있다.
create table public.subscriptions (
  id                   bigint generated always as identity primary key,
  user_id              uuid not null references public.profiles (id) on delete cascade,
  status               text not null
                       check (status in ('active', 'past_due', 'canceled', 'expired')),
  current_period_start timestamptz not null,
  current_period_end   timestamptz not null,
  grace_until          timestamptz,
  canceled_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (current_period_end > current_period_start)
);

-- 이용 중인 구독은 회원당 1건만 둔다.
create unique index subscriptions_one_live_per_user
  on public.subscriptions (user_id)
  where status in ('active', 'past_due');

create index subscriptions_user_id_idx on public.subscriptions (user_id);

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;

create policy "본인 또는 관리자만 구독 상태 조회"
  on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- 2. 한도 설정값 --------------------------------------------------------------
-- 값이 null이면 제한 없음이다.
create table public.app_settings (
  key         text primary key,
  value       jsonb not null check (
                jsonb_typeof(value) = 'null'
                or (jsonb_typeof(value) = 'number' and (value #>> '{}')::numeric >= 0)
              ),
  description text not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null
);

create table public.app_setting_changes (
  id         bigint generated always as identity primary key,
  key        text not null references public.app_settings (key) on delete cascade,
  old_value  jsonb not null,
  new_value  jsonb not null,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);

insert into public.app_settings (key, value, description) values
  ('guest.listing_limit',           '3',    '비로그인 공개 매물 수'),
  ('guest.ai_total_limit',          '3',    '비로그인 AI 이용 횟수 (브라우저당 전체)'),
  ('guest.ai_daily_cap',            '300',  '비로그인 AI 전체 일일 상한'),
  ('member.saved_limit',            '3',    '로그인 회원 담기 한도'),
  ('member.compare_limit',          '2',    '로그인 회원 비교 한도'),
  ('member.ai_daily_limit',         '10',   '로그인 회원 AI 하루 이용 횟수'),
  ('subscriber.saved_limit',        'null', '구독 회원 담기 한도'),
  ('subscriber.compare_limit',      '5',    '구독 회원 비교 한도'),
  ('subscriber.ai_daily_limit',     '30',   '구독 회원 AI 하루 이용 횟수'),
  ('subscriber.mail_monthly_limit', '10',   '구독 회원 추천 메일 월 상한'),
  ('payment.grace_hours',           '24',   '결제 실패 후 유예 시간');

-- 값을 바꾸면 누가, 언제, 무엇을 바꿨는지 자동으로 남긴다.
create function public.record_setting_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  new.updated_by = (select auth.uid());
  insert into public.app_setting_changes (key, old_value, new_value, changed_by)
  values (old.key, old.value, new.value, (select auth.uid()));
  return new;
end;
$$;

revoke all on function public.record_setting_change() from public, anon, authenticated;

create trigger app_settings_record_change
  before update on public.app_settings
  for each row execute function public.record_setting_change();

alter table public.app_settings enable row level security;
alter table public.app_setting_changes enable row level security;

revoke all on public.app_settings from anon, authenticated;
revoke all on public.app_setting_changes from anon, authenticated;
grant select on public.app_settings to authenticated;
grant update (value) on public.app_settings to authenticated;
grant select on public.app_setting_changes to authenticated;

create policy "관리자만 설정값 조회"
  on public.app_settings for select to authenticated
  using ((select public.is_admin()));

create policy "관리자만 설정값 변경"
  on public.app_settings for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "관리자만 설정 변경 기록 조회"
  on public.app_setting_changes for select to authenticated
  using ((select public.is_admin()));

-- 3. 등급 판단 ----------------------------------------------------------------
-- guest: 비로그인 / member: 로그인 / subscriber: 구독 / admin: 관리자
create function public.current_tier()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then 'guest'
    when public.is_admin() then 'admin'
    when exists (
      select 1
      from public.subscriptions s
      where s.user_id = (select auth.uid())
        and (
          (s.status in ('active', 'canceled') and s.current_period_end > now())
          or (s.status = 'past_due' and s.grace_until > now())
        )
    ) then 'subscriber'
    else 'member'
  end;
$$;

revoke all on function public.current_tier() from public;
grant execute on function public.current_tier() to anon, authenticated;

-- 현재 사용자의 등급과 한도를 돌려준다. 다른 등급의 값은 돌려주지 않는다.
create function public.my_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  settings jsonb;
begin
  select jsonb_object_agg(key, value) into settings from public.app_settings;

  return case tier
    when 'guest' then jsonb_build_object(
      'tier', tier, 'listing_limit', settings -> 'guest.listing_limit',
      'saved_limit', 0, 'compare_limit', 0,
      'ai_limit', settings -> 'guest.ai_total_limit', 'ai_period', 'total',
      'early_access', false
    )
    when 'member' then jsonb_build_object(
      'tier', tier, 'listing_limit', null,
      'saved_limit', settings -> 'member.saved_limit',
      'compare_limit', settings -> 'member.compare_limit',
      'ai_limit', settings -> 'member.ai_daily_limit', 'ai_period', 'day',
      'early_access', false
    )
    when 'subscriber' then jsonb_build_object(
      'tier', tier, 'listing_limit', null,
      'saved_limit', settings -> 'subscriber.saved_limit',
      'compare_limit', settings -> 'subscriber.compare_limit',
      'ai_limit', settings -> 'subscriber.ai_daily_limit', 'ai_period', 'day',
      'early_access', true
    )
    else jsonb_build_object(
      'tier', tier, 'listing_limit', null,
      'saved_limit', null,
      'compare_limit', settings -> 'subscriber.compare_limit',
      'ai_limit', null, 'ai_period', 'day',
      'early_access', true
    )
  end;
end;
$$;

revoke all on function public.my_access() from public;
grant execute on function public.my_access() to anon, authenticated;

-- ===================== 4번: 20261119000300_agent_pipeline.sql =====================
-- 4단계 A: 매물 표, 실행 기록, 3일 갱신 파이프라인
-- 근거: 앱 개발/01_에이전트_AI서비스_제안.md, 앱 개발/03_데이터_설계서.md
-- 되돌리기: supabase/rollback/20261119000300_agent_pipeline_rollback.sql
-- 매물 항목(listing_data)은 첫 수집 후 확정한다. 지금 쓰는 칸 이름은 임시 형식이다.

-- 1. 기준값 -------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('pipeline.max_count_change_pct', '30', '수집 건수 변화 허용 범위 (%)'),
  ('pipeline.max_missing_pct',      '10', '필수 항목 누락 허용 비율 (%)'),
  ('pipeline.long_posting_days',    '60', '장기 게시 기준 (일)'),
  ('pipeline.price_outlier_pct',    '50', '같은 동·층 중앙값보다 저렴한 기준 (%)');

-- 2. 수집 회차와 매물 -----------------------------------------------------------
create table public.ingest_batches (
  id              uuid primary key default gen_random_uuid(),
  source          text not null,
  row_count       integer not null,
  previous_count  integer,
  change_rate     numeric,
  missing_rate    numeric,
  quality_status  text not null default 'pending'
                  check (quality_status in ('pending', 'passed', 'held', 'approved', 'rejected')),
  payload         jsonb,
  reviewed_by     uuid references public.profiles (id) on delete set null,
  reviewed_at     timestamptz,
  uploaded_at     timestamptz not null default now()
);

create table public.listings (
  id                uuid primary key default gen_random_uuid(),
  source            text not null,
  source_listing_id text not null,
  listing_data      jsonb not null default '{}',
  identity_key      text,
  score_inputs      jsonb,
  status            text not null default 'active'
                    check (status in ('active', 'gone', 'sold_out')),
  first_seen_at     timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),
  last_checked_at   timestamptz not null default now(),
  gone_at           timestamptz,
  public_at         timestamptz not null default now(),
  content_hash      text not null,
  unique (source, source_listing_id)
);

create index listings_status_idx on public.listings (status);
create index listings_identity_key_idx on public.listings (identity_key);

create table public.listing_versions (
  id             bigint generated always as identity primary key,
  listing_id     uuid not null references public.listings (id) on delete cascade,
  batch_id       uuid references public.ingest_batches (id) on delete set null,
  change_type    text not null check (change_type in ('new', 'changed', 'gone', 'relisted')),
  changed_fields jsonb,
  created_at     timestamptz not null default now()
);

create index listing_versions_listing_id_idx on public.listing_versions (listing_id);

create table public.listing_flags (
  id         bigint generated always as identity primary key,
  listing_id uuid not null references public.listings (id) on delete cascade,
  signal     text not null check (
               signal in ('duplicate', 'long_posting', 'relisted', 'price_outlier', 'use_mismatch')
             ),
  reason     text not null,
  flagged_at timestamptz not null default now(),
  cleared_at timestamptz,
  reappeared_within_30d boolean,
  evaluated_at timestamptz
);

create unique index listing_flags_one_active
  on public.listing_flags (listing_id, signal)
  where cleared_at is null;

-- 3. 스코어링 빈 자리. 방식이 정해지면 값을 채운다. ----------------------------------
create table public.business_categories (
  id            bigint generated always as identity primary key,
  name          text not null unique,
  display_order integer not null default 0,
  is_active     boolean not null default true
);

create table public.scoring_versions (
  id          bigint generated always as identity primary key,
  version     text not null unique,
  engine_name text not null,
  config      jsonb not null default '{}',
  status      text not null default 'shadow'
              check (status in ('shadow', 'active', 'retired', 'rejected')),
  reason      text,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  created_at  timestamptz not null default now()
);

create unique index scoring_versions_one_active
  on public.scoring_versions ((status))
  where status = 'active';

create table public.listing_scores (
  listing_id       uuid not null references public.listings (id) on delete cascade,
  category_id      bigint not null references public.business_categories (id) on delete cascade,
  version_id       bigint not null references public.scoring_versions (id) on delete cascade,
  total_score      numeric,
  rank_in_category integer,
  score_detail     jsonb not null default '{}',
  primary key (listing_id, category_id, version_id)
);

-- 4. 실행 기록 ----------------------------------------------------------------
create table public.agent_runs (
  id          uuid primary key default gen_random_uuid(),
  run_type    text not null check (run_type in ('refresh', 'weekly')),
  status      text not null default 'running'
              check (status in ('running', 'succeeded', 'failed', 'held', 'rejected')),
  batch_id    uuid references public.ingest_batches (id) on delete set null,
  summary     jsonb,
  error       text,
  started_at  timestamptz not null default now(),
  finished_at timestamptz
);

-- 같은 종류의 실행은 동시에 하나만 돌린다.
create unique index agent_runs_one_running
  on public.agent_runs (run_type)
  where status = 'running';

create table public.agent_steps (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references public.agent_runs (id) on delete cascade,
  step_key    text not null,
  step_order  integer not null,
  status      text not null default 'pending'
              check (status in ('pending', 'running', 'succeeded', 'skipped', 'held', 'failed')),
  attempts    integer not null default 0,
  result      jsonb,
  error       text,
  started_at  timestamptz,
  finished_at timestamptz,
  unique (run_id, step_key)
);

create table public.agent_events (
  id         bigint generated always as identity primary key,
  step_id    uuid not null references public.agent_steps (id) on delete cascade,
  level      text not null check (level in ('info', 'warn', 'error')),
  message    text not null,
  created_at timestamptz not null default now()
);

-- 5. 권한: 일반 사용자는 이 표들을 직접 읽거나 쓸 수 없다. -----------------------------
do $grants$
declare
  table_name text;
begin
  foreach table_name in array array[
    'ingest_batches', 'listings', 'listing_versions', 'listing_flags',
    'business_categories', 'scoring_versions', 'listing_scores',
    'agent_runs', 'agent_steps', 'agent_events'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from anon, authenticated', table_name);
    execute format(
      'create policy "관리자만 조회" on public.%I for select to authenticated using ((select public.is_admin()))',
      table_name
    );
    if table_name <> 'ingest_batches' then
      execute format('grant select on public.%I to authenticated', table_name);
    end if;
  end loop;
end;
$grants$;

-- 수집 원본(payload)은 관리자 화면에도 내려보내지 않는다.
grant select (
  id, source, row_count, previous_count, change_rate, missing_rate,
  quality_status, reviewed_by, reviewed_at, uploaded_at
) on public.ingest_batches to authenticated;

-- 6. 보조 함수 ----------------------------------------------------------------
create function public.pipeline_num(value text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when value ~ '^-?[0-9]+([.][0-9]+)?$' then value::numeric end;
$$;

create function public.pipeline_setting(setting_key text)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select (value #>> '{}')::numeric from public.app_settings where key = setting_key;
$$;

-- 같은 장소를 찾는 값. 좌표가 없으면 판단하지 않는다. 기준은 첫 수집 후 확정한다.
create function public.pipeline_identity_key(item jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when public.pipeline_num(item ->> 'lat') is null
      or public.pipeline_num(item ->> 'lng') is null then null
    else concat_ws(
      '|', item ->> 'gu', item ->> 'dong', item ->> 'floor', item ->> 'area_m2',
      round(public.pipeline_num(item ->> 'lat'), 4),
      round(public.pipeline_num(item ->> 'lng'), 4)
    )
  end;
$$;

-- 7. 실행 시작과 단계 기록 --------------------------------------------------------
create function public.pipeline_start_run(p_source text, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_batch uuid;
  new_run uuid;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception '매물 목록이 비어 있습니다.';
  end if;

  insert into public.ingest_batches (source, row_count, payload)
  values (p_source, jsonb_array_length(p_items), p_items)
  returning id into new_batch;

  insert into public.agent_runs (run_type, batch_id)
  values ('refresh', new_batch)
  returning id into new_run;

  insert into public.agent_steps (run_id, step_key, step_order)
  select new_run, step_key, step_order
  from unnest(array['quality_check', 'diff', 'validate', 'score'])
       with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

create function public.pipeline_step_begin(p_run uuid, p_step text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  step_status text;
begin
  select status into step_status
  from public.agent_steps
  where run_id = p_run and step_key = p_step
  for update;

  if not found then
    raise exception '없는 단계입니다: %', p_step;
  end if;
  -- 이미 성공한 단계는 다시 실행하지 않는다.
  if step_status in ('succeeded', 'skipped') then
    return false;
  end if;

  update public.agent_runs
  set status = 'running', error = null, finished_at = null
  where id = p_run;

  update public.agent_steps
  set status = 'running', attempts = attempts + 1, started_at = now(), error = null
  where run_id = p_run and step_key = p_step;

  return true;
end;
$$;

create function public.pipeline_step_finish(
  p_run uuid,
  p_step text,
  p_status text,
  p_result jsonb default null,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_step uuid;
begin
  if p_status not in ('succeeded', 'skipped', 'held', 'failed', 'retry') then
    raise exception '잘못된 단계 상태입니다: %', p_status;
  end if;

  update public.agent_steps
  set status = case p_status when 'retry' then 'pending' else p_status end,
      result = p_result,
      error = p_error,
      finished_at = now()
  where run_id = p_run and step_key = p_step
  returning id into target_step;

  insert into public.agent_events (step_id, level, message)
  values (
    target_step,
    case when p_status in ('failed', 'retry') then 'error'
         when p_status = 'held' then 'warn'
         else 'info' end,
    concat_ws(': ', p_step || ' ' || p_status, p_error)
  );

  if p_status = 'failed' then
    update public.agent_runs
    set status = 'failed', error = p_error, finished_at = now()
    where id = p_run;
  elsif p_status = 'held' then
    update public.agent_runs
    set status = 'held', finished_at = now()
    where id = p_run;
  elsif p_status <> 'retry' and not exists (
    select 1 from public.agent_steps
    where run_id = p_run and status not in ('succeeded', 'skipped')
  ) then
    update public.agent_runs r
    set status = 'succeeded',
        finished_at = now(),
        summary = (
          select jsonb_object_agg(step_key, result)
          from public.agent_steps
          where run_id = p_run
        )
    where r.id = p_run;

    -- 처리가 끝난 수집 원본은 DB에 남기지 않는다.
    update public.ingest_batches b
    set payload = null
    from public.agent_runs r
    where r.id = p_run and b.id = r.batch_id;
  end if;
end;
$$;

-- 8. 수집 품질 검사 ------------------------------------------------------------
create function public.pipeline_quality_check(p_run uuid, p_required text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch public.ingest_batches%rowtype;
  previous integer;
  change_pct numeric;
  missing_pct numeric;
  verdict text;
begin
  select b.* into batch
  from public.ingest_batches b
  join public.agent_runs r on r.batch_id = b.id
  where r.id = p_run;

  select row_count into previous
  from public.ingest_batches
  where source = batch.source
    and id <> batch.id
    and quality_status in ('passed', 'approved')
  order by uploaded_at desc
  limit 1;

  if previous is not null and previous > 0 then
    change_pct := round(abs(batch.row_count - previous) * 100.0 / previous, 1);
  end if;

  select round(
    count(*) filter (
      where exists (
        select 1 from unnest(p_required) as field
        where coalesce(item ->> field, '') = ''
      )
    ) * 100.0 / count(*), 1
  ) into missing_pct
  from jsonb_array_elements(batch.payload) as item;

  verdict := case
    when change_pct >= public.pipeline_setting('pipeline.max_count_change_pct') then 'held'
    when missing_pct >= public.pipeline_setting('pipeline.max_missing_pct') then 'held'
    else 'passed'
  end;

  update public.ingest_batches
  set previous_count = previous,
      change_rate = change_pct,
      missing_rate = missing_pct,
      quality_status = verdict
  where id = batch.id;

  return jsonb_build_object(
    'status', verdict, 'row_count', batch.row_count, 'previous_count', previous,
    'change_pct', change_pct, 'missing_pct', missing_pct
  );
end;
$$;

-- 보류된 수집을 관리자가 승인하거나 반려한다.
create function public.pipeline_review_batch(p_batch uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_run uuid;
begin
  if not public.is_admin() then
    raise exception '관리자만 처리할 수 있습니다.' using errcode = '42501';
  end if;

  update public.ingest_batches
  set quality_status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      payload = case when p_approve then payload end
  where id = p_batch and quality_status = 'held';

  if not found then
    raise exception '보류 상태인 수집만 처리할 수 있습니다.';
  end if;

  select id into target_run from public.agent_runs where batch_id = p_batch;

  if p_approve then
    update public.agent_steps
    set status = 'succeeded', finished_at = now()
    where run_id = target_run and step_key = 'quality_check';
  else
    update public.agent_runs
    set status = 'rejected', finished_at = now()
    where id = target_run;
  end if;
end;
$$;

-- 9. 변화 비교: 신규, 변경, 나감, 재등록 ---------------------------------------------
create function public.pipeline_diff(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch public.ingest_batches%rowtype;
  item jsonb;
  sid text;
  next_status text;
  next_hash text;
  next_key text;
  current_row public.listings%rowtype;
  new_id uuid;
  fields jsonb;
  seen text[] := '{}';
  new_count integer := 0;
  changed_count integer := 0;
  relisted_count integer := 0;
  same_count integer := 0;
  gone_count integer := 0;
begin
  select b.* into batch
  from public.ingest_batches b
  join public.agent_runs r on r.batch_id = b.id
  where r.id = p_run;

  for item in select value from jsonb_array_elements(batch.payload) loop
    sid := item ->> 'id';
    continue when coalesce(sid, '') = '' or sid = any (seen);
    seen := array_append(seen, sid);

    next_status := case when item ->> 'status' = 'sold_out' then 'sold_out' else 'active' end;
    next_hash := md5(item::text);
    next_key := public.pipeline_identity_key(item);

    select * into current_row
    from public.listings
    where source = batch.source and source_listing_id = sid
    for update;

    if not found then
      insert into public.listings (source, source_listing_id, listing_data, identity_key, status, content_hash)
      values (batch.source, sid, item, next_key, next_status, next_hash)
      returning id into new_id;

      if next_key is not null and exists (
        select 1 from public.listings
        where identity_key = next_key and status = 'gone' and id <> new_id
      ) then
        insert into public.listing_versions (listing_id, batch_id, change_type)
        values (new_id, batch.id, 'relisted');
        relisted_count := relisted_count + 1;
      else
        insert into public.listing_versions (listing_id, batch_id, change_type)
        values (new_id, batch.id, 'new');
        new_count := new_count + 1;
      end if;
    elsif current_row.status = 'gone' then
      update public.listings
      set listing_data = item, identity_key = next_key, status = next_status,
          content_hash = next_hash, gone_at = null,
          last_seen_at = now(), last_checked_at = now()
      where id = current_row.id;

      insert into public.listing_versions (listing_id, batch_id, change_type)
      values (current_row.id, batch.id, 'relisted');
      relisted_count := relisted_count + 1;
    elsif current_row.content_hash <> next_hash then
      select jsonb_object_agg(
        field,
        jsonb_build_object('before', current_row.listing_data -> field, 'after', item -> field)
      ) into fields
      from (
        select jsonb_object_keys(current_row.listing_data) as field
        union
        select jsonb_object_keys(item)
      ) as keys
      where current_row.listing_data -> field is distinct from item -> field;

      update public.listings
      set listing_data = item, identity_key = next_key, status = next_status,
          content_hash = next_hash, last_seen_at = now(), last_checked_at = now()
      where id = current_row.id;

      insert into public.listing_versions (listing_id, batch_id, change_type, changed_fields)
      values (current_row.id, batch.id, 'changed', fields);
      changed_count := changed_count + 1;
    else
      update public.listings
      set last_seen_at = now(), last_checked_at = now()
      where id = current_row.id;
      same_count := same_count + 1;
    end if;
  end loop;

  with departed as (
    update public.listings
    set status = 'gone', gone_at = now(), last_checked_at = now()
    where source = batch.source
      and status <> 'gone'
      and not (source_listing_id = any (seen))
    returning id
  ), recorded as (
    insert into public.listing_versions (listing_id, batch_id, change_type)
    select id, batch.id, 'gone' from departed
    returning 1
  )
  select count(*) into gone_count from recorded;

  return jsonb_build_object(
    'new', new_count, 'changed', changed_count, 'relisted', relisted_count,
    'unchanged', same_count, 'gone', gone_count
  );
end;
$$;

-- 10. 검증: 확인이 필요한 매물 표시. 허위라고 단정하지 않는다. ----------------------------
create function public.pipeline_validate(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  long_days numeric := public.pipeline_setting('pipeline.long_posting_days');
  outlier_pct numeric := public.pipeline_setting('pipeline.price_outlier_pct');
  counts jsonb;
begin
  create temporary table pipeline_wanted (
    listing_id uuid, signal text, reason text
  ) on commit drop;

  insert into pg_temp.pipeline_wanted
  select l.id, 'duplicate',
         format('같은 장소로 보이는 매물이 %s건 있어 확인이 필요합니다.', d.total)
  from public.listings l
  join (
    select identity_key, count(*) as total
    from public.listings
    where status = 'active' and identity_key is not null
    group by identity_key
    having count(*) > 1
  ) d on d.identity_key = l.identity_key
  where l.status = 'active';

  insert into pg_temp.pipeline_wanted
  select id, 'long_posting',
         format('게시된 지 %s일이 지나 현재 공실인지 확인이 필요합니다.', days)
  from (
    select id, current_date - case
      when listing_data ->> 'posted_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        then (listing_data ->> 'posted_at')::date
      else first_seen_at::date
    end as days
    from public.listings
    where status = 'active'
  ) posted
  where days >= long_days;

  insert into pg_temp.pipeline_wanted
  select l.id, 'relisted', '같은 장소의 매물이 여러 번 다시 등록되어 확인이 필요합니다.'
  from public.listings l
  where l.status = 'active'
    and (
      select count(*)
      from public.listing_versions v
      join public.listings other on other.id = v.listing_id
      where v.change_type = 'relisted'
        and (other.id = l.id or (l.identity_key is not null and other.identity_key = l.identity_key))
    ) >= 2;

  insert into pg_temp.pipeline_wanted
  select b.id, 'price_outlier',
         format('같은 동·층 매물 중앙값보다 %s%% 저렴해 조건 확인이 필요합니다.',
                round((1 - b.unit_price / m.middle) * 100))
  from (
    select id, listing_data ->> 'dong' as dong, listing_data ->> 'floor' as floor,
           public.pipeline_num(listing_data ->> 'rent') / public.pipeline_num(listing_data ->> 'area_m2') as unit_price
    from public.listings
    where status = 'active' and public.pipeline_num(listing_data ->> 'area_m2') > 0
  ) b
  join (
    select listing_data ->> 'dong' as dong, listing_data ->> 'floor' as floor,
           percentile_cont(0.5) within group (
             order by (public.pipeline_num(listing_data ->> 'rent') / public.pipeline_num(listing_data ->> 'area_m2'))::double precision
           )::numeric as middle
    from public.listings
    where status = 'active' and public.pipeline_num(listing_data ->> 'area_m2') > 0
    group by 1, 2
    having count(*) >= 3
  ) m on m.dong = b.dong and m.floor = b.floor
  where b.unit_price <= m.middle * (1 - outlier_pct / 100);

  insert into pg_temp.pipeline_wanted
  select id, 'use_mismatch',
         format('건축물 용도가 %s(으)로 표시되어 입점 가능 여부 확인이 필요합니다.', listing_data ->> 'building_use_class')
  from public.listings
  where status = 'active'
    and listing_data ->> 'building_use_class' in ('단독주택', '공동주택');

  update public.listing_flags f
  set cleared_at = now()
  where f.cleared_at is null
    and not exists (
      select 1 from pg_temp.pipeline_wanted w
      where w.listing_id = f.listing_id and w.signal = f.signal
    );

  insert into public.listing_flags (listing_id, signal, reason)
  select listing_id, signal, reason from pg_temp.pipeline_wanted
  on conflict (listing_id, signal) where cleared_at is null
  do update set reason = excluded.reason;

  select coalesce(jsonb_object_agg(signal, total), '{}') into counts
  from (select signal, count(*) as total from pg_temp.pipeline_wanted group by signal) s;

  drop table pg_temp.pipeline_wanted;
  return counts;
end;
$$;

-- 11. 스코어링 빈 자리: 방식이 정해지면 이 함수의 내용을 교체한다. -------------------------
create function public.pipeline_score(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return jsonb_build_object('skipped', true, 'reason', '스코어링 방식 미정');
end;
$$;

-- 12. 함수 실행 권한: 서버의 서비스 키로만 실행한다. -----------------------------------
revoke all on function public.pipeline_num(text) from public, anon, authenticated;
revoke all on function public.pipeline_setting(text) from public, anon, authenticated;
revoke all on function public.pipeline_identity_key(jsonb) from public, anon, authenticated;
revoke all on function public.pipeline_start_run(text, jsonb) from public, anon, authenticated;
revoke all on function public.pipeline_step_begin(uuid, text) from public, anon, authenticated;
revoke all on function public.pipeline_step_finish(uuid, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.pipeline_quality_check(uuid, text[]) from public, anon, authenticated;
revoke all on function public.pipeline_diff(uuid) from public, anon, authenticated;
revoke all on function public.pipeline_validate(uuid) from public, anon, authenticated;
revoke all on function public.pipeline_score(uuid) from public, anon, authenticated;

grant execute on function public.pipeline_start_run(text, jsonb) to service_role;
grant execute on function public.pipeline_step_begin(uuid, text) to service_role;
grant execute on function public.pipeline_step_finish(uuid, text, text, jsonb, text) to service_role;
grant execute on function public.pipeline_quality_check(uuid, text[]) to service_role;
grant execute on function public.pipeline_diff(uuid) to service_role;
grant execute on function public.pipeline_validate(uuid) to service_role;
grant execute on function public.pipeline_score(uuid) to service_role;

revoke all on function public.pipeline_review_batch(uuid, boolean) from public, anon;
grant execute on function public.pipeline_review_batch(uuid, boolean) to authenticated;

-- ===================== 5번: 20261119000400_mail.sql =====================
-- 4단계 B: 선호 조건, 담기, 묶음 메일, 광고성 메일 규칙
-- 근거: 앱 개발/04_회원_동의_권한_규칙.md 8절, 앱 개발/00_근거_기능_매핑.md 3절
-- 되돌리기: supabase/rollback/20261119000400_mail_rollback.sql

-- 1. 선호 조건과 담기. 화면을 만들기 전까지 사용자는 조회만 할 수 있다. ---------------------
create table public.user_preferences (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  filters            jsonb not null default '{}',
  weight_adjustments jsonb,
  first_mail_sent_at timestamptz,
  updated_at         timestamptz not null default now()
);

create table public.saved_lists (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  name       text not null default '기본 목록',
  created_at timestamptz not null default now()
);

create index saved_lists_user_id_idx on public.saved_lists (user_id);

create table public.saved_listings (
  list_id    uuid not null references public.saved_lists (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  memo       text,
  saved_at   timestamptz not null default now(),
  primary key (list_id, listing_id)
);

-- 2. 메일 발송 기록 -------------------------------------------------------------
alter table public.user_consents add column last_reminded_at timestamptz;

create table public.email_sends (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references public.profiles (id) on delete set null,
  kind            text not null check (
                    kind in ('first_recommendation', 'subscriber_batch', 'unsubscribe_result', 'consent_reminder')
                  ),
  run_id          uuid references public.agent_runs (id) on delete set null,
  to_address      text,
  subject         text not null,
  status          text not null check (
                    status in ('queued', 'deferred', 'preview', 'sent', 'failed', 'suppressed')
                  ),
  scheduled_for   timestamptz,
  payload         jsonb,
  resend_id       text,
  error           text,
  sent_at         timestamptz,
  created_at      timestamptz not null default now()
);

-- 갱신 1회당 회원별 메일은 1통만 보낸다.
create unique index email_sends_one_per_run
  on public.email_sends (user_id, kind, run_id)
  where run_id is not null;

create index email_sends_user_month_idx on public.email_sends (user_id, kind, created_at);
create index email_sends_deferred_idx on public.email_sends (scheduled_for) where status = 'deferred';

create table public.email_send_items (
  send_id    uuid not null references public.email_sends (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  section    text not null check (section in ('new', 'changed', 'sold')),
  primary key (send_id, listing_id, section)
);

-- 탈퇴하면 발송 기록에서 받는 사람 주소와 메일 내용을 지운다.
create function public.clear_mail_address()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.email_sends
  set to_address = null,
      payload = null,
      status = case when status = 'deferred' then 'suppressed' else status end
  where user_id = old.id;
  return old;
end;
$$;

revoke all on function public.clear_mail_address() from public, anon, authenticated;

create trigger profiles_clear_mail_address
  before delete on public.profiles
  for each row execute function public.clear_mail_address();

-- 3. 권한 ---------------------------------------------------------------------
alter table public.user_preferences enable row level security;
alter table public.saved_lists enable row level security;
alter table public.saved_listings enable row level security;
alter table public.email_sends enable row level security;
alter table public.email_send_items enable row level security;

revoke all on public.user_preferences from anon, authenticated;
revoke all on public.saved_lists from anon, authenticated;
revoke all on public.saved_listings from anon, authenticated;
revoke all on public.email_sends from anon, authenticated;
revoke all on public.email_send_items from anon, authenticated;

grant select on public.user_preferences to authenticated;
grant select on public.saved_lists to authenticated;
grant select on public.saved_listings to authenticated;
grant select (id, user_id, kind, run_id, subject, status, scheduled_for, resend_id, error, sent_at, created_at)
  on public.email_sends to authenticated;
grant select on public.email_send_items to authenticated;

create policy "본인 선호 조건만 조회"
  on public.user_preferences for select to authenticated
  using (user_id = (select auth.uid()));

create policy "본인 담기 목록만 조회"
  on public.saved_lists for select to authenticated
  using (user_id = (select auth.uid()));

create policy "본인 담은 매물만 조회"
  on public.saved_listings for select to authenticated
  using (exists (
    select 1 from public.saved_lists l
    where l.id = list_id and l.user_id = (select auth.uid())
  ));

create policy "관리자만 발송 기록 조회"
  on public.email_sends for select to authenticated
  using ((select public.is_admin()));

create policy "관리자만 발송 매물 조회"
  on public.email_send_items for select to authenticated
  using ((select public.is_admin()));

-- 4. 파이프라인에 메일 단계를 추가한다. --------------------------------------------
create or replace function public.pipeline_start_run(p_source text, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_batch uuid;
  new_run uuid;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception '매물 목록이 비어 있습니다.';
  end if;

  insert into public.ingest_batches (source, row_count, payload)
  values (p_source, jsonb_array_length(p_items), p_items)
  returning id into new_batch;

  insert into public.agent_runs (run_type, batch_id)
  values ('refresh', new_batch)
  returning id into new_run;

  insert into public.agent_steps (run_id, step_key, step_order)
  select new_run, step_key, step_order
  from unnest(array['quality_check', 'diff', 'validate', 'score', 'mail'])
       with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

-- 5. 메일 대상 찾기 --------------------------------------------------------------
-- 조건 칸은 임시 형식이다. 조건을 하나도 저장하지 않은 회원에게는 새 매물을 보내지 않는다.
create function public.mail_listing_matches(filters jsonb, item jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select filters <> '{}'::jsonb
    and (not filters ? 'gu' or filters -> 'gu' ? (item ->> 'gu'))
    and (not filters ? 'dong' or filters -> 'dong' ? (item ->> 'dong'))
    and (not filters ? 'rent_max'
         or public.pipeline_num(item ->> 'rent') <= public.pipeline_num(filters ->> 'rent_max'))
    and (not filters ? 'deposit_max'
         or public.pipeline_num(item ->> 'deposit') <= public.pipeline_num(filters ->> 'deposit_max'))
    and (not filters ? 'area_min'
         or public.pipeline_num(item ->> 'area_m2') >= public.pipeline_num(filters ->> 'area_min'))
    and (not filters ? 'area_max'
         or public.pipeline_num(item ->> 'area_m2') <= public.pipeline_num(filters ->> 'area_max'));
$$;

create function public.mail_month_used(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.email_sends
  where user_id = p_user
    and kind = 'subscriber_batch'
    and status in ('queued', 'deferred', 'preview', 'sent')
    and date_trunc('month', created_at at time zone 'Asia/Seoul')
        = date_trunc('month', now() at time zone 'Asia/Seoul');
$$;

-- 갱신 1회에서 구독 회원별로 보낼 내용을 모은다.
create function public.mail_collect_batch(p_run uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with batch as (
    select batch_id from public.agent_runs where id = p_run
  ), changes as (
    select v.listing_id, v.change_type, v.changed_fields, l.status, l.listing_data
    from public.listing_versions v
    join public.listings l on l.id = v.listing_id
    where v.batch_id = (select batch_id from batch)
  ), recipients as (
    select p.id, p.contact_email, coalesce(pref.filters, '{}'::jsonb) as filters,
           public.mail_month_used(p.id) as used,
           public.pipeline_setting('subscriber.mail_monthly_limit')::integer as month_limit
    from public.profiles p
    left join public.user_preferences pref on pref.user_id = p.id
    where p.deleted_at is null
      and p.contact_email is not null
      and exists (
        select 1 from public.subscriptions s
        where s.user_id = p.id
          and (
            (s.status in ('active', 'canceled') and s.current_period_end > now())
            or (s.status = 'past_due' and s.grace_until > now())
          )
      )
      and exists (
        select 1 from public.user_consents c
        where c.user_id = p.id and c.consent_type = 'email' and c.withdrawn_at is null
      )
      and not exists (
        select 1 from public.email_sends e
        where e.user_id = p.id and e.kind = 'subscriber_batch' and e.run_id = p_run
      )
  ), built as (
    select r.*,
      (
        select coalesce(jsonb_agg(picked.card), '[]'::jsonb)
        from (
          select jsonb_build_object('listing_id', c.listing_id, 'data', c.listing_data) as card
          from changes c
          where c.change_type in ('new', 'relisted')
            and c.status = 'active'
            and public.mail_listing_matches(r.filters, c.listing_data)
          order by public.pipeline_num(c.listing_data ->> 'rent') nulls last, c.listing_id
          limit 5
        ) picked
      ) as new_items,
      (
        select count(*)::integer from changes c
        where c.change_type in ('new', 'relisted')
          and c.status = 'active'
          and public.mail_listing_matches(r.filters, c.listing_data)
      ) as new_total,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'listing_id', c.listing_id, 'data', c.listing_data, 'fields', c.changed_fields
        )), '[]'::jsonb)
        from changes c
        where c.change_type = 'changed' and c.status = 'active'
          and exists (
            select 1 from public.saved_listings s
            join public.saved_lists l on l.id = s.list_id
            where s.listing_id = c.listing_id and l.user_id = r.id
          )
      ) as changed_items,
      (
        select coalesce(jsonb_agg(jsonb_build_object('listing_id', c.listing_id, 'data', c.listing_data)), '[]'::jsonb)
        from changes c
        where c.status in ('gone', 'sold_out')
          and c.change_type in ('changed', 'gone')
          and exists (
            select 1 from public.saved_listings s
            join public.saved_lists l on l.id = s.list_id
            where s.listing_id = c.listing_id and l.user_id = r.id
          )
      ) as sold_items
    from recipients r
    where r.used < r.month_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', id, 'to', contact_email, 'used', used, 'month_limit', month_limit,
    'new', new_items, 'new_total', new_total, 'changed', changed_items, 'sold', sold_items
  )), '[]'::jsonb)
  from built
  where new_total > 0 or jsonb_array_length(changed_items) > 0 or jsonb_array_length(sold_items) > 0;
$$;

-- 6. 발송 기록 -----------------------------------------------------------------
-- 동시에 호출되어도 월 상한을 넘지 않도록 회원별로 잠근 뒤 확인한다.
create function public.mail_record_send(
  p_user uuid,
  p_kind text,
  p_run uuid,
  p_to text,
  p_subject text,
  p_status text,
  p_scheduled timestamptz default null,
  p_payload jsonb default null,
  p_items jsonb default '[]'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_send uuid;
begin
  perform pg_advisory_xact_lock(hashtext(p_user::text));

  if p_kind = 'subscriber_batch'
     and public.mail_month_used(p_user) >= public.pipeline_setting('subscriber.mail_monthly_limit') then
    return null;
  end if;

  insert into public.email_sends (user_id, kind, run_id, to_address, subject, status, scheduled_for, payload)
  values (p_user, p_kind, p_run, p_to, p_subject, p_status, p_scheduled, p_payload)
  on conflict (user_id, kind, run_id) where run_id is not null do nothing
  returning id into new_send;

  if new_send is null then
    return null;
  end if;

  insert into public.email_send_items (send_id, listing_id, section)
  select new_send, (entry ->> 'listing_id')::uuid, entry ->> 'section'
  from jsonb_array_elements(p_items) as entry
  on conflict do nothing;

  return new_send;
end;
$$;

create function public.mail_mark_result(
  p_send uuid,
  p_status text,
  p_resend_id text default null,
  p_error text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.email_sends
  set status = p_status,
      resend_id = p_resend_id,
      error = p_error,
      payload = null,
      sent_at = case when p_status = 'sent' then now() end
  where id = p_send;
$$;

-- 야간이라 미뤄 둔 메일 중 보낼 시각이 된 것. 그사이 거부한 회원의 메일은 취소한다.
create function public.mail_due_deferred()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  due jsonb;
begin
  update public.email_sends e
  set status = 'suppressed', payload = null
  where e.status = 'deferred'
    and e.kind = 'subscriber_batch'
    and not exists (
      select 1 from public.user_consents c
      where c.user_id = e.user_id and c.consent_type = 'email' and c.withdrawn_at is null
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'to', to_address, 'subject', subject, 'payload', payload
  )), '[]'::jsonb) into due
  from public.email_sends
  where status = 'deferred' and scheduled_for <= now();

  return due;
end;
$$;

-- 7. 수신 거부와 2년 주기 수신 동의 안내 -------------------------------------------
create function public.mail_unsubscribe(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
  address text;
begin
  update public.user_consents
  set withdrawn_at = now()
  where user_id = p_user and consent_type = 'email' and withdrawn_at is null;
  get diagnostics changed = row_count;

  update public.email_sends
  set status = 'suppressed', payload = null
  where user_id = p_user and status = 'deferred' and kind = 'subscriber_batch';

  select contact_email into address from public.profiles where id = p_user;

  return jsonb_build_object('changed', changed > 0, 'to', address);
end;
$$;

create function public.mail_due_consent_reminders()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', p.id, 'to', p.contact_email, 'agreed_at', c.agreed_at
  )), '[]'::jsonb)
  from public.user_consents c
  join public.profiles p on p.id = c.user_id
  where c.consent_type = 'email'
    and c.withdrawn_at is null
    and p.deleted_at is null
    and p.contact_email is not null
    and coalesce(c.last_reminded_at, c.agreed_at) <= now() - interval '2 years';
$$;

create function public.mail_mark_reminded(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.user_consents
  set last_reminded_at = now()
  where user_id = p_user and consent_type = 'email' and withdrawn_at is null;
$$;

-- 8. 함수 실행 권한: 서버의 서비스 키로만 실행한다. ------------------------------------
revoke all on function public.mail_listing_matches(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.mail_month_used(uuid) from public, anon, authenticated;
revoke all on function public.mail_collect_batch(uuid) from public, anon, authenticated;
revoke all on function public.mail_record_send(uuid, text, uuid, text, text, text, timestamptz, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.mail_mark_result(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.mail_due_deferred() from public, anon, authenticated;
revoke all on function public.mail_unsubscribe(uuid) from public, anon, authenticated;
revoke all on function public.mail_due_consent_reminders() from public, anon, authenticated;
revoke all on function public.mail_mark_reminded(uuid) from public, anon, authenticated;

grant execute on function public.mail_collect_batch(uuid) to service_role;
grant execute on function public.mail_record_send(uuid, text, uuid, text, text, text, timestamptz, jsonb, jsonb) to service_role;
grant execute on function public.mail_mark_result(uuid, text, text, text) to service_role;
grant execute on function public.mail_due_deferred() to service_role;
grant execute on function public.mail_unsubscribe(uuid) to service_role;
grant execute on function public.mail_due_consent_reminders() to service_role;
grant execute on function public.mail_mark_reminded(uuid) to service_role;

-- ===================== 6번: 20261119000500_monitoring.sql =====================
-- 4단계 B: 모니터링 (5분 점검, 경보 판단, 점검 기록)
-- 근거: 앱 개발/01_에이전트_AI서비스_제안.md A-2-3
-- 되돌리기: supabase/rollback/20261119000500_monitoring_rollback.sql

-- 1. 기준값 -------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('monitor.fail_streak',          '2',  '경보를 보내는 연속 실패 횟수'),
  ('monitor.slow_ms',              '3000', '느린 응답 기준 (밀리초)'),
  ('monitor.refresh_max_hours',    '78', '마지막 갱신 성공 후 경보까지 시간'),
  ('monitor.mail_success_min_pct', '95', '최근 24시간 메일 성공률 하한 (%)'),
  ('monitor.retention_days',       '30', '점검 기록 보관 기간 (일)'),
  ('monitor.weekly_max_days',      '8',  '주간 실행이 성공하지 않은 채 경보까지 일수');

-- 2. 점검 기록 -----------------------------------------------------------------
-- alert: 이 점검에서 경보 메일을 보냈으면 'opened', 복구 메일을 보냈으면 'resolved'
create table public.health_checks (
  id          bigint generated always as identity primary key,
  check_key   text not null check (
                check_key in ('site', 'site_slow', 'db', 'refresh_overdue', 'refresh_stuck', 'mail_failures', 'weekly_stuck')
              ),
  ok          boolean not null,
  response_ms integer,
  detail      text not null,
  error       text,
  alert       text check (alert in ('opened', 'resolved')),
  checked_at  timestamptz not null default now()
);

create index health_checks_key_idx on public.health_checks (check_key, id desc);
create index health_checks_checked_at_idx on public.health_checks (checked_at);

alter table public.health_checks enable row level security;
revoke all on public.health_checks from anon, authenticated;
grant select on public.health_checks to authenticated;

create policy "관리자만 점검 기록 조회"
  on public.health_checks for select to authenticated
  using ((select public.is_admin()));

-- 3. DB 안에서 확인하는 점검 ------------------------------------------------------
-- 회원 정보는 읽지 않고 건수와 상태만 돌려준다.
create function public.monitor_db_checks()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  max_hours numeric := public.pipeline_setting('monitor.refresh_max_hours');
  min_pct numeric := public.pipeline_setting('monitor.mail_success_min_pct');
  last_success timestamptz;
  hours numeric;
  latest record;
  step_error text;
  sent_count integer;
  failed_count integer;
  last_mail_error text;
  weekly_days numeric := public.pipeline_setting('monitor.weekly_max_days');
  latest_weekly record;
  last_weekly_success timestamptz;
  checks jsonb := '[]'::jsonb;
begin
  -- 3일 갱신 누락
  select max(finished_at) into last_success
  from public.agent_runs
  where run_type = 'refresh' and status = 'succeeded';

  if last_success is null then
    checks := checks || jsonb_build_object(
      'key', 'refresh_overdue', 'ok', true, 'detail', '아직 성공한 갱신이 없습니다.'
    );
  else
    hours := floor(extract(epoch from now() - last_success) / 3600);
    checks := checks || jsonb_build_object(
      'key', 'refresh_overdue',
      'ok', hours < max_hours,
      'detail', format('마지막 갱신 성공 후 %s시간 지남 (기준 %s시간)', hours, max_hours)
    );
  end if;

  -- 최근 갱신이 실패하거나 보류된 채 멈춤
  select id, status into latest
  from public.agent_runs
  where run_type = 'refresh'
  order by started_at desc
  limit 1;

  if latest.id is null or latest.status not in ('failed', 'held') then
    checks := checks || jsonb_build_object(
      'key', 'refresh_stuck', 'ok', true,
      'detail', coalesce('최근 갱신 상태: ' || latest.status, '아직 갱신 기록이 없습니다.')
    );
  else
    select s.step_key || ' 단계: ' || coalesce(s.error, '오류 내용 없음') into step_error
    from public.agent_steps s
    where s.run_id = latest.id and s.status in ('failed', 'held')
    order by s.step_order
    limit 1;

    checks := checks || jsonb_build_object(
      'key', 'refresh_stuck',
      'ok', false,
      'detail', case latest.status
                  when 'failed' then '최근 갱신이 실패한 채 멈춰 있습니다.'
                  else '최근 갱신이 관리자 승인을 기다리고 있습니다(보류).'
                end,
      'error', step_error
    );
  end if;

  -- 최근 24시간 메일 발송 성공률
  select count(*) filter (where status = 'sent'), count(*) filter (where status = 'failed')
  into sent_count, failed_count
  from public.email_sends
  where status in ('sent', 'failed')
    and created_at > now() - interval '24 hours';

  select error into last_mail_error
  from public.email_sends
  where status = 'failed' and created_at > now() - interval '24 hours'
  order by created_at desc
  limit 1;

  checks := checks || jsonb_build_object(
    'key', 'mail_failures',
    'ok', failed_count = 0 or sent_count * 100.0 / (sent_count + failed_count) >= min_pct,
    'detail', format(
      '최근 24시간 메일 %s통 중 실패 %s통 (성공률 %s%%, 기준 %s%%)',
      sent_count + failed_count, failed_count,
      case when sent_count + failed_count = 0 then 100
           else floor(sent_count * 100.0 / (sent_count + failed_count)) end,
      min_pct
    ),
    'error', last_mail_error
  );

  -- 주간 실행: 최근 실행이 실패했거나, 성공한 지 오래됨 (실행 자체가 멈춘 경우도 잡는다)
  select id, status, error into latest_weekly
  from public.agent_runs
  where run_type = 'weekly'
  order by started_at desc
  limit 1;

  select max(finished_at) into last_weekly_success
  from public.agent_runs
  where run_type = 'weekly' and status = 'succeeded';

  if latest_weekly.id is null then
    checks := checks || jsonb_build_object(
      'key', 'weekly_stuck', 'ok', true, 'detail', '아직 주간 실행 기록이 없습니다.'
    );
  elsif latest_weekly.status = 'failed' then
    checks := checks || jsonb_build_object(
      'key', 'weekly_stuck', 'ok', false,
      'detail', '최근 주간 실행이 실패했습니다.',
      'error', (
        select s.step_key || ' 단계: ' || coalesce(s.error, '오류 내용 없음')
        from public.agent_steps s
        where s.run_id = latest_weekly.id and s.status = 'failed'
        order by s.step_order
        limit 1
      )
    );
  elsif coalesce(last_weekly_success, (
          select min(started_at) from public.agent_runs where run_type = 'weekly'
        )) < now() - make_interval(days => weekly_days::integer) then
    checks := checks || jsonb_build_object(
      'key', 'weekly_stuck', 'ok', false,
      'detail', format('주간 실행이 %s일 넘게 성공하지 않았습니다.', weekly_days)
    );
  else
    checks := checks || jsonb_build_object(
      'key', 'weekly_stuck', 'ok', true,
      'detail', '최근 주간 실행 상태: ' || latest_weekly.status
    );
  end if;

  return jsonb_build_object('checks', checks, 'slow_ms', public.pipeline_setting('monitor.slow_ms'));
end;
$$;

-- 4. 점검 결과 기록과 경보 판단 ---------------------------------------------------
-- 같은 점검이 연속으로 실패하면 'opened'를, 경보 중에 정상이 되면 'resolved'를 한 번만 돌려준다.
create function public.monitor_record(p_results jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  streak integer := public.pipeline_setting('monitor.fail_streak')::integer;
  item jsonb;
  key text;
  latest record;
  recent_failures integer;
  recent_total integer;
  is_open boolean;
  opened_at timestamptz;
  notices jsonb := '[]'::jsonb;
begin
  -- 점검이 겹쳐 실행되어도 경보가 두 번 나가지 않게 한다.
  perform pg_advisory_xact_lock(hashtext('monitor_record'));

  for item in select * from jsonb_array_elements(p_results) loop
    insert into public.health_checks (check_key, ok, response_ms, detail, error)
    values (
      item ->> 'key',
      (item ->> 'ok')::boolean,
      (item ->> 'response_ms')::integer,
      coalesce(item ->> 'detail', ''),
      left(item ->> 'error', 500)
    );
  end loop;

  for key in select distinct entry ->> 'key' from jsonb_array_elements(p_results) as entry loop
    select id, ok, detail, error into latest
    from public.health_checks h
    where h.check_key = key
    order by id desc
    limit 1;

    select count(*) filter (where not ok), count(*)
    into recent_failures, recent_total
    from (
      select ok from public.health_checks h
      where h.check_key = key
      order by id desc
      limit streak
    ) recent;

    select h.alert = 'opened', h.checked_at into is_open, opened_at
    from public.health_checks h
    where h.check_key = key and h.alert is not null
    order by id desc
    limit 1;

    if coalesce(is_open, false) is false and recent_total = streak and recent_failures = streak then
      update public.health_checks set alert = 'opened' where id = latest.id;
      notices := notices || jsonb_build_object(
        'type', 'opened', 'id', latest.id, 'key', key,
        'detail', latest.detail, 'error', latest.error, 'failures', streak
      );
    elsif is_open and latest.ok then
      update public.health_checks set alert = 'resolved' where id = latest.id;
      notices := notices || jsonb_build_object(
        'type', 'resolved', 'id', latest.id, 'key', key,
        'detail', latest.detail, 'opened_at', opened_at
      );
    end if;
  end loop;

  delete from public.health_checks
  where checked_at < now() - make_interval(days => public.pipeline_setting('monitor.retention_days')::integer);

  return notices;
end;
$$;

-- 경보 메일 발송에 실패하면 표시를 지워 다음 점검에서 다시 보낸다.
create function public.monitor_undo_alert(p_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.health_checks set alert = null where id = p_id;
$$;

-- 5. 함수 실행 권한: 서버의 서비스 키로만 실행한다. ------------------------------------
revoke all on function public.monitor_db_checks() from public, anon, authenticated;
revoke all on function public.monitor_record(jsonb) from public, anon, authenticated;
revoke all on function public.monitor_undo_alert(bigint) from public, anon, authenticated;

grant execute on function public.monitor_db_checks() to service_role;
grant execute on function public.monitor_record(jsonb) to service_role;
grant execute on function public.monitor_undo_alert(bigint) to service_role;

-- ===================== 7번: 20261119000600_listing_feedback.sql =====================
-- 4단계 B: 평가·리뷰 표와 리뷰 개인정보 가리기
-- 근거: 앱 개발/04_회원_동의_권한_규칙.md 9절, 앱 개발/03_데이터_설계서.md listing_feedback
-- 되돌리기: supabase/rollback/20261119000600_listing_feedback_rollback.sql

-- 1. 개인정보 가리기 -------------------------------------------------------------
-- 순서가 중요하다: 주민등록번호 → 이메일 → 전화번호 → 카드·계좌번호 → 동·호수 → 이름
-- 원문은 돌려주지 않는다. 결과 글과 가린 개수만 돌려준다.
create function public.mask_personal_text(p_text text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  rules text[] := array[
    -- 주민등록번호·외국인등록번호 (생년월일 6자리 - 7자리)
    '(?<![0-9])[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])\s?-?\s?[1-8][0-9]{6}(?![0-9])', '(주민등록번호)',
    -- 이메일
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '(이메일)',
    -- 휴대폰·지역번호·인터넷 전화
    '(?<![0-9])(01[016789]|02|0[3-6][1-5]|070|050[0-9]?)[-. )]?[0-9]{3,4}[-. ]?[0-9]{4}(?![0-9])', '(전화번호)',
    -- 카드·계좌번호: 하이픈을 빼고 10자리 이상 이어진 숫자 (띄어 쓴 가격은 건드리지 않는다)
    '(?<![0-9])[0-9](-?[0-9]){9,18}(?![0-9])', '(카드·계좌번호)',
    -- 숫자 동+호수 (주거지일 가능성이 큼). 도로명·지번·층은 남긴다.
    '(?<![0-9])[0-9]{1,4}\s?동\s?[0-9]{1,5}\s?호(?!선)', '(동·호수)',
    -- 성+이름+호칭: 이름만 가리고 호칭은 남긴다
    '(?<![가-힣])(?!(이름|주인|우리|이번|정말|진짜|조금|동네|지금|이전|전임|담당|현재|공인|부동|모든|여러|어느|소개|건물|주변|근처|임대|매물|가게|상가|동성|전화|문의|친절|정직|성실|장사|임차|임장)[^가-힣]?)[김이박최정강조윤장임한오서신권황안송류유홍전고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경사부가복태목형피두감음빈동온호범좌갈][가-힣]{1,2}(?<![한는던의을를과와게에도])(?=\s?(실장|사장|대표|소장|부장|과장|팀장|이사|중개사|원장|선생))', '(이름)'
  ];
  result text := p_text;
  total integer := 0;
  i integer := 1;
begin
  if p_text is null then
    return jsonb_build_object('text', null, 'count', 0);
  end if;

  while i < array_length(rules, 1) loop
    total := total + regexp_count(result, rules[i]);
    result := regexp_replace(result, rules[i], rules[i + 1], 'g');
    i := i + 2;
  end loop;

  return jsonb_build_object('text', result, 'count', total);
end;
$$;

-- 2. 평가·리뷰 -----------------------------------------------------------------
create table public.listing_feedback (
  id                 uuid primary key default gen_random_uuid(),
  -- 탈퇴하면 회원 번호를 지우고 통계용으로만 남긴다.
  user_id            uuid default auth.uid() references public.profiles (id) on delete set null,
  listing_id         uuid not null references public.listings (id) on delete cascade,
  category_id        bigint references public.business_categories (id) on delete set null,
  scoring_version_id bigint references public.scoring_versions (id) on delete set null,
  sort_mode          text check (char_length(sort_mode) <= 40),
  rating             text not null check (rating in ('good', 'bad')),
  -- bad 사유: 임대료·조건, 공간 상태, 입지·상권, 입점 어려움, 정보 오류, 기타
  bad_reasons        text[] not null default '{}' check (
                       bad_reasons <@ array['rent_terms', 'space', 'location', 'entry', 'info_error', 'other']
                     ),
  review             text check (char_length(review) <= 600),
  masked_count       integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (rating = 'bad' or cardinality(bad_reasons) = 0)
);

-- 같은 회원은 매물·업종마다 평가 1개
create unique index listing_feedback_one_per_user
  on public.listing_feedback (user_id, listing_id, category_id) nulls not distinct
  where user_id is not null;

create index listing_feedback_listing_idx on public.listing_feedback (listing_id);

-- 저장할 때 리뷰 글의 개인정보를 가린다. 원문은 남지 않는다.
create function public.listing_feedback_prepare()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  masked jsonb;
begin
  if tg_op = 'INSERT' then
    new.scoring_version_id := (select id from public.scoring_versions where status = 'active' limit 1);
    new.created_at := now();
  end if;
  new.updated_at := now();

  if tg_op = 'UPDATE' and new.review is not distinct from old.review then
    new.masked_count := old.masked_count;
    return new;
  end if;

  new.review := nullif(btrim(new.review), '');
  if new.review is null then
    new.masked_count := 0;
    return new;
  end if;

  if char_length(new.review) > 500 then
    raise exception '리뷰는 500자까지 쓸 수 있습니다.' using errcode = '22001';
  end if;

  masked := public.mask_personal_text(new.review);
  new.review := masked ->> 'text';
  new.masked_count := (masked ->> 'count')::integer;
  return new;
end;
$$;

revoke all on function public.listing_feedback_prepare() from public, anon, authenticated;

create trigger listing_feedback_prepare
  before insert or update on public.listing_feedback
  for each row execute function public.listing_feedback_prepare();

-- 3. 권한 ---------------------------------------------------------------------
-- 회원 번호(user_id)는 누구에게도 보여 주지 않는다. 관리자도 가린 글·업종·사유만 본다.
alter table public.listing_feedback enable row level security;
revoke all on public.listing_feedback from anon, authenticated;

grant select (id, listing_id, category_id, scoring_version_id, sort_mode, rating, bad_reasons,
              review, masked_count, created_at, updated_at)
  on public.listing_feedback to authenticated;
grant insert (listing_id, category_id, sort_mode, rating, bad_reasons, review)
  on public.listing_feedback to authenticated;
grant update (sort_mode, rating, bad_reasons, review)
  on public.listing_feedback to authenticated;
grant delete on public.listing_feedback to authenticated;

create policy "본인 평가 조회"
  on public.listing_feedback for select to authenticated
  using (user_id = (select auth.uid()));

create policy "관리자 평가 조회"
  on public.listing_feedback for select to authenticated
  using ((select public.is_admin()));

create policy "본인 평가 작성"
  on public.listing_feedback for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "본인 평가 수정"
  on public.listing_feedback for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "본인 평가 삭제"
  on public.listing_feedback for delete to authenticated
  using (user_id = (select auth.uid()));

-- 가리기 함수는 서버만 직접 실행한다 (AI-1·AI-4 입력을 보낼 때 사용 예정).
revoke all on function public.mask_personal_text(text) from public, anon, authenticated;
grant execute on function public.mask_personal_text(text) to service_role;

-- ===================== 8번: 20261119000700_feedback_analysis.sql =====================
-- 4단계 B: 피드백 분석 (주 1회, AI 분류 확인, 사유 분포 리포트, 가중치 보정안 자리)
-- 근거: 앱 개발/01_에이전트_AI서비스_제안.md A-2-2, A-2-4
-- 되돌리기: supabase/rollback/20261119000700_feedback_analysis_rollback.sql

-- 1. 기준값 -------------------------------------------------------------------
-- 보정안을 내는 기준 비율은 스코어링 확정 때 정한다(비워 둠). 비어 있으면 리포트만 만든다.
insert into public.app_settings (key, value, description) values
  ('feedback.min_bad_samples',       '10',   '보정안 최소 표본: 사유를 고른 bad 평가 수 (회원 증가 후 20)'),
  ('feedback.min_users',             '3',    '보정안 최소 사용자 수 (회원 증가 후 5)'),
  ('feedback.max_per_user',          '4',    '한 사람 평가 최대 반영 수 (회원 증가 후 8)'),
  ('feedback.small_sample_below',    '20',   '이보다 적은 표본의 보정안에 "표본 적음" 표시'),
  ('feedback.proposal_min_reason_pct', 'null', '보정안을 내는 기준 비율 (%) — 스코어링 확정 때 정함'),
  ('feedback.check_min_samples',     '20',   'AI 분류 확인 판단 보류 기준 (건)'),
  ('feedback.check_pass_pct',        '80',   'AI 분류 일치율 통과 기준 (%)'),
  ('feedback.second_check_weekly',   '20',   '2차 AI 재검수 주간 표본 수');

-- 2. AI 분류 확인 기록 ------------------------------------------------------------
-- first: AI 분류 vs 회원이 고른 사유 / second: AI 2개의 분류 비교
create table public.feedback_classifications (
  id            bigint generated always as identity primary key,
  feedback_id   uuid not null references public.listing_feedback (id) on delete cascade,
  stage         text not null check (stage in ('first', 'second')),
  provider      text not null check (char_length(provider) <= 40),
  model         text check (char_length(model) <= 100),
  ai_reason     text not null check (ai_reason in ('rent_terms', 'space', 'location', 'entry', 'info_error', 'other')),
  compared_with text check (compared_with in ('rent_terms', 'space', 'location', 'entry', 'info_error', 'other')),
  matched       boolean,
  -- 가짜 분류기 결과. 통계에서 뺀다.
  is_test       boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (feedback_id, stage, provider)
);

create index feedback_classifications_recent_idx on public.feedback_classifications (stage, created_at);

-- 리뷰 글을 고치면 이전 분류를 지워 다시 분류하게 한다.
create function public.feedback_clear_classifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.review is distinct from old.review then
    delete from public.feedback_classifications where feedback_id = new.id;
  end if;
  return null;
end;
$$;

revoke all on function public.feedback_clear_classifications() from public, anon, authenticated;

create trigger listing_feedback_clear_classifications
  after update of review on public.listing_feedback
  for each row execute function public.feedback_clear_classifications();

-- 3. 가중치 보정안 ---------------------------------------------------------------
-- adjustment(조정 크기)는 스코어링 확정 전까지 비워 둔다.
create table public.weight_proposals (
  id                 uuid primary key default gen_random_uuid(),
  category_id        bigint not null references public.business_categories (id) on delete cascade,
  scoring_version_id bigint references public.scoring_versions (id) on delete set null,
  target_group       text not null check (target_group in ('cost', 'space', 'location', 'fit')),
  adjustment         jsonb not null default '{}',
  evidence           jsonb not null,
  small_sample       boolean not null default false,
  status             text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by        uuid references public.profiles (id) on delete set null,
  reviewed_at        timestamptz,
  review_reason      text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 업종·점수 버전마다 승인 대기 보정안은 1개
create unique index weight_proposals_one_pending
  on public.weight_proposals (category_id, scoring_version_id) nulls not distinct
  where status = 'pending';

alter table public.feedback_classifications enable row level security;
alter table public.weight_proposals enable row level security;
revoke all on public.feedback_classifications from anon, authenticated;
revoke all on public.weight_proposals from anon, authenticated;
grant select on public.feedback_classifications to authenticated;
grant select on public.weight_proposals to authenticated;

create policy "관리자만 분류 확인 조회"
  on public.feedback_classifications for select to authenticated
  using ((select public.is_admin()));

create policy "관리자만 보정안 조회"
  on public.weight_proposals for select to authenticated
  using ((select public.is_admin()));

-- 4. 주간 실행 시작 --------------------------------------------------------------
create function public.weekly_start_run()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_run uuid;
begin
  insert into public.agent_runs (run_type)
  values ('weekly')
  returning id into new_run;

  insert into public.agent_steps (run_id, step_key, step_order)
  select new_run, step_key, step_order
  from unnest(array['feedback_classify', 'feedback_second_check', 'feedback_report'])
       with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

-- 5. AI로 보낼 리뷰 고르기 --------------------------------------------------------
-- 가린 리뷰 글과 번호만 돌려준다. 회원 번호와 회원이 고른 사유는 보내지 않는다.
create function public.feedback_to_classify(p_provider text, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'text', review)), '[]'::jsonb)
  from (
    select f.id, f.review
    from public.listing_feedback f
    where f.rating = 'bad'
      and f.review is not null
      and cardinality(f.bad_reasons) = 1
      and not exists (
        select 1 from public.feedback_classifications c
        where c.feedback_id = f.id and c.stage = 'first' and c.provider = p_provider
      )
    order by f.created_at
    limit least(greatest(p_limit, 1), 100)
  ) picked;
$$;

-- 2차 재검수: 사유를 고르지 않은 최근 7일 리뷰에서 무작위로 고른다.
create function public.feedback_second_sample(p_provider text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'text', review)), '[]'::jsonb)
  from (
    select f.id, f.review
    from public.listing_feedback f
    where f.rating = 'bad'
      and f.review is not null
      and cardinality(f.bad_reasons) = 0
      and f.created_at > now() - interval '7 days'
      and not exists (
        select 1 from public.feedback_classifications c
        where c.feedback_id = f.id and c.stage = 'second' and c.provider = p_provider
      )
    order by random()
    limit public.pipeline_setting('feedback.second_check_weekly')::integer
  ) picked;
$$;

-- 6. 분류 결과 기록: 비교는 코드(DB)가 한다 ------------------------------------------
-- p_items: [{ "id": 리뷰 번호, "reason": AI 분류, "other_reason": 두 번째 AI 분류(2차만) }]
create function public.feedback_record(
  p_stage text,
  p_provider text,
  p_model text,
  p_is_test boolean,
  p_items jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved integer;
begin
  if p_stage not in ('first', 'second') then
    raise exception '잘못된 단계입니다: %', p_stage;
  end if;

  insert into public.feedback_classifications
    (feedback_id, stage, provider, model, ai_reason, compared_with, matched, is_test)
  select f.id, p_stage, p_provider, p_model, item ->> 'reason',
         case when p_stage = 'first' then f.bad_reasons[1] else item ->> 'other_reason' end,
         case when p_stage = 'first' then f.bad_reasons[1] = item ->> 'reason'
              else item ->> 'other_reason' = item ->> 'reason' end,
         p_is_test
  from jsonb_array_elements(p_items) as item
  join public.listing_feedback f on f.id = (item ->> 'id')::uuid
  where (p_stage = 'first' and cardinality(f.bad_reasons) = 1)
     or (p_stage = 'second' and item ->> 'other_reason' is not null)
  on conflict (feedback_id, stage, provider) do nothing;

  get diagnostics saved = row_count;
  return saved;
end;
$$;

-- 7. 주간 리포트와 보정안 ---------------------------------------------------------
create function public.feedback_check_summary(p_stage text, p_include_test boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  total integer;
  matched_count integer;
  rate numeric;
  min_samples integer := public.pipeline_setting('feedback.check_min_samples')::integer;
  pass_pct numeric := public.pipeline_setting('feedback.check_pass_pct');
  verdict text;
  examples jsonb := '[]'::jsonb;
begin
  select count(*), count(*) filter (where matched)
  into total, matched_count
  from public.feedback_classifications
  where stage = p_stage
    and created_at > now() - interval '7 days'
    and (p_include_test or not is_test);

  rate := case when total = 0 then null else round(matched_count * 100.0 / total, 1) end;
  verdict := case when total < min_samples then 'pending'
                  when rate >= pass_pct then 'pass'
                  else 'fail' end;

  -- 통과하지 못했을 때만 틀린 사례 5건의 번호를 남긴다. 글은 관리자 화면에서 그때그때 불러온다(사본을 남기지 않음).
  if verdict = 'fail' then
    select coalesce(jsonb_agg(row_to_json(wrong)), '[]'::jsonb) into examples
    from (
      select c.feedback_id, c.compared_with, c.ai_reason
      from public.feedback_classifications c
      where c.stage = p_stage and not c.matched
        and c.created_at > now() - interval '7 days'
        and (p_include_test or not c.is_test)
      order by c.created_at desc
      limit 5
    ) wrong;
  end if;

  return jsonb_build_object(
    'total', total, 'matched', matched_count, 'rate', rate,
    'status', verdict, 'min_samples', min_samples, 'pass_pct', pass_pct,
    'wrong_examples', examples
  );
end;
$$;

create function public.feedback_weekly_report(p_include_test boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  version_id bigint := (select id from public.scoring_versions where status = 'active' limit 1);
  min_bad integer := public.pipeline_setting('feedback.min_bad_samples')::integer;
  min_users integer := public.pipeline_setting('feedback.min_users')::integer;
  per_user integer := public.pipeline_setting('feedback.max_per_user')::integer;
  small_below integer := public.pipeline_setting('feedback.small_sample_below')::integer;
  threshold numeric := public.pipeline_setting('feedback.proposal_min_reason_pct');
  category record;
  window_start timestamptz;
  stats record;
  reasons jsonb;
  groups jsonb;
  top_group text;
  top_count integer;
  top_pct numeric;
  ready boolean;
  proposal_id uuid;
  proof jsonb;
  categories jsonb := '[]'::jsonb;
  proposals jsonb := '[]'::jsonb;
  first_check jsonb := public.feedback_check_summary('first', p_include_test);
  second_check jsonb := public.feedback_check_summary('second', p_include_test);
begin
  for category in select id, name from public.business_categories order by display_order, id loop
    -- 반려된 보정안이 있으면 반려 이후의 평가로만 다시 센다.
    select coalesce(max(reviewed_at), '-infinity'::timestamptz) into window_start
    from public.weight_proposals
    where category_id = category.id
      and scoring_version_id is not distinct from version_id
      and status = 'rejected';

    with in_version as (
      select f.* from public.listing_feedback f
      where f.category_id = category.id
        and f.scoring_version_id is not distinct from version_id
    ), samples as (
      select * from (
        select f.*, row_number() over (
          partition by coalesce(f.user_id::text, f.id::text) order by f.created_at desc
        ) as person_rank
        from in_version f
        where f.rating = 'bad' and cardinality(f.bad_reasons) > 0 and f.created_at > window_start
      ) ranked
      where person_rank <= per_user
    )
    select
      (select count(*) from in_version) as total,
      (select count(*) from in_version where rating = 'good') as good,
      (select count(*) from in_version where rating = 'bad') as bad,
      (select count(*) from samples) as sample_count,
      (select count(distinct coalesce(user_id::text, id::text)) from samples) as user_count,
      (select count(*) from public.listing_feedback f
        where f.category_id = category.id and f.created_at > now() - interval '30 days') as monthly,
      (select coalesce(jsonb_object_agg(reason, n), '{}'::jsonb)
        from (select unnest(bad_reasons) as reason, count(*) as n from samples group by 1) r) as reason_counts
    into stats;

    reasons := stats.reason_counts;
    groups := jsonb_build_object(
      'cost', coalesce((reasons ->> 'rent_terms')::integer, 0),
      'space', coalesce((reasons ->> 'space')::integer, 0),
      'location', coalesce((reasons ->> 'location')::integer, 0),
      'fit', coalesce((reasons ->> 'entry')::integer, 0)
    );

    select key, value::integer into top_group, top_count
    from jsonb_each_text(groups)
    order by value::integer desc, key
    limit 1;

    top_pct := case when stats.sample_count = 0 then null
                    else round(top_count * 100.0 / stats.sample_count, 1) end;
    ready := stats.sample_count >= min_bad and stats.user_count >= min_users;

    proof := jsonb_build_object(
      'samples', stats.sample_count, 'users', stats.user_count,
      'top_group', top_group, 'top_pct', top_pct,
      'reason_counts', reasons, 'group_counts', groups,
      'good_ratio', case when stats.total = 0 then null
                         else round(stats.good * 100.0 / stats.total, 1) end
    );

    proposal_id := null;
    if ready and threshold is not null and top_count > 0 and top_pct >= threshold then
      update public.weight_proposals
      set evidence = proof,
          target_group = top_group,
          small_sample = stats.sample_count < small_below,
          updated_at = now()
      where category_id = category.id
        and scoring_version_id is not distinct from version_id
        and status = 'pending'
      returning id into proposal_id;

      if proposal_id is null then
        insert into public.weight_proposals
          (category_id, scoring_version_id, target_group, evidence, small_sample)
        values (category.id, version_id, top_group, proof, stats.sample_count < small_below)
        returning id into proposal_id;
      end if;

      proposals := proposals || jsonb_build_object(
        'id', proposal_id, 'category', category.name, 'target_group', top_group
      );
    end if;

    categories := categories || jsonb_build_object(
      'category_id', category.id,
      'category', category.name,
      'total', stats.total,
      'good', stats.good,
      'bad', stats.bad,
      'good_ratio', proof -> 'good_ratio',
      'monthly', stats.monthly,
      'reason_counts', reasons,
      'group_counts', groups,
      'info_error', coalesce((reasons ->> 'info_error')::integer, 0),
      'other', coalesce((reasons ->> 'other')::integer, 0),
      'progress', jsonb_build_object(
        'samples', stats.sample_count, 'min_samples', min_bad,
        'users', stats.user_count, 'min_users', min_users
      ),
      'ready', ready,
      'proposal_id', proposal_id
    );
  end loop;

  return jsonb_build_object(
    'scoring_version_id', version_id,
    'threshold_set', threshold is not null,
    'categories', categories,
    'uncategorized', (
      select jsonb_build_object('total', count(*), 'good', count(*) filter (where rating = 'good'))
      from public.listing_feedback
      where category_id is null and scoring_version_id is not distinct from version_id
    ),
    'checks', jsonb_build_object('first', first_check, 'second', second_check),
    'proposals', proposals,
    'alert', first_check ->> 'status' = 'fail' or second_check ->> 'status' = 'fail'
  );
end;
$$;

-- 8. 함수 실행 권한: 서버의 서비스 키로만 실행한다. ------------------------------------
revoke all on function public.weekly_start_run() from public, anon, authenticated;
revoke all on function public.feedback_to_classify(text, integer) from public, anon, authenticated;
revoke all on function public.feedback_second_sample(text) from public, anon, authenticated;
revoke all on function public.feedback_record(text, text, text, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.feedback_check_summary(text, boolean) from public, anon, authenticated;
revoke all on function public.feedback_weekly_report(boolean) from public, anon, authenticated;

grant execute on function public.weekly_start_run() to service_role;
grant execute on function public.feedback_to_classify(text, integer) to service_role;
grant execute on function public.feedback_second_sample(text) to service_role;
grant execute on function public.feedback_record(text, text, text, boolean, jsonb) to service_role;
grant execute on function public.feedback_weekly_report(boolean) to service_role;

-- ===================== 9번: 20261119000800_quality_reports.sql =====================
-- 4단계 B: 품질 평가 (주 1회, 에이전트별 지표·주의 항목·지난주 대비)
-- 근거: 앱 개발/01_에이전트_AI서비스_제안.md A-2-1, A-2-2, A-2-5
-- 되돌리기: supabase/rollback/20261119000800_quality_reports_rollback.sql

-- 1. 기준값 (A-2-1 출발값. 갱신 누락·누락률·메일 성공률·분류 일치율은 기존 기준값을 함께 쓴다)
insert into public.app_settings (key, value, description) values
  ('quality.rate_min_samples',     '20',  '비율 지표 판단 보류 기준 (표본 수)'),
  ('quality.held_streak',          '2',   '품질 검사 보류 연속 횟수 주의 기준'),
  ('quality.reappear_ratio_min',   '1.5', '의심 표시 매물 재등장 비율 / 미표시 매물 재등장 비율 최소값'),
  ('quality.signal_share_max_pct', '30',  '한 검증 신호가 표시된 매물 비율 주의 기준 (%)'),
  ('quality.unsubscribe_growth',   '2',   '수신 거부 수 전주 대비 주의 배수'),
  ('quality.detect_max_minutes',   '10',  '장애 감지까지 걸린 시간 주의 기준 (분)'),
  ('quality.reject_streak',        '2',   '보정안 연속 반려 주의 기준'),
  ('quality.report_retention_days', '365', '품질 리포트 보관 기간 (일)');

-- 2. 주간 품질 리포트 ------------------------------------------------------------
create table public.quality_reports (
  id                 uuid primary key default gen_random_uuid(),
  run_id             uuid references public.agent_runs (id) on delete set null,
  metrics            jsonb not null,
  warnings           jsonb not null,
  summary            text not null,
  before_collection  boolean not null,
  created_at         timestamptz not null default now()
);

create index quality_reports_created_at_idx on public.quality_reports (created_at desc);

alter table public.quality_reports enable row level security;
revoke all on public.quality_reports from anon, authenticated;
grant select on public.quality_reports to authenticated;

create policy "관리자만 품질 리포트 조회"
  on public.quality_reports for select to authenticated
  using ((select public.is_admin()));

-- 3. 지표 한 줄 만들기 ------------------------------------------------------------
-- status: ok(정상) / warn(주의) / pending(판단 보류) / unmeasured(측정 전) / info(참고)
-- 비율 지표(rate)는 표본이 기준보다 적으면 판단 보류로 바꾼다.
create function public.quality_metric(
  p_agent text,
  p_key text,
  p_label text,
  p_kind text,
  p_value numeric,
  p_unit text,
  p_threshold text,
  p_status text,
  p_detail text,
  p_samples integer default null
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'agent', p_agent, 'key', p_key, 'label', p_label, 'kind', p_kind,
    'value', p_value, 'unit', p_unit, 'threshold', p_threshold, 'samples', p_samples,
    'status', case
                when p_kind = 'rate' and p_status in ('ok', 'warn')
                     and coalesce(p_samples, 0) < public.pipeline_setting('quality.rate_min_samples')
                  then 'pending'
                else p_status
              end,
    'detail', case
                when p_kind = 'rate' and p_status in ('ok', 'warn')
                     and coalesce(p_samples, 0) < public.pipeline_setting('quality.rate_min_samples')
                  then format('표본 %s건으로 판단 보류 (기준 %s건). %s',
                              coalesce(p_samples, 0), public.pipeline_setting('quality.rate_min_samples'), p_detail)
                else p_detail
              end
  );
$$;

-- 4. 주간 품질 평가 ---------------------------------------------------------------
create function public.quality_weekly_report(p_run uuid, p_include_test boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  week_start timestamptz := now() - interval '7 days';
  collected boolean := exists (
    select 1 from public.agent_runs where run_type = 'refresh' and status = 'succeeded'
  );
  any_runs boolean := exists (select 1 from public.agent_runs where run_type = 'refresh');
  previous jsonb := coalesce(
    (select metrics from public.quality_reports order by created_at desc limit 1), '[]'::jsonb
  );
  metrics jsonb := '[]'::jsonb;
  merged jsonb := '[]'::jsonb;
  warnings jsonb := '[]'::jsonb;
  item jsonb;
  prev jsonb;
  num numeric;
  num2 numeric;
  cnt integer;
  cnt2 integer;
  rec record;
  status_list text[];
  limit_value numeric;
  summary_text text;
  new_report uuid;
  check_first jsonb := public.feedback_check_summary('first', p_include_test);
  check_second jsonb := public.feedback_check_summary('second', p_include_test);
begin
  -- 수집 ------------------------------------------------------------------
  limit_value := public.pipeline_setting('monitor.refresh_max_hours');
  if not collected then
    metrics := metrics || public.quality_metric('collect', 'refresh_gap', '3일 주기 준수 (갱신 누락)', 'count',
      null, '회', limit_value || '시간 넘으면 누락', 'unmeasured', '실제 수집 전입니다.');
  else
    with successes as (
      select finished_at from public.agent_runs where run_type = 'refresh' and status = 'succeeded'
    ), gaps as (
      select finished_at, lag(finished_at) over (order by finished_at) as before
      from successes
    )
    select count(*) into cnt
    from gaps
    where before is not null and finished_at > week_start
      and extract(epoch from finished_at - before) / 3600 > limit_value;
    if (select extract(epoch from now() - max(finished_at)) / 3600
        from public.agent_runs where run_type = 'refresh' and status = 'succeeded') > limit_value then
      cnt := cnt + 1;
    end if;
    metrics := metrics || public.quality_metric('collect', 'refresh_gap', '3일 주기 준수 (갱신 누락)', 'count',
      cnt, '회', '1회 이상이면 주의 (' || limit_value || '시간 기준)',
      case when cnt >= 1 then 'warn' else 'ok' end, format('최근 7일 갱신 누락 %s회', cnt));
  end if;

  limit_value := public.pipeline_setting('quality.held_streak');
  if not any_runs then
    metrics := metrics || public.quality_metric('collect', 'held_streak', '품질 검사 보류 연속', 'count',
      null, '회', limit_value || '회 연속이면 주의', 'unmeasured', '실제 수집 전입니다.');
  else
    cnt := 0;
    for rec in
      select status from public.agent_runs where run_type = 'refresh' order by started_at desc limit 20
    loop
      exit when rec.status <> 'held';
      cnt := cnt + 1;
    end loop;
    metrics := metrics || public.quality_metric('collect', 'held_streak', '품질 검사 보류 연속', 'count',
      cnt, '회', limit_value || '회 연속이면 주의', case when cnt >= limit_value then 'warn' else 'ok' end,
      format('최근 갱신부터 연속 보류 %s회 (실행 순서 기준)', cnt));
  end if;

  limit_value := public.pipeline_setting('pipeline.max_missing_pct');
  select max((s.result ->> 'missing_pct')::numeric), coalesce(sum((s.result ->> 'row_count')::integer), 0),
         max((s.result ->> 'change_pct')::numeric)
  into num, cnt, num2
  from public.agent_steps s
  join public.agent_runs r on r.id = s.run_id
  where r.run_type = 'refresh' and s.step_key = 'quality_check'
    and s.result ? 'missing_pct' and r.started_at > week_start;
  metrics := metrics || public.quality_metric('collect', 'missing_pct', '필수 항목 누락률 (최대)', 'rate',
    num, '%', limit_value || '% 이상이면 주의',
    case when num is null then case when any_runs then 'pending' else 'unmeasured' end
         when num >= limit_value then 'warn' else 'ok' end,
    case when num is null then case when any_runs then '이번 주 수집 없음' else '실제 수집 전입니다.' end
         else format('최근 7일 수집 %s건', cnt) end,
    cnt);
  metrics := metrics || public.quality_metric('collect', 'count_change', '직전 대비 건수 변화 (최대)', 'info',
    num2, '%', '참고 (30% 이상이면 품질 검사가 보류)', case when num2 is null then 'unmeasured' else 'info' end,
    case when num2 is null then '비교할 수집 없음' else '최근 7일 최대 변화' end);

  -- 검증: 표시 후 30일이 지난 표시를 평가한다 -----------------------------------------
  update public.listing_flags f
  set reappeared_within_30d = exists (
        select 1 from public.listing_versions v
        where v.listing_id = f.listing_id and v.change_type = 'relisted'
          and v.created_at > f.flagged_at and v.created_at <= f.flagged_at + interval '30 days'
      ) or exists (
        select 1 from public.listings l
        join public.listings other on other.identity_key = l.identity_key and other.id <> l.id
        where l.id = f.listing_id and l.identity_key is not null
          and other.first_seen_at > f.flagged_at and other.first_seen_at <= f.flagged_at + interval '30 days'
      ),
      evaluated_at = now()
  where f.evaluated_at is null and f.flagged_at <= now() - interval '30 days';

  limit_value := public.pipeline_setting('quality.reappear_ratio_min');
  with cohort as (
    -- '반복 재등록' 신호만으로 표시된 매물은 뺀다.
    select listing_id, bool_or(reappeared_within_30d) as reappeared
    from public.listing_flags
    where evaluated_at is not null
      and flagged_at > now() - interval '37 days' and flagged_at <= now() - interval '30 days'
    group by listing_id
    having bool_or(signal <> 'relisted')
  ), unflagged as (
    select l.id, (
      exists (
        select 1 from public.listing_versions v
        where v.listing_id = l.id and v.change_type = 'relisted'
          and v.created_at > l.first_seen_at and v.created_at <= l.first_seen_at + interval '30 days'
      ) or exists (
        select 1 from public.listings other
        where l.identity_key is not null and other.identity_key = l.identity_key and other.id <> l.id
          and other.first_seen_at > l.first_seen_at and other.first_seen_at <= l.first_seen_at + interval '30 days'
      )
    ) as reappeared
    from public.listings l
    where l.first_seen_at > now() - interval '37 days' and l.first_seen_at <= now() - interval '30 days'
      and not exists (select 1 from public.listing_flags f where f.listing_id = l.id)
  )
  select
    (select count(*) from cohort),
    (select round(avg(case when reappeared then 100 else 0 end), 1) from cohort),
    (select round(avg(case when reappeared then 100 else 0 end), 1) from unflagged)
  into cnt, num, num2;

  metrics := metrics || public.quality_metric('verify', 'reappear_ratio', '의심 표시 매물 재등장 비율 (미표시 대비)', 'rate',
    case when coalesce(num2, 0) > 0 then round(num / num2, 2) end, '배', limit_value || '배 미만이면 주의',
    case when cnt = 0 then case when collected then 'pending' else 'unmeasured' end
         when coalesce(num2, 0) = 0 then case when num > 0 then 'ok' else 'pending' end
         when num / num2 < limit_value then 'warn' else 'ok' end,
    case when cnt = 0 then case when collected then '표시 후 30일이 지난 매물이 없습니다.' else '실제 수집 전입니다.' end
         else format('표시 매물 재등장 %s%%, 미표시 매물 재등장 %s%%', num, coalesce(num2, 0)) end,
    cnt);

  limit_value := public.pipeline_setting('quality.signal_share_max_pct');
  select count(*) into cnt from public.listings where status = 'active';
  select signal, round(count(distinct f.listing_id) * 100.0 / nullif(cnt, 0), 1) as share
  into rec
  from public.listing_flags f
  join public.listings l on l.id = f.listing_id and l.status = 'active'
  where f.cleared_at is null
  group by signal
  order by share desc
  limit 1;
  metrics := metrics || public.quality_metric('verify', 'signal_share', '한 신호가 표시된 매물 비율 (최대)', 'rate',
    coalesce(rec.share, 0), '%', limit_value || '% 이상이면 주의',
    case when cnt = 0 then 'unmeasured' when coalesce(rec.share, 0) >= limit_value then 'warn' else 'ok' end,
    case when cnt = 0 then '실제 수집 전입니다.'
         when rec.signal is null then '표시된 매물 없음'
         else format('가장 많은 신호: %s', rec.signal) end,
    cnt);

  -- 스코어링: 아직 측정 전 ----------------------------------------------------------
  metrics := metrics
    || public.quality_metric('scoring', 'golden', '정답지 재채점', 'count', null, null,
         '가중치 변경 없이 결과가 달라지면 주의', 'unmeasured', '스코어링 확정 전 (정답지 비어 있음)')
    || public.quality_metric('scoring', 'good_by_sort', 'good 비율 (추천순 vs 월세순)', 'rate', null, '%',
         '추천순이 월세순 이하이면 주의', 'unmeasured', '정렬 방식 값은 검색 화면(6단계)에서 확정')
    || public.quality_metric('scoring', 'zero_results', '결과 0건 비율', 'rate', null, '%',
         '20% 이상이면 주의', 'unmeasured', '검색 기록은 검색 화면(6단계)부터 쌓임');

  -- 메일 -------------------------------------------------------------------
  limit_value := public.pipeline_setting('monitor.mail_success_min_pct');
  select count(*) filter (where status = 'sent'), count(*)
  into cnt2, cnt
  from public.email_sends
  where status in ('sent', 'failed') and created_at > week_start;
  num := case when cnt > 0 then round(cnt2 * 100.0 / cnt, 1) end;
  metrics := metrics || public.quality_metric('mail', 'success_rate', '발송 성공률', 'rate',
    num, '%', limit_value || '% 미만이면 주의',
    case when cnt = 0 then 'pending' when num < limit_value then 'warn' else 'ok' end,
    case when cnt = 0 then '이번 주 발송 없음' else format('최근 7일 %s통 중 %s통 성공', cnt, cnt2) end,
    cnt);
  metrics := metrics
    || public.quality_metric('mail', 'open_rate', '열람률', 'rate', null, '%', '20% 미만 2주 연속이면 주의',
         'unmeasured', '열람 추적 연결 전 (출시 전 발신 도메인 인증 때). 메일 앱 자동 열람으로 부풀 수 있음')
    || public.quality_metric('mail', 'click_rate', '클릭률', 'rate', null, '%', '열람 추적 연결 후 정함',
         'unmeasured', '열람 추적 연결 전');

  limit_value := public.pipeline_setting('quality.unsubscribe_growth');
  select count(*) into cnt
  from public.user_consents
  where consent_type = 'email' and withdrawn_at > week_start;
  select (m ->> 'value')::numeric into num
  from jsonb_array_elements(previous) m
  where m ->> 'agent' = 'mail' and m ->> 'key' = 'unsubscribes';
  metrics := metrics || public.quality_metric('mail', 'unsubscribes', '수신 거부 수', 'count',
    cnt, '명', '전주 대비 ' || limit_value || '배 이상이면 주의',
    case when coalesce(num, 0) > 0 and cnt >= num * limit_value then 'warn' else 'ok' end,
    case when num is null then format('최근 7일 %s명 (지난주 비교 없음)', cnt)
         else format('최근 7일 %s명, 지난주 %s명', cnt, num) end);

  -- 모니터링: 처음 실패부터 경보까지 걸린 시간 ---------------------------------------------
  limit_value := public.pipeline_setting('quality.detect_max_minutes');
  select count(*), round(max(extract(epoch from opened.checked_at - (
           select min(h.checked_at) from public.health_checks h
           where h.check_key = opened.check_key and not h.ok and h.id <= opened.id
             and h.id > coalesce((
               select max(okrow.id) from public.health_checks okrow
               where okrow.check_key = opened.check_key and okrow.ok and okrow.id < opened.id
             ), 0)
         )) / 60), 1)
  into cnt, num
  from public.health_checks opened
  where opened.alert = 'opened' and opened.checked_at > week_start;
  metrics := metrics || public.quality_metric('monitor', 'detect_minutes', '장애 감지까지 걸린 시간 (최대)', 'count',
    num, '분', limit_value || '분 넘으면 주의',
    case when cnt = 0 then 'ok' when num > limit_value then 'warn' else 'ok' end,
    case when cnt = 0 then '이번 주 경보 없음' else format('이번 주 경보 %s건', cnt) end);
  metrics := metrics || public.quality_metric('monitor', 'false_alarm', '잘못된 경보 비율', 'rate', null, '%',
    '30% 이상이면 주의', 'unmeasured', '관리자가 잘못된 경보를 표시하는 화면(8단계) 전');

  -- 피드백 분석 ----------------------------------------------------------------
  foreach item in array array[
    jsonb_build_object('key', 'first_agreement', 'label', 'AI 분류 일치율 (1차 자동 채점)', 'check', check_first),
    jsonb_build_object('key', 'second_agreement', 'label', 'AI 분류 일치율 (2차 재검수)', 'check', check_second)
  ] loop
    metrics := metrics || public.quality_metric('feedback', item ->> 'key', item ->> 'label', 'rate',
      (item #>> '{check,rate}')::numeric, '%', (item #>> '{check,pass_pct}') || '% 미만이면 주의',
      case item #>> '{check,status}' when 'fail' then 'warn' when 'pass' then 'ok' else 'pending' end,
      format('최근 7일 %s건 중 %s건 일치', item #>> '{check,total}', item #>> '{check,matched}'),
      (item #>> '{check,total}')::integer);
  end loop;

  limit_value := public.pipeline_setting('quality.reject_streak');
  cnt := 0;
  for rec in
    select status from public.weight_proposals
    where status in ('approved', 'rejected')
    order by reviewed_at desc nulls last
    limit 20
  loop
    exit when rec.status <> 'rejected';
    cnt := cnt + 1;
  end loop;
  metrics := metrics || public.quality_metric('feedback', 'reject_streak', '보정안 연속 반려', 'count',
    cnt, '회', limit_value || '회 연속이면 주의', case when cnt >= limit_value then 'warn' else 'ok' end,
    format('최근 검토부터 연속 반려 %s회', cnt));

  select count(*) filter (where status = 'approved'), count(*)
  into cnt2, cnt
  from public.weight_proposals
  where status in ('approved', 'rejected');
  metrics := metrics || public.quality_metric('feedback', 'approval_rate', '보정안 승인율 (누적)', 'info',
    case when cnt > 0 then round(cnt2 * 100.0 / cnt, 1) end, '%', '참고',
    case when cnt = 0 then 'unmeasured' else 'info' end,
    case when cnt = 0 then '검토한 보정안 없음' else format('%s건 중 %s건 승인', cnt, cnt2) end);
  metrics := metrics || public.quality_metric('feedback', 'good_after_approval', '승인 후 good 비율 변화', 'rate',
    null, '%p', '하락하면 주의', 'unmeasured', '보정안 승인 화면(8단계) 전');

  -- 지난주 대비, 연속 주의 횟수 (판단 보류·측정 전인 주는 연속을 끊는다) ----------------------
  for item in select * from jsonb_array_elements(metrics) loop
    select m into prev
    from jsonb_array_elements(previous) m
    where m ->> 'agent' = item ->> 'agent' and m ->> 'key' = item ->> 'key';

    item := item || jsonb_build_object(
      'previous', prev -> 'value',
      'change', case when jsonb_typeof(item -> 'value') = 'number' and jsonb_typeof(prev -> 'value') = 'number'
                     then to_jsonb((item ->> 'value')::numeric - (prev ->> 'value')::numeric) end,
      'streak', case when item ->> 'status' = 'warn' then coalesce((prev ->> 'streak')::integer, 0) + 1 else 0 end
    );
    merged := merged || item;
    if item ->> 'status' = 'warn' then
      warnings := warnings || item;
    end if;
  end loop;

  -- 정해진 문장으로 요약 (AI 키 연결 후 AI 요약으로 바꾼다)
  select string_agg(format('%s %s%s(%s)', w ->> 'label', coalesce(w ->> 'value', '-'), coalesce(w ->> 'unit', ''),
                           w ->> 'threshold'), ', ')
  into summary_text
  from jsonb_array_elements(warnings) w;
  summary_text := case when collected then '' else '실제 수집 전. ' end
    || case when jsonb_array_length(warnings) = 0 then '주의 항목 없음'
            else format('주의 %s건: %s', jsonb_array_length(warnings), summary_text) end;

  insert into public.quality_reports (run_id, metrics, warnings, summary, before_collection)
  values (p_run, merged, warnings, summary_text, not collected)
  returning id into new_report;

  delete from public.quality_reports
  where created_at < now() - make_interval(days => public.pipeline_setting('quality.report_retention_days')::integer);

  return jsonb_build_object(
    'report_id', new_report, 'summary', summary_text, 'before_collection', not collected,
    'warnings', jsonb_array_length(warnings), 'metrics', jsonb_array_length(merged)
  );
end;
$$;

-- 5. 주간 실행에 품질 평가 단계를 붙인다 ---------------------------------------------
create or replace function public.weekly_start_run()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_run uuid;
begin
  insert into public.agent_runs (run_type)
  values ('weekly')
  returning id into new_run;

  insert into public.agent_steps (run_id, step_key, step_order)
  select new_run, step_key, step_order
  from unnest(array['feedback_classify', 'feedback_second_check', 'feedback_report', 'quality_eval'])
       with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

-- 6. 함수 실행 권한 ---------------------------------------------------------------
revoke all on function public.quality_metric(text, text, text, text, numeric, text, text, text, text, integer)
  from public, anon, authenticated;
revoke all on function public.quality_weekly_report(uuid, boolean) from public, anon, authenticated;
grant execute on function public.quality_weekly_report(uuid, boolean) to service_role;

-- ===================== 10번: 20261119000900_improvements.sql =====================
-- 4단계 B: 개선 제안 (품질 주의 항목·리뷰 반복 요청 → 개선 후보, 긴급 리뷰 표시)
-- 근거: 앱 개발/01_에이전트_AI서비스_제안.md A-2-2, A-2-6
-- 되돌리기: supabase/rollback/20261119000900_improvements_rollback.sql

-- 1. 기준값 -------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('improvement.window_days',          '30', '리뷰 요청을 세는 기간 (일)'),
  ('improvement.min_users',            '5',  '개선 후보 등록 최소 사용자 수'),
  ('improvement.reject_cooldown_days', '30', '반려 후 다시 올리지 않는 기간 (일)');

-- 2. 긴급 리뷰 표시 ---------------------------------------------------------------
-- 서비스 관련 표현 묶음으로 찾는다. 매물 이야기("정보 오류", "보증금 환불")는 제외한다.
create function public.improvement_urgent_kind(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_text is null then null
    when p_text ~ '결제\s*(오류|에러|실패)|결제가\s*안|결제\s*안\s*(돼|되|됨)|이중\s*결제|중복\s*결제|구독료|돈이\s*(두\s*번|빠져|나갔)|(?<!보증금 )(?<!보증금)환불'
      then 'payment'
    when p_text ~ '개인\s*정보\s*(유출|노출|도용|공개)|내\s*정보(가|를)?\s*(유출|노출|공개|다른\s*사람)|정보\s*유출|해킹'
      then 'privacy'
    when p_text ~ '(사이트|앱|어플|페이지|홈페이지|서비스|서버)\s*(가|이)?\s*(오류|에러|먹통|다운|안\s*열|안\s*돼|안\s*되|멈춰|멈춤)|접속(이)?\s*안|로그인(이)?\s*안|페이지(가)?\s*안\s*(열|떠)|화면(이)?\s*(안\s*(나와|떠|열)|하얗게)|에러\s*(코드|메시지|가\s*떠|떠요)|오류\s*메시지|[45]0[0-9]\s*에러'
      then 'outage'
  end;
$$;

alter table public.listing_feedback
  add column urgent_kind text check (urgent_kind in ('payment', 'privacy', 'outage')),
  add column urgent_notified_at timestamptz;

grant select (urgent_kind, urgent_notified_at) on public.listing_feedback to authenticated;

-- 가린 글로 판단한다 (트리거 이름 순서상 listing_feedback_prepare 다음에 실행된다).
create function public.listing_feedback_urgent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.review is distinct from old.review then
    new.urgent_kind := public.improvement_urgent_kind(new.review);
    new.urgent_notified_at := null;
  end if;
  return new;
end;
$$;

revoke all on function public.listing_feedback_urgent() from public, anon, authenticated;

create trigger listing_feedback_urgent
  before insert or update of review on public.listing_feedback
  for each row execute function public.listing_feedback_urgent();

-- 3. 개선 후보 ------------------------------------------------------------------
-- source: quality(품질 주의 항목) / review(리뷰 반복 요청) / urgent(긴급 3종)
create table public.improvement_candidates (
  id             uuid primary key default gen_random_uuid(),
  source         text not null check (source in ('quality', 'review', 'urgent')),
  agent          text,
  metric_key     text,
  group_key      text,
  title          text not null,
  detail         text,
  users_count    integer not null default 0,
  evidence_count integer not null default 0,
  streak         integer not null default 0,
  urgent         boolean not null default false,
  status         text not null default 'candidate' check (status in ('candidate', 'adopted', 'held', 'rejected')),
  reason         text,
  reviewed_by    uuid references public.profiles (id) on delete set null,
  reviewed_at    timestamptz,
  -- 가짜 묶기 결과. 실제 후보에서 뺀다.
  is_test        boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 같은 문제는 열려 있는(후보·보류) 것 하나만
create unique index improvement_candidates_one_open
  on public.improvement_candidates (source, agent, metric_key, group_key, is_test) nulls not distinct
  where status in ('candidate', 'held');

create table public.improvement_evidence (
  candidate_id uuid not null references public.improvement_candidates (id) on delete cascade,
  feedback_id  uuid not null references public.listing_feedback (id) on delete cascade,
  added_at     timestamptz not null default now(),
  primary key (candidate_id, feedback_id)
);

-- 리뷰가 어느 요청 묶음에 들어갔는지 (새 리뷰만 배정)
create table public.improvement_review_groups (
  feedback_id uuid not null references public.listing_feedback (id) on delete cascade,
  provider    text not null check (char_length(provider) <= 40),
  group_key   text check (char_length(group_key) <= 80),
  label       text check (char_length(label) <= 200),
  is_test     boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (feedback_id, provider)
);

-- 리뷰 글을 고치면 묶음을 다시 정한다.
create function public.improvement_clear_groups()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.review is distinct from old.review then
    delete from public.improvement_review_groups where feedback_id = new.id;
  end if;
  return null;
end;
$$;

revoke all on function public.improvement_clear_groups() from public, anon, authenticated;

create trigger listing_feedback_clear_groups
  after update of review on public.listing_feedback
  for each row execute function public.improvement_clear_groups();

-- 긴급 리뷰는 저장 즉시 후보로 올린다(주 1회를 기다리지 않음).
create function public.improvement_add_urgent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  if new.urgent_kind is null or (tg_op = 'UPDATE' and new.urgent_kind is not distinct from old.urgent_kind) then
    return null;
  end if;

  select id into target
  from public.improvement_candidates
  where source = 'urgent' and group_key = new.urgent_kind and not is_test
    and status in ('candidate', 'held');

  if target is null then
    insert into public.improvement_candidates (source, group_key, title, urgent)
    values (
      'urgent', new.urgent_kind,
      case new.urgent_kind
        when 'payment' then '결제 오류 신고'
        when 'privacy' then '개인정보 문제 신고'
        else '서비스 장애 신고'
      end,
      true
    )
    returning id into target;
  end if;

  insert into public.improvement_evidence (candidate_id, feedback_id)
  values (target, new.id)
  on conflict do nothing;

  update public.improvement_candidates c
  set evidence_count = (select count(*) from public.improvement_evidence e where e.candidate_id = c.id),
      users_count = (
        select count(distinct coalesce(f.user_id::text, f.id::text))
        from public.improvement_evidence e
        join public.listing_feedback f on f.id = e.feedback_id
        where e.candidate_id = c.id
      ),
      updated_at = now()
  where c.id = target;

  return null;
end;
$$;

revoke all on function public.improvement_add_urgent() from public, anon, authenticated;

create trigger listing_feedback_add_urgent
  after insert or update of review on public.listing_feedback
  for each row execute function public.improvement_add_urgent();

-- 4. 권한: 관리자만 조회 (근거에는 회원 번호가 없다) ------------------------------------
alter table public.improvement_candidates enable row level security;
alter table public.improvement_evidence enable row level security;
alter table public.improvement_review_groups enable row level security;
revoke all on public.improvement_candidates from anon, authenticated;
revoke all on public.improvement_evidence from anon, authenticated;
revoke all on public.improvement_review_groups from anon, authenticated;
grant select on public.improvement_candidates to authenticated;
grant select on public.improvement_evidence to authenticated;
grant select on public.improvement_review_groups to authenticated;

create policy "관리자만 개선 후보 조회"
  on public.improvement_candidates for select to authenticated
  using ((select public.is_admin()));
create policy "관리자만 후보 근거 조회"
  on public.improvement_evidence for select to authenticated
  using ((select public.is_admin()));
create policy "관리자만 리뷰 묶음 조회"
  on public.improvement_review_groups for select to authenticated
  using ((select public.is_admin()));

-- 5. 리뷰 묶기 --------------------------------------------------------------------
create function public.improvement_to_group(p_provider text, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'text', review)), '[]'::jsonb)
  from (
    select f.id, f.review
    from public.listing_feedback f
    where f.review is not null
      and f.created_at > now() - make_interval(days => public.pipeline_setting('improvement.window_days')::integer)
      and not exists (
        select 1 from public.improvement_review_groups g
        where g.feedback_id = f.id and g.provider = p_provider
      )
    order by f.created_at
    limit least(greatest(p_limit, 1), 100)
  ) picked;
$$;

-- p_items: [{ "id": 리뷰 번호, "group": 묶음 이름(요청이 아니면 null), "label": 묶음 설명 }]
create function public.improvement_record_groups(p_provider text, p_is_test boolean, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved integer;
begin
  insert into public.improvement_review_groups (feedback_id, provider, group_key, label, is_test)
  select f.id, p_provider, nullif(item ->> 'group', ''), item ->> 'label', p_is_test
  from jsonb_array_elements(p_items) as item
  join public.listing_feedback f on f.id = (item ->> 'id')::uuid
  on conflict (feedback_id, provider) do nothing;

  get diagnostics saved = row_count;
  return saved;
end;
$$;

-- 6. 주간 후보 정리 ----------------------------------------------------------------
create function public.improvement_weekly(p_include_test boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  window_days integer := public.pipeline_setting('improvement.window_days')::integer;
  min_users integer := public.pipeline_setting('improvement.min_users')::integer;
  cooldown integer := public.pipeline_setting('improvement.reject_cooldown_days')::integer;
  -- 연속 조건이 있는 지표 (A-2-1: 열람률 20% 미만 2주 연속)
  required_streak jsonb := '{"mail.open_rate": 2}';
  report record;
  warning jsonb;
  grp record;
  target uuid;
  rejected_at timestamptz;
  added integer := 0;
  updated integer := 0;
begin
  -- ① 품질 주의 항목 (가장 최근 품질 리포트)
  select * into report from public.quality_reports order by created_at desc limit 1;

  if report.id is not null then
    for warning in select * from jsonb_array_elements(report.warnings) loop
      continue when (warning ->> 'streak')::integer
        < coalesce((required_streak ->> (warning ->> 'agent' || '.' || (warning ->> 'key')))::integer, 1);

      select id into target
      from public.improvement_candidates
      where source = 'quality' and agent = warning ->> 'agent' and metric_key = warning ->> 'key'
        and status in ('candidate', 'held') and not is_test;

      if target is not null then
        update public.improvement_candidates
        set detail = warning ->> 'detail', streak = (warning ->> 'streak')::integer, updated_at = now()
        where id = target;
        updated := updated + 1;
        continue;
      end if;

      select max(reviewed_at) into rejected_at
      from public.improvement_candidates
      where source = 'quality' and agent = warning ->> 'agent' and metric_key = warning ->> 'key'
        and status = 'rejected';
      continue when rejected_at > now() - make_interval(days => cooldown);

      insert into public.improvement_candidates (source, agent, metric_key, title, detail, streak)
      values ('quality', warning ->> 'agent', warning ->> 'key',
              (warning ->> 'label') || ' 주의 (기준 ' || (warning ->> 'threshold') || ')',
              warning ->> 'detail', (warning ->> 'streak')::integer);
      added := added + 1;
    end loop;
  end if;

  -- ② 리뷰 반복 요청: 최근 30일, 서로 다른 사용자 수
  for grp in
    select g.group_key, g.is_test, max(g.label) as label
    from public.improvement_review_groups g
    where g.group_key is not null and (p_include_test or not g.is_test)
    group by g.group_key, g.is_test
  loop
    select id into target
    from public.improvement_candidates
    where source = 'review' and group_key = grp.group_key and is_test = grp.is_test
      and status in ('candidate', 'held');

    select max(reviewed_at) into rejected_at
    from public.improvement_candidates
    where source = 'review' and group_key = grp.group_key and is_test = grp.is_test and status = 'rejected';

    if target is null then
      continue when rejected_at > now() - make_interval(days => cooldown);

      -- 반려 이후의 새 근거로만 센다.
      continue when (
        select count(distinct coalesce(f.user_id::text, f.id::text))
        from public.improvement_review_groups g
        join public.listing_feedback f on f.id = g.feedback_id
        where g.group_key = grp.group_key and g.is_test = grp.is_test
          and f.created_at > greatest(now() - make_interval(days => window_days), coalesce(rejected_at, '-infinity'))
      ) < min_users;

      insert into public.improvement_candidates (source, group_key, title, is_test)
      values ('review', grp.group_key, coalesce(grp.label, grp.group_key), grp.is_test)
      returning id into target;
      added := added + 1;
    else
      updated := updated + 1;
    end if;

    -- 후보·보류 모두 근거를 계속 쌓는다.
    insert into public.improvement_evidence (candidate_id, feedback_id)
    select target, g.feedback_id
    from public.improvement_review_groups g
    join public.listing_feedback f on f.id = g.feedback_id
    where g.group_key = grp.group_key and g.is_test = grp.is_test
      and f.created_at > greatest(now() - make_interval(days => window_days), coalesce(rejected_at, '-infinity'))
    on conflict do nothing;
  end loop;

  -- 사람 수는 리뷰에서 그때그때 센다 (탈퇴 회원은 1건 = 1명)
  update public.improvement_candidates c
  set evidence_count = counts.evidence, users_count = counts.users, updated_at = now()
  from (
    select e.candidate_id, count(*) as evidence,
           count(distinct coalesce(f.user_id::text, f.id::text)) as users
    from public.improvement_evidence e
    join public.listing_feedback f on f.id = e.feedback_id
    group by e.candidate_id
  ) counts
  where c.id = counts.candidate_id and c.status in ('candidate', 'held');

  return jsonb_build_object(
    'added', added,
    'updated', updated,
    'new_this_week', (
      select count(*) from public.improvement_candidates
      where created_at > now() - interval '7 days' and not is_test
    ),
    'open', (
      select count(*) from public.improvement_candidates
      where status in ('candidate', 'held') and not is_test
    ),
    'target', '주 3~5건'
  );
end;
$$;

-- 7. 긴급 알림 (5분 모니터링이 사용) --------------------------------------------------
-- 알리지 않은 긴급 리뷰의 번호와 종류만 돌려준다. 글은 돌려주지 않는다.
create function public.improvement_urgent_unnotified()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', urgent_kind) order by created_at), '[]'::jsonb)
  from public.listing_feedback
  where urgent_kind is not null and urgent_notified_at is null;
$$;

create function public.improvement_mark_urgent_notified(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.listing_feedback set urgent_notified_at = now()
  where id = any (p_ids) and urgent_notified_at is null;
$$;

-- 8. 주간 실행에 개선 제안 단계를 붙인다 ---------------------------------------------
create or replace function public.weekly_start_run()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_run uuid;
begin
  insert into public.agent_runs (run_type)
  values ('weekly')
  returning id into new_run;

  insert into public.agent_steps (run_id, step_key, step_order)
  select new_run, step_key, step_order
  from unnest(array[
    'feedback_classify', 'feedback_second_check', 'feedback_report', 'quality_eval',
    'improvement_group', 'improvement_candidates'
  ]) with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

-- 9. 함수 실행 권한 ---------------------------------------------------------------
revoke all on function public.improvement_urgent_kind(text) from public, anon, authenticated;
revoke all on function public.improvement_to_group(text, integer) from public, anon, authenticated;
revoke all on function public.improvement_record_groups(text, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.improvement_weekly(boolean) from public, anon, authenticated;
revoke all on function public.improvement_urgent_unnotified() from public, anon, authenticated;
revoke all on function public.improvement_mark_urgent_notified(uuid[]) from public, anon, authenticated;

grant execute on function public.improvement_to_group(text, integer) to service_role;
grant execute on function public.improvement_record_groups(text, boolean, jsonb) to service_role;
grant execute on function public.improvement_weekly(boolean) to service_role;
grant execute on function public.improvement_urgent_unnotified() to service_role;
grant execute on function public.improvement_mark_urgent_notified(uuid[]) to service_role;

-- ===================== 11번: 20261119001000_collection.sql =====================
-- 6단계 준비: 수집일 기록, 매물 특징 글의 전화번호 가리기
-- 근거: 앱 개발/대화로그.md 턴 115~118 (11월 5일 자료는 수집일로 표시, 특징 글 전화번호 가림)
-- 되돌리기: supabase/rollback/20261119001000_collection_rollback.sql

-- 1. 수집 회차에 실제 수집 시각을 남긴다. 업로드 시각과 다를 수 있다(예: 11월 5일 수집 자료를 오늘 올림).
alter table public.ingest_batches add column collected_at timestamptz not null default now();

-- 2. 수집 시작: 수집 시각을 받고, 특징 글(features)의 전화번호·이메일을 가린 뒤 저장한다.
drop function public.pipeline_start_run(text, jsonb);

create function public.pipeline_start_run(p_source text, p_items jsonb, p_collected_at timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_batch uuid;
  new_run uuid;
  collected timestamptz := coalesce(p_collected_at, now());
  cleaned jsonb;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception '매물 목록이 비어 있습니다.';
  end if;
  if collected > now() + interval '1 hour' or collected < now() - interval '30 days' then
    raise exception '수집 시각이 올바르지 않습니다(30일 이내여야 합니다).';
  end if;

  select jsonb_agg(
    case when jsonb_typeof(item -> 'features') = 'string'
         then jsonb_set(item, '{features}', to_jsonb(public.mask_personal_text(item ->> 'features') ->> 'text'))
         else item end
  ) into cleaned
  from jsonb_array_elements(p_items) as item;

  insert into public.ingest_batches (source, row_count, payload, collected_at)
  values (p_source, jsonb_array_length(cleaned), cleaned, collected)
  returning id into new_batch;

  insert into public.agent_runs (run_type, batch_id)
  values ('refresh', new_batch)
  returning id into new_run;

  insert into public.agent_steps (run_id, step_key, step_order)
  select new_run, step_key, step_order
  from unnest(array['quality_check', 'diff', 'validate', 'score', 'mail'])
       with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

revoke all on function public.pipeline_start_run(text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.pipeline_start_run(text, jsonb, timestamptz) to service_role;

-- 3. 변화 비교: 확인 시각을 업로드 시각이 아니라 수집 시각으로 기록한다.
create or replace function public.pipeline_diff(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch public.ingest_batches%rowtype;
  item jsonb;
  sid text;
  next_status text;
  next_hash text;
  next_key text;
  current_row public.listings%rowtype;
  new_id uuid;
  fields jsonb;
  seen text[] := '{}';
  new_count integer := 0;
  changed_count integer := 0;
  relisted_count integer := 0;
  same_count integer := 0;
  gone_count integer := 0;
begin
  select b.* into batch
  from public.ingest_batches b
  join public.agent_runs r on r.batch_id = b.id
  where r.id = p_run;

  for item in select value from jsonb_array_elements(batch.payload) loop
    sid := item ->> 'id';
    continue when coalesce(sid, '') = '' or sid = any (seen);
    seen := array_append(seen, sid);

    next_status := case when item ->> 'status' = 'sold_out' then 'sold_out' else 'active' end;
    next_hash := md5(item::text);
    next_key := public.pipeline_identity_key(item);

    select * into current_row
    from public.listings
    where source = batch.source and source_listing_id = sid
    for update;

    if not found then
      insert into public.listings (source, source_listing_id, listing_data, identity_key, status, content_hash,
                                   first_seen_at, last_seen_at, last_checked_at)
      values (batch.source, sid, item, next_key, next_status, next_hash,
              batch.collected_at, batch.collected_at, batch.collected_at)
      returning id into new_id;

      if next_key is not null and exists (
        select 1 from public.listings
        where identity_key = next_key and status = 'gone' and id <> new_id
      ) then
        insert into public.listing_versions (listing_id, batch_id, change_type)
        values (new_id, batch.id, 'relisted');
        relisted_count := relisted_count + 1;
      else
        insert into public.listing_versions (listing_id, batch_id, change_type)
        values (new_id, batch.id, 'new');
        new_count := new_count + 1;
      end if;
    elsif current_row.status = 'gone' then
      update public.listings
      set listing_data = item, identity_key = next_key, status = next_status,
          content_hash = next_hash, gone_at = null,
          last_seen_at = batch.collected_at, last_checked_at = batch.collected_at
      where id = current_row.id;

      insert into public.listing_versions (listing_id, batch_id, change_type)
      values (current_row.id, batch.id, 'relisted');
      relisted_count := relisted_count + 1;
    elsif current_row.content_hash <> next_hash then
      select jsonb_object_agg(
        field,
        jsonb_build_object('before', current_row.listing_data -> field, 'after', item -> field)
      ) into fields
      from (
        select jsonb_object_keys(current_row.listing_data) as field
        union
        select jsonb_object_keys(item)
      ) as keys
      where current_row.listing_data -> field is distinct from item -> field;

      update public.listings
      set listing_data = item, identity_key = next_key, status = next_status,
          content_hash = next_hash, last_seen_at = batch.collected_at, last_checked_at = batch.collected_at
      where id = current_row.id;

      insert into public.listing_versions (listing_id, batch_id, change_type, changed_fields)
      values (current_row.id, batch.id, 'changed', fields);
      changed_count := changed_count + 1;
    else
      update public.listings
      set last_seen_at = batch.collected_at, last_checked_at = batch.collected_at
      where id = current_row.id;
      same_count := same_count + 1;
    end if;
  end loop;

  with departed as (
    update public.listings
    set status = 'gone', gone_at = batch.collected_at, last_checked_at = batch.collected_at
    where source = batch.source
      and status <> 'gone'
      and not (source_listing_id = any (seen))
    returning id
  ), recorded as (
    insert into public.listing_versions (listing_id, batch_id, change_type)
    select id, batch.id, 'gone' from departed
    returning 1
  )
  select count(*) into gone_count from recorded;

  return jsonb_build_object(
    'new', new_count, 'changed', changed_count, 'relisted', relisted_count,
    'unchanged', same_count, 'gone', gone_count
  );
end;
$$;

-- ===================== 12번: 20261119001100_search.sql =====================
-- 6-A: 매물 검색 (등급별 범위, 비로그인 상위 3개, 비로그인 조회 제한, 상태 표시)
-- 근거: 앱 개발/00_근거_기능_매핑.md U01·U02·U05·U06, 03_데이터_설계서.md 4절
-- 되돌리기: supabase/rollback/20261119001100_search_rollback.sql
--
-- 화면은 매물 표를 직접 읽지 못한다. 이 함수만 쓴다.
-- 로그인 회원은 본인 로그인으로, 비로그인은 서버(서비스 키)가 대신 호출한다.
-- 서비스 키로 호출하면 auth.uid()가 없으므로 비로그인 범위가 적용된다.

-- 1. 기준값 -------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('guest.search_hourly_limit', '30', '비로그인 검색 횟수 (IP당 1시간)'),
  ('search.page_size',          '20', '로그인 회원 한 번에 보여 주는 매물 수'),
  ('search.badge_days',         '7',  '신규·가격 변경 표시 기간 (일)');

-- 2. 비로그인 조회 기록 (IP는 서버에서 해시로 바꿔 저장한다) ---------------------------
create table public.guest_search_hits (
  id      bigint generated always as identity primary key,
  ip_hash text not null check (char_length(ip_hash) between 16 and 128),
  hit_at  timestamptz not null default now()
);

create index guest_search_hits_ip_idx on public.guest_search_hits (ip_hash, hit_at);

alter table public.guest_search_hits enable row level security;
revoke all on public.guest_search_hits from anon, authenticated;

-- 3. 지역 목록 (필터용 구·동) ---------------------------------------------------
create function public.search_areas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(gu, dongs order by gu), '{}'::jsonb)
  from (
    select listing_data ->> 'gu' as gu,
           jsonb_agg(distinct listing_data ->> 'dong') as dongs
    from public.listings
    where status = 'active' and listing_data ->> 'gu' is not null
    group by 1
  ) areas;
$$;

-- 4. 검색 ---------------------------------------------------------------------
-- p_filters: category_id(업종), gu[], dong[], rent_max(월세+관리비, 만원), deposit_max(만원), area_min, area_max(㎡)
-- 추천순은 선택한 업종의 사용 중인 점수 버전 점수로 정렬한다. 점수가 없으면 최근 확인순.
-- p_sort: recommended | rent | deposit | area | recent
create function public.search_listings(
  p_filters jsonb default '{}',
  p_sort text default 'recommended',
  p_offset integer default 0,
  p_ip_hash text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  is_guest boolean := tier = 'guest';
  page_size integer;
  hourly_limit integer := public.pipeline_setting('guest.search_hourly_limit')::integer;
  badge_days integer := public.pipeline_setting('search.badge_days')::integer;
  active_version bigint := (select id from public.scoring_versions where status = 'active' limit 1);
  category bigint := public.pipeline_num(p_filters ->> 'category_id')::bigint;
  sort_key text := coalesce(nullif(p_sort, ''), 'recommended');
  -- 목록이 아닌 값은 조건 없음으로 본다.
  gus text[] := case when jsonb_typeof(p_filters -> 'gu') = 'array'
                     then array(select jsonb_array_elements_text(p_filters -> 'gu')) else '{}' end;
  dongs text[] := case when jsonb_typeof(p_filters -> 'dong') = 'array'
                       then array(select jsonb_array_elements_text(p_filters -> 'dong')) else '{}' end;
  rent_max numeric := public.pipeline_num(p_filters ->> 'rent_max');
  deposit_max numeric := public.pipeline_num(p_filters ->> 'deposit_max');
  area_min numeric := public.pipeline_num(p_filters ->> 'area_min');
  area_max numeric := public.pipeline_num(p_filters ->> 'area_max');
  start_at integer := greatest(coalesce(p_offset, 0), 0);
  total integer;
  items jsonb;
begin
  if sort_key not in ('recommended', 'rent', 'deposit', 'area', 'recent') then
    sort_key := 'recommended';
  end if;

  if is_guest then
    -- 비로그인: 정렬·다음 쪽 없이 추천순 상위 몇 개만. IP당 조회 횟수를 제한한다.
    page_size := public.pipeline_setting('guest.listing_limit')::integer;
    sort_key := 'recommended';
    start_at := 0;

    if p_ip_hash is null or char_length(p_ip_hash) < 16 then
      return jsonb_build_object('tier', tier, 'error', 'ip_required');
    end if;

    delete from public.guest_search_hits where hit_at < now() - interval '1 day';
    if (select count(*) from public.guest_search_hits
        where ip_hash = p_ip_hash and hit_at > now() - interval '1 hour') >= hourly_limit then
      return jsonb_build_object('tier', tier, 'rate_limited', true, 'items', '[]'::jsonb, 'total', null);
    end if;
    insert into public.guest_search_hits (ip_hash) values (p_ip_hash);
  else
    page_size := public.pipeline_setting('search.page_size')::integer;
  end if;

  with matches as (
    select l.id as listing_id, l.listing_data as data, l.first_seen_at, l.last_checked_at, l.source,
           (select s.total_score from public.listing_scores s
            where s.listing_id = l.id and s.category_id = category and s.version_id = active_version) as score
    from public.listings l
    where l.status = 'active'
      -- 24시간 선공개: 구독 회원·관리자만 공개 시각 전 매물을 본다.
      and (tier in ('subscriber', 'admin') or l.public_at <= now())
      and (cardinality(gus) = 0 or l.listing_data ->> 'gu' = any (gus))
      and (cardinality(dongs) = 0 or l.listing_data ->> 'dong' = any (dongs))
      and (rent_max is null or coalesce(public.pipeline_num(l.listing_data ->> 'rent'), 0)
                               + coalesce(public.pipeline_num(l.listing_data ->> 'maintenance_fee'), 0) <= rent_max)
      and (deposit_max is null or public.pipeline_num(l.listing_data ->> 'deposit') <= deposit_max)
      and (area_min is null or public.pipeline_num(l.listing_data ->> 'area_m2') >= area_min)
      and (area_max is null or public.pipeline_num(l.listing_data ->> 'area_m2') <= area_max)
  ), ranked as (
    select count(*) over () as match_count,
           row_number() over (
             order by
               case when sort_key = 'recommended' then m.score end desc nulls last,
               case when sort_key = 'rent' then public.pipeline_num(m.data ->> 'rent') end asc nulls last,
               case when sort_key = 'deposit' then public.pipeline_num(m.data ->> 'deposit') end asc nulls last,
               case when sort_key = 'area' then public.pipeline_num(m.data ->> 'area_m2') end desc nulls last,
               -- 점수가 없거나 같으면 최근 확인순
               m.data ->> 'confirmed_at' desc nulls last,
               m.last_checked_at desc,
               m.listing_id
           ) as position,
           m.*
    from matches m
  )
  select coalesce(max(r.match_count), 0),
         coalesce(jsonb_agg(jsonb_build_object(
             'id', r.listing_id,
             'gu', r.data ->> 'gu', 'dong', r.data ->> 'dong',
             'floor', r.data ->> 'floor', 'total_floors', r.data ->> 'total_floors',
             'area_m2', public.pipeline_num(r.data ->> 'area_m2'),
             'deposit', public.pipeline_num(r.data ->> 'deposit'),
             'rent', public.pipeline_num(r.data ->> 'rent'),
             'maintenance_fee', public.pipeline_num(r.data ->> 'maintenance_fee'),
             'property_type', r.data ->> 'property_type', 'subtype', r.data ->> 'subtype',
             'building_name', r.data ->> 'building_name',
             'current_use', r.data ->> 'current_use', 'recommended_use', r.data ->> 'recommended_use',
             'confirmed_at', r.data ->> 'confirmed_at',
             'checked_at', r.last_checked_at,
             'source', r.source,
             'score', r.score,
             'is_new', r.first_seen_at > now() - make_interval(days => badge_days),
             'price_changed', exists (
               select 1 from public.listing_versions v
               where v.listing_id = r.listing_id and v.change_type = 'changed'
                 and v.created_at > now() - make_interval(days => badge_days)
                 and v.changed_fields ?| array['rent', 'deposit', 'maintenance_fee']
             ),
             'needs_check', exists (
               select 1 from public.listing_flags f where f.listing_id = r.listing_id and f.cleared_at is null
             )
           ) order by r.position) filter (where r.position > start_at and r.position <= start_at + page_size),
           '[]'::jsonb)
  into total, items
  from ranked r;

  return jsonb_build_object(
    'tier', tier,
    'total', total,
    'offset', start_at,
    'page_size', page_size,
    'sort', sort_key,
    'has_scores', active_version is not null and category is not null,
    'items', items,
    'rate_limited', false
  );
end;
$$;

-- 5. 실행 권한 ------------------------------------------------------------------
-- 비로그인(anon)은 직접 실행할 수 없다. 서버가 IP 제한을 걸어 대신 실행한다.
revoke all on function public.search_areas() from public, anon, authenticated;
revoke all on function public.search_listings(jsonb, text, integer, text) from public, anon, authenticated;
grant execute on function public.search_areas() to authenticated, service_role;
grant execute on function public.search_listings(jsonb, text, integer, text) to authenticated, service_role;
