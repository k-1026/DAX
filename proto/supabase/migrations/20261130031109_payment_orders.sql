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
