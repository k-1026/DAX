-- 실서비스(uvepib) 적용 묶음 C: 저장소 new(c7a1b4c)의 migration 파일 27~32번을 글자 그대로 순서대로 이어 붙임
-- 한 번에 Run 하면 하나의 묶음으로 처리돼요. 중간에 오류가 나면 이 묶음 전체가 취소돼요.
-- 들어 있는 파일(번호 · 파일 · 지문 앞 12자리):
--   27 · 20261130031109_payment_orders.sql · 1b350853eb79
--   28 · 20261130071744_admin_review_actions.sql · 92541d4849e5
--   29 · 20261130160000_alerts.sql · e4aee96c6250
--   30 · 20261201030405_payment_records.sql · 79727a6557d7
--   31 · 20261201120000_browser_alerts.sql · 11adf9802c38
--   32 · 20261201143000_browser_alerts_listing.sql · 1241683afc3a


-- ===================== 27번: 20261130031109_payment_orders.sql =====================
-- 6-G 결제(시험 모드): 결제 주문 기록, 월 구독 요금 설정값, 결제·해지 DB 함수
-- 흐름: 결제 버튼 → payment_create_order(주문 ready 저장) → 토스페이먼츠 결제창
--       → 승인 성공 시 payment_complete(paid + 구독 1개월) / 실패 시 payment_mark_failed
-- 이 DB는 서버 키(service_role)도 표를 직접 쓰지 않고 아래 함수로만 쓴다(팀 방식).
-- 되돌리기: supabase/rollback/20261130031109_payment_orders_rollback.sql

