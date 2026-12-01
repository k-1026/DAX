-- 20261201060000_scoring_categories 되돌리기: 업종 목록 함수 삭제 (화면의 업종 칸이 다시 안 보이게 된다)
drop function if exists public.scoring_categories();
