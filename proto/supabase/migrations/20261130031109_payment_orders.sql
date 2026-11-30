-- 6-G 결제(시험 모드): 결제 주문 기록, 월 구독 요금 설정값
-- 흐름: 결제 버튼 → 주문 1건(ready) 저장 → 토스페이먼츠 결제창 → 승인 성공 시 paid + 구독 1개월 부여
-- 주문과 구독은 서버(서비스 키)만 바꾼다. 사용자는 자기 주문만 조회할 수 있다.
-- 되돌리기: supabase/rollback/20261130031109_payment_orders_rollback.sql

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

-- 월 구독 요금(원). 팀이 금액을 정하기 전까지 가정값 9,900원.
-- 바꾸는 법: 시험 DB 적용 전이면 이 숫자를 고친다. 적용 뒤라면 Supabase 화면이 아니라 새 migration 파일로 update 한다.
-- (관리자 설정값 화면은 보기 전용이다. 실서비스 DB에는 migration 파일만 적용된다.)
insert into public.app_settings (key, value, description) values
  ('subscription.monthly_price', '9900', '월 구독 요금 (원)')
on conflict (key) do nothing;