-- 1. 결제 주문 표 --------------------------------------------------------------
create table public.payment_orders (
  id            bigint generated always as identity primary key,
  order_id      text not null unique check (char_length(order_id) between 6 and 64),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  amount        integer not null check (amount > 0),
  order_name    text not null,
  status        text not null default 'ready'
                check (status in ('ready', 'paid', 'failed', 'canceled')),
  payment_key   text unique,
  method        text,
  is_test       boolean not null default true,
  fail_code     text,
  fail_message  text,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index payment_orders_user_id_idx on public.payment_orders (user_id, created_at desc);

create trigger payment_orders_set_updated_at
  before update on public.payment_orders
  for each row execute function public.set_updated_at();

alter table public.payment_orders enable row level security;
revoke all on public.payment_orders from anon, authenticated;
grant select on public.payment_orders to authenticated;

create policy "본인 또는 관리자만 결제 주문 조회"
  on public.payment_orders for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- 2. 월 구독 요금 설정값 --------------------------------------------------------
-- 팀이 금액을 정하기 전까지 가정값 9,900원.
-- 바꾸는 법: 시험 DB 적용 전이면 이 숫자를 고친다. 적용 뒤라면 Supabase 화면이 아니라 새 migration 파일로 update 한다.
-- (관리자 설정값 화면은 보기 전용이다. 실서비스 DB에는 migration 파일만 적용된다.)
insert into public.app_settings (key, value, description) values
  ('subscription.monthly_price', '9900', '월 구독 요금 (원)')
on conflict (key) do nothing;

-- 3. 함수 ---------------------------------------------------------------------

-- 월 구독 요금(원). 설정값이 없거나 이상하면 9900.
create function public.payment_monthly_price()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case when jsonb_typeof(value) = 'number' and (value #>> '{}')::numeric >= 1
                 then (value #>> '{}')::numeric::integer end
       from public.app_settings where key = 'subscription.monthly_price'),
    9900);
$$;

-- 주문 1건 저장. 금액은 화면 값이 아니라 설정값으로 정한다.
create function public.payment_create_order(p_user_id uuid, p_order_id text, p_order_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  price integer := public.payment_monthly_price();
begin
  if not exists (select 1 from public.profiles where id = p_user_id and deleted_at is null) then
    return jsonb_build_object('ok', false, 'error', 'no_user');
  end if;
  insert into public.payment_orders (order_id, user_id, amount, order_name, is_test)
  values (p_order_id, p_user_id, price, p_order_name, true);
  return jsonb_build_object('ok', true, 'amount', price);
end;
$$;

-- 주문 조회(승인 전 본인·금액 확인용).
create function public.payment_get_order(p_order_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('user_id', user_id, 'amount', amount, 'status', status)
  from public.payment_orders where order_id = p_order_id;
$$;

-- 승인 실패 기록. 아직 ready인 주문만 바꾼다.
create function public.payment_mark_failed(p_order_id text, p_payment_key text, p_code text, p_message text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_orders
     set status = 'failed', payment_key = coalesce(p_payment_key, payment_key),
         fail_code = left(p_code, 100), fail_message = left(p_message, 500)
   where order_id = p_order_id and status = 'ready';
$$;

-- 승인 성공: 주문 ready → paid, 그리고 구독 1개월 부여를 한 번에 처리한다.
-- 같은 주문을 두 번 불러도 구독은 한 번만 늘어난다.
-- 이용 중이면 끝나는 날부터, 아니면 지금부터 1개월(그 날이 없는 달은 말일: PostgreSQL interval 규칙, 약관 제11조 2항).
create function public.payment_complete(p_order_id text, p_payment_key text, p_method text, p_approved_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  buyer uuid;
  live public.subscriptions%rowtype;
  granted boolean := false;
begin
  update public.payment_orders
     set status = 'paid', payment_key = p_payment_key, method = p_method,
         approved_at = coalesce(p_approved_at, now())
   where order_id = p_order_id and status = 'ready'
  returning user_id into buyer;

  if buyer is not null then
    granted := true;
    select * into live from public.subscriptions
     where user_id = buyer
       and status in ('active', 'past_due', 'canceled')
       and current_period_end > now()
     order by current_period_end desc
     limit 1
     for update;

    if found then
      update public.subscriptions
         set status = 'active', canceled_at = null, grace_until = null,
             current_period_end = live.current_period_end + interval '1 month'
       where id = live.id;
    else
      insert into public.subscriptions (user_id, status, current_period_start, current_period_end)
      values (buyer, 'active', now(), now() + interval '1 month');
    end if;
  else
    select user_id into buyer from public.payment_orders where order_id = p_order_id and status = 'paid';
    if buyer is null then
      return jsonb_build_object('ok', false, 'error', 'not_ready');
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'granted', granted,
    'period_end', (select max(current_period_end) from public.subscriptions
                    where user_id = buyer and status in ('active', 'past_due', 'canceled')
                      and current_period_end > now())
  );
end;
$$;

-- 해지: 로그인한 본인 구독만. 이미 결제한 기간이 끝날 때까지는 계속 이용(약관 제12조 2항).
create function public.subscription_cancel()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  changed integer;
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  update public.subscriptions
     set status = 'canceled', canceled_at = now()
   where user_id = viewer and status in ('active', 'past_due');
  get diagnostics changed = row_count;
  return jsonb_build_object('ok', true, 'canceled', changed > 0);
end;
$$;

revoke all on function public.payment_monthly_price() from public, anon, authenticated;
revoke all on function public.payment_create_order(uuid, text, text) from public, anon, authenticated;
revoke all on function public.payment_get_order(text) from public, anon, authenticated;
revoke all on function public.payment_mark_failed(text, text, text, text) from public, anon, authenticated;
revoke all on function public.payment_complete(text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.subscription_cancel() from public, anon, authenticated;

grant execute on function public.payment_monthly_price() to authenticated, service_role;
grant execute on function public.payment_create_order(uuid, text, text) to service_role;
grant execute on function public.payment_get_order(text) to service_role;
grant execute on function public.payment_mark_failed(text, text, text, text) to service_role;
grant execute on function public.payment_complete(text, text, text, timestamptz) to service_role;
grant execute on function public.subscription_cancel() to authenticated;

-- ===================== 28번: 20261130071744_admin_review_actions.sql =====================
-- 관리자 버튼: 개선 후보 채택·보류·반려, 가중치 보정안 승인·반려
-- 두 표는 관리자도 읽기만 되므로(직접 쓰기 막힘), 관리자 확인 후 상태를 바꾸는 함수 2개를 추가한다.
-- 누가·언제·왜 바꿨는지(reviewed_by, reviewed_at, 이유)를 함께 남긴다.
-- 보정안 승인은 "팀이 승인했다"는 기록만 남긴다. 점수 가중치를 실제로 바꾸지는 않는다(조정 크기는 스코어링 확정 뒤).
-- 되돌리기: supabase/rollback/20261130071744_admin_review_actions_rollback.sql

-- 개선 후보 처리. 열린 후보(후보·보류)만 바꿀 수 있고, 채택·반려된 후보는 끝난 것으로 본다.
-- 보류는 나중에 다시 채택·반려할 수 있다. 반려는 이유가 꼭 있어야 한다.
create function public.improvement_review(p_id uuid, p_status text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  why text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if viewer is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'admin_only');
  end if;
  if p_status not in ('adopted', 'held', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'bad_status');
  end if;
  if p_status = 'rejected' and why is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;

  update public.improvement_candidates
     set status = p_status, reason = why, reviewed_by = viewer, reviewed_at = now()
   where id = p_id and status in ('candidate', 'held');
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_open');
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

-- 보정안 승인·반려. 승인 대기(pending)인 것만. 반려는 이유가 꼭 있어야 한다.
create function public.weight_proposal_review(p_id uuid, p_status text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  why text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
begin
  if viewer is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'admin_only');
  end if;
  if p_status not in ('approved', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'bad_status');
  end if;
  if p_status = 'rejected' and why is null then
    return jsonb_build_object('ok', false, 'error', 'reason_required');
  end if;

  update public.weight_proposals
     set status = p_status, review_reason = why, reviewed_by = viewer, reviewed_at = now()
   where id = p_id and status = 'pending';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_pending');
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

revoke all on function public.improvement_review(uuid, text, text) from public, anon, authenticated;
revoke all on function public.weight_proposal_review(uuid, text, text) from public, anon, authenticated;
grant execute on function public.improvement_review(uuid, text, text) to authenticated;
grant execute on function public.weight_proposal_review(uuid, text, text) to authenticated;

-- ===================== 29번: 20261130160000_alerts.sql =====================
-- 알림함(주 1회): 로그인한 모든 회원에게 지난 7일 동안의 매물 소식을 사이트 안 알림으로 쌓는다.
-- 내용은 구독 묶음 메일과 같다: 내 조건에 맞는 새 매물, 담은 매물의 변경, 담은 매물 거래 완료.
-- 매주 월요일 주간 실행(/api/cron/weekly)의 첫 단계(alerts_weekly)에서 만든다.
-- 이 DB는 서버 키(service_role)도 표를 직접 쓰지 않고 아래 함수로만 쓴다(팀 방식).
-- 되돌리기: supabase/rollback/20261130160000_alerts_rollback.sql

-- 1. 알림 표 ------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null default 'weekly_digest' check (kind in ('weekly_digest')),
  week_start  date not null,
  payload     jsonb not null default '{}',
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, kind, week_start)
);

create index notifications_user_id_idx on public.notifications (user_id, week_start desc);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create policy "본인 알림만 조회"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

-- 2. 주간 알림 만들기 (서버 전용) --------------------------------------------------
-- 같은 주에 다시 실행해도 회원마다 한 건만 만든다(재시도 안전).
-- 조건을 저장하지 않은 회원에게는 새 매물을 넣지 않는다(mail_listing_matches 규칙과 같음).
create function public.notifications_build_weekly(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  week date := (date_trunc('week', p_now at time zone 'Asia/Seoul'))::date;
  made integer;
begin
  with changes as (
    select l.id as listing_id, l.status, l.listing_data, l.public_at,
           bool_or(v.change_type in ('new', 'relisted')) as is_new,
           bool_or(v.change_type = 'changed') as is_changed,
           bool_or(v.change_type in ('changed', 'gone')) as maybe_gone,
           (array_agg(v.changed_fields order by v.created_at desc, v.id desc)
              filter (where v.change_type = 'changed'))[1] as fields
    from public.listing_versions v
    join public.listings l on l.id = v.listing_id
    where v.created_at > p_now - interval '7 days'
      and v.created_at <= p_now
    group by l.id
  ), members as (
    select p.id, coalesce(pref.filters, '{}'::jsonb) as filters
    from public.profiles p
    left join public.user_preferences pref on pref.user_id = p.id
    where p.deleted_at is null
  ), saved as (
    select distinct sl.user_id, s.listing_id
    from public.saved_listings s
    join public.saved_lists sl on sl.id = s.list_id
  ), built as (
    select m.id as user_id,
      (
        select coalesce(jsonb_agg(picked.card), '[]'::jsonb)
        from (
          select jsonb_build_object('listing_id', c.listing_id, 'data', c.listing_data) as card
          from changes c
          where c.is_new and c.status = 'active' and c.public_at <= p_now
            and public.mail_listing_matches(m.filters, c.listing_data)
          order by public.pipeline_num(c.listing_data ->> 'rent') nulls last, c.listing_id
          limit 5
        ) picked
      ) as new_items,
      (
        select count(*)::integer
        from changes c
        where c.is_new and c.status = 'active' and c.public_at <= p_now
          and public.mail_listing_matches(m.filters, c.listing_data)
      ) as new_total,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'listing_id', c.listing_id, 'data', c.listing_data, 'fields', c.fields
        ) order by c.listing_id), '[]'::jsonb)
        from changes c
        join saved s on s.listing_id = c.listing_id and s.user_id = m.id
        where c.is_changed and c.status = 'active'
      ) as changed_items,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'listing_id', c.listing_id, 'data', c.listing_data
        ) order by c.listing_id), '[]'::jsonb)
        from changes c
        join saved s on s.listing_id = c.listing_id and s.user_id = m.id
        where c.maybe_gone and c.status in ('gone', 'sold_out')
      ) as sold_items
    from members m
  )
  insert into public.notifications (user_id, kind, week_start, payload)
  select user_id, 'weekly_digest', week, jsonb_build_object(
    'new', new_items, 'new_total', new_total, 'changed', changed_items, 'sold', sold_items
  )
  from built
  where new_total > 0 or jsonb_array_length(changed_items) > 0 or jsonb_array_length(sold_items) > 0
  on conflict (user_id, kind, week_start) do nothing;

  get diagnostics made = row_count;
  return jsonb_build_object('week_start', week, 'created', made);
