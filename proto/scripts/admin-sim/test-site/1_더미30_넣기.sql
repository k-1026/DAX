-- 시험 사이트 관리자 화면 확인용 더미 고객 30명 넣기 (시험 DB demo_d:on 전용)
-- 넣는 것: 가짜 회원 27명(@sim.test) + 비회원 3명의 AI 사용 기록, 구독·결제, 메일 동의, 탈퇴 기록
-- 넣지 않는 것: 매물·평가·리뷰(개선 후보 화면이 바뀌지 않게), 메일 발송(실제 메일 안 나감)
-- 가짜 회원은 비밀번호가 없어서 로그인할 수 없다.
-- 지우기: 2_더미30_지우기.sql  (끝나면 꼭 실행)
-- 전체를 한 번에 Run 하세요. 중간에 오류가 나면 아무것도 들어가지 않습니다.

begin;

-- 0. 안전장치 ----------------------------------------------------------------
do $guard$ begin
  -- 시험 DB에는 사라진(gone) 매물이 있고, 실서비스 DB에는 없다.
  if (select count(*) from public.listings where status = 'gone') = 0 then
    raise exception '여기는 실서비스 DB 같아요! 왼쪽 위 프로젝트를 시험 DB(demo_d:on)로 바꾸고 다시 실행하세요.';
  end if;
  if exists (select 1 from auth.users where email like '%@sim.test') then
    raise exception '더미가 이미 들어가 있어요. 2_더미30_지우기.sql 을 먼저 실행하세요.';
  end if;
end $guard$;

-- 1. 가짜 회원 27명 -----------------------------------------------------------
--  1~8  무료회원          9~14 구독 중         15 두 번 결제(2개월)   16 해지 예약
--  17   구독 만료          18 결제 실패         19 환불                20~21 AI 많이 쓰는 회원
--  22   AI 많이 쓰는 구독  23~24 평범한 회원     25 이메일 없음
--  26~27 탈퇴
-- 이름은 시연 영상용 흔한 가짜 이름(실제 사람과 무관). 지울 때는 이메일(@sim.test)로 찾으므로 이름은 상관없다.
insert into auth.users (id, email, raw_user_meta_data, created_at)
select ('00000000-0000-4000-8000-5130000000' || lpad(n::text, 2, '0'))::uuid,
       'sim' || lpad(n::text, 2, '0') || '@sim.test',
       jsonb_build_object('name', (array[
         '김민준', '이서연', '박지호', '최수아', '정도윤', '강하은', '조예준', '윤지유', '장시우',
         '임서윤', '한주원', '오하린', '서지훈', '신채원', '권현우', '황다은', '안준서', '송유나',
         '전건우', '홍소율', '고민재', '문지아', '양태윤', '손예린', '배승민', '백나연', '허재원'])[n]),
       now() - (n * interval '3 days')
from generate_series(1, 27) n;

-- 가입일·연락 이메일 맞추기(회원 정보 표는 가입 순간 자동으로 생김)
update public.profiles p
set created_at = u.created_at,
    contact_email = case when u.email = 'sim25@sim.test' then null else u.email end
from auth.users u
where u.id = p.id and u.email like '%@sim.test';

-- 2. 구독 --------------------------------------------------------------------
insert into public.subscriptions (user_id, status, current_period_start, current_period_end, canceled_at)
select ('00000000-0000-4000-8000-5130000000' || lpad(n::text, 2, '0'))::uuid,
       case when n = 16 then 'canceled' when n in (17, 19) then 'expired' else 'active' end,
       case when n = 15 then now() - interval '40 days'
            when n = 17 then now() - interval '45 days'
            when n = 19 then now() - interval '3 days'
            else now() - (n * interval '1 day') end,
       case when n = 15 then now() + interval '20 days'
            when n = 17 then now() - interval '15 days'
            when n = 19 then now() - interval '1 minute'
            when n = 9  then now() + interval '3 days'       -- 7일 안 만료 예시
            else now() + interval '30 days' - (n * interval '1 day') end,
       case when n = 16 then now() end
from generate_series(9, 22) n
where n not in (18, 20, 21);

-- 3. 결제 기록(시험 결제, 9,900원) --------------------------------------------
insert into public.payment_orders (order_id, user_id, amount, order_name, status, payment_key, method, is_test,
                                   approved_at, fail_code, fail_message, created_at, updated_at)
