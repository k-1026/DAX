-- 20261130071744_admin_review_actions 되돌리기: 관리자 버튼 함수 2개 삭제
-- 이미 처리한 후보·보정안의 상태 기록은 그대로 남는다(표는 원래 있던 것).
drop function if exists public.weight_proposal_review(uuid, text, text);
drop function if exists public.improvement_review(uuid, text, text);