end;
$$;

-- 3. 회원용: 내 알림 목록, 안 읽은 개수, 읽음 표시 -----------------------------------
create function public.my_notifications(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  return jsonb_build_object(
    'ok', true,
    'unread', (select count(*)::integer from public.notifications
               where user_id = viewer and read_at is null),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', n.id, 'kind', n.kind, 'week_start', n.week_start, 'payload', n.payload,
        'read_at', n.read_at, 'created_at', n.created_at
      ) order by n.week_start desc, n.created_at desc), '[]'::jsonb)
      from (
        select * from public.notifications
        where user_id = viewer
        order by week_start desc, created_at desc
        limit least(greatest(coalesce(p_limit, 20), 1), 50)
      ) n
    )
  );
end;
$$;

create function public.my_unread_notifications()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.notifications
  where user_id = (select auth.uid()) and read_at is null;
$$;

-- p_id 를 비우면 내 알림을 모두 읽음으로 표시한다.
create function public.notification_mark_read(p_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  changed integer;
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  update public.notifications
  set read_at = now()
  where user_id = viewer and read_at is null and (p_id is null or id = p_id);
  get diagnostics changed = row_count;
  return jsonb_build_object('ok', true, 'updated', changed);
end;
$$;

-- 4. 주간 실행 단계에 알림 만들기 추가 (맨 앞: 다른 단계가 실패해도 알림은 먼저 만든다) ----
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
    'alerts_weekly',
    'feedback_classify', 'feedback_second_check', 'feedback_report', 'quality_eval',
    'improvement_group', 'improvement_candidates'
  ]) with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

