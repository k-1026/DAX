-- 20261130000100_payment_orders 되돌리기: 결제 주문 표와 월 구독 요금 설정값 삭제
-- 주의: 결제 기록이 함께 지워진다. 시험 DB에서만 실행한다.
delete from public.app_settings where key = 'subscription.monthly_price';
drop table if exists public.payment_orders;
