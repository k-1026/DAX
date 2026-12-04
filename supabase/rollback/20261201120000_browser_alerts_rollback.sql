-- 되돌리기: 20261201120000_browser_alerts.sql
-- 브라우저 알림 함수와 표를 지운다(저장된 브라우저 알림 주소도 함께 지워짐).
drop function if exists public.push_mark_result(text, boolean);
drop function if exists public.push_collect_batch(uuid);
drop function if exists public.my_push_targets();
drop function if exists public.push_unsubscribe(text);
drop function if exists public.push_subscribe(text, text, text);
drop table if exists public.push_subscriptions;