-- 5. 실행 권한 ----------------------------------------------------------------
revoke all on function public.notifications_build_weekly(timestamptz) from public, anon, authenticated;
revoke all on function public.my_notifications(integer) from public, anon, authenticated;
revoke all on function public.my_unread_notifications() from public, anon, authenticated;
revoke all on function public.notification_mark_read(uuid) from public, anon, authenticated;

grant execute on function public.notifications_build_weekly(timestamptz) to service_role;
grant execute on function public.my_notifications(integer) to authenticated;
grant execute on function public.my_unread_notifications() to authenticated;
grant execute on function public.notification_mark_read(uuid) to authenticated;

-- ===================== 30번: 20261201030405_payment_records.sql =====================
-- 결제 기록 보완 (A 확인 사항 12/1)
-- 1) 회원이 탈퇴해도 결제 기록은 남긴다. 회원 연결(user_id)만 비운다.
--    처리방침·전자상거래법: 대금결제 기록 5년 보관. 동의 기록(user_consents)과 같은 방식(on delete set null).
-- 2) 결제 기록에 카드사 코드, 결제대행사가 가린 카드번호, 간편결제 이름을 저장한다(관리자 결제 기록 화면용).
-- 3) 구독 혜택(AI 하루 횟수)을 로그인 회원이 읽을 수 있는 함수. 설정값 표는 관리자만 읽을 수 있어서 함수로 연다.
-- 20261130031109_payment_orders.sql은 이미 적용돼 고치지 않고 이 파일로 바꾼다.
-- 되돌리기: supabase/rollback/20261201030405_payment_records_rollback.sql