select 'sim-' || lpad(n::text, 2, '0') || '-' || k,
       ('00000000-0000-4000-8000-5130000000' || lpad(n::text, 2, '0'))::uuid,
       9900, 'D:ON 구독 1개월',
       case when n = 18 then 'failed' when n = 19 then 'canceled' else 'paid' end,
       case when n = 18 then null else 'sim-pk-' || lpad(n::text, 2, '0') || '-' || k end,
       '카드', true,
       case when n = 18 then null else t end,
       case when n = 18 then 'REJECT_CARD_COMPANY' end,
       case when n = 18 then '카드사 거절(시뮬레이션)' end,
       t, t
from generate_series(9, 22) n
cross join lateral generate_series(1, case when n = 15 then 2 else 1 end) k
cross join lateral (select case
    when n = 15 and k = 1 then now() - interval '40 days'
    when n = 15 then now() - interval '10 days'
    when n = 17 then now() - interval '45 days'
    else now() - (n * interval '1 day') end as t) d
where n not in (20, 21);

-- 4. AI 사용(최근 14일) --------------------------------------------------------
-- 회원 1~22는 사흘에 한 번꼴로 1~3번, 20·21은 오늘 하루 한도(5번), 22는 오늘 구독 한도(20번)
insert into public.ai_usage (user_id, feature, used_on, created_at)
select ('00000000-0000-4000-8000-5130000000' || lpad(n::text, 2, '0'))::uuid,
       case when (n + d + k) % 2 = 0 then 'ai1_search_text' else 'ai4_assistant' end,
       (now() at time zone 'Asia/Seoul')::date - d, now() - (d * interval '1 day')
from generate_series(1, 22) n
cross join generate_series(1, 13) d
cross join lateral generate_series(1, 1 + n % 3) k
where (n + d) % 3 = 0;

insert into public.ai_usage (user_id, feature, used_on)
select ('00000000-0000-4000-8000-5130000000' || lpad(n::text, 2, '0'))::uuid, 'ai4_assistant',
       (now() at time zone 'Asia/Seoul')::date
from generate_series(20, 22) n
cross join lateral generate_series(1, case when n = 22 then 20 else 5 end) k;

-- 비회원 3명(전체 한도 3번): 1번, 2번, 3번 사용
insert into public.ai_usage (guest_hash, feature, used_on)
select 'sim-guest-' || lpad(g::text, 8, '0'), 'ai1_search_text', (now() at time zone 'Asia/Seoul')::date - (k - 1)
from generate_series(1, 3) g
cross join lateral generate_series(1, g) k;

-- 5. 메일 수신 동의(1~20번) ---------------------------------------------------
insert into public.user_consents (user_id, consent_type, document_version)
select ('00000000-0000-4000-8000-5130000000' || lpad(n::text, 2, '0'))::uuid, 'email', 'sim'
from generate_series(1, 20) n;

-- 6. 탈퇴(26·27번): 회원 정보는 탈퇴 표시, 탈퇴 사유 기록
-- 탈퇴 사유 표에는 회원 번호가 없어서, 지울 때 알아보도록 시각의 끝자리(마이크로초)를 777777로 맞춘다.
update public.profiles set deleted_at = now()
where id in ('00000000-0000-4000-8000-513000000026', '00000000-0000-4000-8000-513000000027');

insert into public.account_withdrawals (reason_code, withdrawn_at)
values ('price',      date_trunc('second', now() - interval '2 days') + interval '0.777777 second'),
       ('no_listing', date_trunc('second', now() - interval '5 days') + interval '0.777777 second');

commit;

-- 7. 확인: 아래 숫자가 나오면 성공 ----------------------------------------------
select
  (select count(*) from auth.users where email like '%@sim.test')                       as "가짜 회원(27)",
  (select count(*) from public.subscriptions s join auth.users u on u.id = s.user_id
     where u.email like '%@sim.test')                                                    as "구독 기록(11)",
  (select count(*) from public.payment_orders where order_id like 'sim-%')               as "결제 기록(13)",
  (select count(*) from public.ai_usage a left join auth.users u on u.id = a.user_id
     where u.email like '%@sim.test' or a.guest_hash like 'sim-guest-%')                 as "AI 사용 기록",
  (select count(*) from public.account_withdrawals where to_char(withdrawn_at, 'US') = '777777') as "탈퇴 기록(2)";
