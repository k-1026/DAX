-- 20261201030405_payment_records 되돌리기: 함수 2개, 카드 정보 칸 3개 삭제, 탈퇴 시 결제 기록 함께 삭제(cascade)로 복구
-- 주의: 탈퇴한 회원의 결제 기록(user_id가 빈 줄)이 있으면 not null로 되돌릴 수 없어서 user_id는 빈칸 허용으로 둔다.
-- 시험 DB에서만 실행한다.
drop function if exists public.subscription_benefits();
drop function if exists public.payment_save_details(text, text, text, text);
alter table public.payment_orders
  drop column if exists card_issuer_code,
  drop column if exists card_number_masked,
  drop column if exists easy_pay_provider;
alter table public.payment_orders drop constraint if exists payment_orders_user_id_fkey;
alter table public.payment_orders
  add constraint payment_orders_user_id_fkey
  foreign key (user_id) references public.profiles (id) on delete cascade;
