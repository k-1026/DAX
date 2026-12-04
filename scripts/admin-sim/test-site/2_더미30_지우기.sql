-- 1_더미30_넣기.sql 로 넣은 더미를 모두 지운다 (시험 DB demo_d:on 전용)
-- 더미만 골라서 지운다: 이메일 @sim.test, 주문 번호 sim-, 비회원 표시 sim-guest-, 탈퇴 시각 끝자리 777777
-- 전체를 한 번에 Run 하세요.

begin;

do $guard$ begin
  if (select count(*) from public.listings where status = 'gone') = 0 then
    raise exception '여기는 실서비스 DB 같아요! 왼쪽 위 프로젝트를 시험 DB(demo_d:on)로 바꾸고 다시 실행하세요.';
  end if;
end $guard$;

-- 회원을 지워도 남는 기록(AI 사용·결제·동의는 "탈퇴해도 보관" 규칙이라 자동으로 안 지워짐)을 먼저 지운다.
delete from public.ai_usage
where guest_hash like 'sim-guest-%'
   or user_id in (select id from auth.users where email like '%@sim.test');

delete from public.payment_orders
where order_id like 'sim-%'
   or user_id in (select id from auth.users where email like '%@sim.test');

delete from public.user_consents
where user_id in (select id from auth.users where email like '%@sim.test');

delete from public.account_withdrawals where to_char(withdrawn_at, 'US') = '777777';

-- 가짜 회원 삭제(회원 정보·구독은 함께 지워짐)
delete from auth.users where email like '%@sim.test';

commit;

-- 확인: 모두 0이면 성공
select
  (select count(*) from auth.users where email like '%@sim.test')                          as "가짜 회원",
  (select count(*) from public.payment_orders where order_id like 'sim-%')                  as "결제 기록",
  (select count(*) from public.ai_usage where guest_hash like 'sim-guest-%')                as "비회원 AI",
  (select count(*) from public.account_withdrawals where to_char(withdrawn_at, 'US') = '777777') as "탈퇴 기록";