-- 1. 탈퇴해도 결제 기록 남기기 ------------------------------------------------
alter table public.payment_orders alter column user_id drop not null;
alter table public.payment_orders drop constraint payment_orders_user_id_fkey;
alter table public.payment_orders
  add constraint payment_orders_user_id_fkey
  foreign key (user_id) references public.profiles (id) on delete set null;

-- 2. 카드 정보 칸 -------------------------------------------------------------
-- 카드번호는 토스가 가린 그대로만 저장한다(예: 43301234****123*). 가림 표시(*)가 없으면 저장하지 않는다.
alter table public.payment_orders
  add column card_issuer_code   text check (char_length(card_issuer_code) <= 10),
  add column card_number_masked text check (char_length(card_number_masked) <= 30 and card_number_masked like '%*%'),
  add column easy_pay_provider  text check (char_length(easy_pay_provider) <= 40);

-- 승인 뒤 카드 정보 저장. 결제 완료(paid)된 주문에만, 서버만 부를 수 있다.
create function public.payment_save_details(
  p_order_id text, p_card_issuer_code text, p_card_number_masked text, p_easy_pay_provider text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_orders
     set card_issuer_code   = nullif(left(btrim(coalesce(p_card_issuer_code, '')), 10), ''),
         card_number_masked = case when p_card_number_masked like '%*%'
                                   then left(btrim(p_card_number_masked), 30) end,
         easy_pay_provider  = nullif(left(btrim(coalesce(p_easy_pay_provider, '')), 40), '')
   where order_id = p_order_id and status = 'paid';
$$;

-- 3. 구독 혜택 읽기 -----------------------------------------------------------
-- 설정값이 없거나 이상하면 20 (20261126000100_ai_limits_update 기준).
create function public.subscription_benefits()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'ai_daily_limit',
    coalesce(
      (select case when jsonb_typeof(value) = 'number' and (value #>> '{}')::numeric >= 0
                   then (value #>> '{}')::numeric::integer end
         from public.app_settings where key = 'subscriber.ai_daily_limit'),
      20));
$$;

revoke all on function public.payment_save_details(text, text, text, text) from public, anon, authenticated;
revoke all on function public.subscription_benefits() from public, anon, authenticated;
grant execute on function public.payment_save_details(text, text, text, text) to service_role;
grant execute on function public.subscription_benefits() to authenticated;

-- ===================== 31번: 20261201120000_browser_alerts.sql =====================
-- 브라우저 알림(구독 회원 새 매물 알림): 회원이 허락한 브라우저 주소를 저장하고,
-- 매물 갱신 때 구독 회원 중 조건에 맞는 새 매물이 있는 사람의 브라우저로 알림을 보낸다.
-- 알림 켜기·시험 알림은 로그인 회원 누구나, 새 매물 알림은 구독 회원에게만.
-- 이 DB는 서버 키(service_role)도 표를 직접 쓰지 않고 아래 함수로만 쓴다(팀 방식).
-- 되돌리기: supabase/rollback/20261201120000_browser_alerts_rollback.sql

-- 1. 브라우저 알림 주소 표 -----------------------------------------------------------
-- endpoint: 브라우저 회사(구글·모질라 등)가 준 알림 받는 주소. 브라우저마다 하나.
create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  endpoint     text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh       text not null check (length(p256dh) between 1 and 200),
  auth         text not null check (length(auth) between 1 and 100),
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- 2. 회원용: 알림 켜기·끄기, 내 브라우저 목록 ------------------------------------------
-- 같은 브라우저에서 다른 계정으로 다시 켜면 그 계정으로 옮긴다(브라우저 하나 = 주인 하나).
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  if p_endpoint is null or p_endpoint not like 'https://%' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 1 and 200
     or coalesce(length(p_auth), 0) not between 1 and 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  -- 한 회원당 브라우저 10개까지
  if (select count(*) from public.push_subscriptions
      where user_id = viewer and endpoint <> p_endpoint) >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (viewer, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        created_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

-- p_endpoint 를 비우면 내 브라우저 알림을 모두 끈다.
create function public.push_unsubscribe(p_endpoint text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  removed integer;
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  delete from public.push_subscriptions
  where user_id = viewer and (p_endpoint is null or endpoint = p_endpoint);
  get diagnostics removed = row_count;
  return jsonb_build_object('ok', true, 'removed', removed);
end;
$$;

-- 시험 알림을 보낼 때 쓰는 내 브라우저 목록(본인 것만).
create function public.my_push_targets()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
  ) order by s.created_at), '[]'::jsonb)
  from public.push_subscriptions s
  where s.user_id = (select auth.uid());
$$;

-- 3. 서버 전용: 매물 갱신 1회에서 알림 받을 구독 회원 브라우저 모으기 -------------------
-- 대상: 구독 중(메일과 같은 기준) + 이번 갱신에 조건에 맞는 새 매물이 있음 + 브라우저 알림 켬.
-- 메일 동의와는 따로 본다(브라우저 알림은 회원이 브라우저에서 직접 허락한 것).
create function public.push_collect_batch(p_run uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with batch as (
    select batch_id from public.agent_runs where id = p_run
  ), changes as (
    select v.listing_id, l.listing_data
    from public.listing_versions v
    join public.listings l on l.id = v.listing_id
    where v.batch_id = (select batch_id from batch)
      and v.change_type in ('new', 'relisted')
      and l.status = 'active'
  ), members as (
    select p.id, coalesce(pref.filters, '{}'::jsonb) as filters
    from public.profiles p
    left join public.user_preferences pref on pref.user_id = p.id
    where p.deleted_at is null
      and exists (
        select 1 from public.subscriptions s
        where s.user_id = p.id
          and (
            (s.status in ('active', 'canceled') and s.current_period_end > now())
            or (s.status = 'past_due' and s.grace_until > now())
          )
      )
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
  ), built as (
    select m.id,
      (select count(*)::integer from changes c
       where public.mail_listing_matches(m.filters, c.listing_data)) as new_total,
      (select c.listing_data from changes c
       where public.mail_listing_matches(m.filters, c.listing_data)
       order by public.pipeline_num(c.listing_data ->> 'rent') nulls last, c.listing_id
       limit 1) as top
    from members m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', b.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth,
    'new_total', b.new_total, 'top', b.top
  ) order by b.id, ps.created_at), '[]'::jsonb)
  from built b
  join public.push_subscriptions ps on ps.user_id = b.id
  where b.new_total > 0;
