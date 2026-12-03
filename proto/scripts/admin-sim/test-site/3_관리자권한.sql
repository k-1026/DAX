-- 내 계정으로 시험 사이트 관리자 화면(/admin)을 보려면 관리자 권한이 필요하다. (시험 DB demo_d:on 전용)
-- 이미 관리자면 할 필요 없다. 먼저 ① 만 실행해서 확인.
-- '내이메일@example.com' 부분을 로그인에 쓰는 이메일로 바꿔서 실행한다(이 파일에 저장하지 말 것).

-- ① 지금 역할 보기: admin 이면 끝. user 면 ② 실행.
select u.email, p.role
from auth.users u join public.profiles p on p.id = u.id
where u.email = '내이메일@example.com';

-- ② 관리자 권한 주기
-- update public.profiles set role = 'admin'
-- where id = (select id from auth.users where email = '내이메일@example.com');

-- ③ 확인이 끝나면 원래대로(①에서 user 였던 경우만)
-- update public.profiles set role = 'user'
-- where id = (select id from auth.users where email = '내이메일@example.com');
