-- 20261130031109_payment_orders 되돌리기: 결제·해지 함수, 결제 주문 표, 월 구독 요금 설정값 삭제
-- 주의: 결제 기록이 함께 지워진다. 시험 DB에서만 실행한다. (구독 표 subscriptions는 원래 있던 것이라 그대로 둔다)
drop function if exists public.subscription_cancel();
drop function if exists public.payment_complete(text, text, text, timestamptz);
drop function if exists public.payment_mark_failed(text, text, text, text);
drop function if exists public.payment_get_order(text);
drop function if exists public.payment_create_order(uuid, text, text);
drop function if exists public.payment_monthly_price();
delete from public.app_settings where key = 'subscription.monthly_price';
drop table if exists public.payment_orders;