$$;

-- 보낸 결과 기록: 성공이면 보낸 시각, 브라우저가 알림을 끈 경우(404·410)면 주소를 지운다.
create function public.push_mark_result(p_endpoint text, p_gone boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_gone then
    delete from public.push_subscriptions where endpoint = p_endpoint;
  else
    update public.push_subscriptions set last_sent_at = now() where endpoint = p_endpoint;
  end if;
end;
$$;

-- 4. 실행 권한 ----------------------------------------------------------------
revoke all on function public.push_subscribe(text, text, text) from public, anon, authenticated;
revoke all on function public.push_unsubscribe(text) from public, anon, authenticated;
revoke all on function public.my_push_targets() from public, anon, authenticated;
revoke all on function public.push_collect_batch(uuid) from public, anon, authenticated;
revoke all on function public.push_mark_result(text, boolean) from public, anon, authenticated;

grant execute on function public.push_subscribe(text, text, text) to authenticated;
grant execute on function public.push_unsubscribe(text) to authenticated;
grant execute on function public.my_push_targets() to authenticated;
grant execute on function public.push_collect_batch(uuid) to service_role;
grant execute on function public.push_mark_result(text, boolean) to service_role;

-- ===================== 32번: 20261201143000_browser_alerts_listing.sql =====================
-- 브라우저 알림: 알림을 누르면 대표 매물 상세로 가도록, 알림 대상에 대표 매물 번호(top_id)를 함께 넘긴다.
-- 20261201120000_browser_alerts.sql 의 push_collect_batch 를 새 버전으로 바꾼다(그 파일은 고치지 않음).
-- 대표 매물 고르는 기준은 그대로(조건 맞는 새 매물 중 월세 낮은 순). 권한도 그대로 유지된다.
-- 되돌리기: supabase/rollback/20261201143000_browser_alerts_listing_rollback.sql

create or replace function public.push_collect_batch(p_run uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with batch as (
    select batch_id from public.agent_runs where id = p_run
  ), changes as (
    select v.listing_id, l.listing_data
    from public.listing_versions v
    join public.listings l on l.id = v.listing_id
    where v.batch_id = (select batch_id from batch)
      and v.change_type in ('new', 'relisted')
      and l.status = 'active'
  ), members as (
    select p.id, coalesce(pref.filters, '{}'::jsonb) as filters
    from public.profiles p
    left join public.user_preferences pref on pref.user_id = p.id
    where p.deleted_at is null
      and exists (
        select 1 from public.subscriptions s
        where s.user_id = p.id
          and (
            (s.status in ('active', 'canceled') and s.current_period_end > now())
            or (s.status = 'past_due' and s.grace_until > now())
          )
      )
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
  ), built as (
    select m.id,
      (select count(*)::integer from changes c
       where public.mail_listing_matches(m.filters, c.listing_data)) as new_total,
      (select jsonb_build_object('id', c.listing_id, 'data', c.listing_data) from changes c
       where public.mail_listing_matches(m.filters, c.listing_data)
       order by public.pipeline_num(c.listing_data ->> 'rent') nulls last, c.listing_id
       limit 1) as picked
    from members m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', b.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth,
    'new_total', b.new_total, 'top', b.picked -> 'data', 'top_id', b.picked ->> 'id'
  ) order by b.id, ps.created_at), '[]'::jsonb)
  from built b
  join public.push_subscriptions ps on ps.user_id = b.id
  where b.new_total > 0;
$$;
