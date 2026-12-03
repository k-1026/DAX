-- 되돌리기: 20261203030000_ai_cost.sql
-- 주의: AI 호출 기록(ai_calls)이 함께 지워진다.
drop function if exists public.admin_ai_cost(integer);
drop function if exists public.ai_call_log(text, text, boolean, integer, integer, integer);
drop table if exists public.ai_calls;
delete from public.app_settings where key like 'ai.price.%' or key = 'ai.krw_per_usd';
