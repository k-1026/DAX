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
