-- 20261130160000_alerts 되돌리기: 알림 함수와 알림 표 삭제, 주간 실행 단계를 알림 없는 원래 모양으로.
drop function if exists public.notification_mark_read(uuid);
drop function if exists public.my_unread_notifications();
drop function if exists public.my_notifications(integer);
drop function if exists public.notifications_build_weekly(timestamptz);
drop table if exists public.notifications;

create or replace function public.weekly_start_run()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_run uuid;
begin
  insert into public.agent_runs (run_type)
  values ('weekly')
  returning id into new_run;

  insert into public.agent_steps (run_id, step_key, step_order)
  select new_run, step_key, step_order
  from unnest(array[
    'feedback_classify', 'feedback_second_check', 'feedback_report', 'quality_eval',
    'improvement_group', 'improvement_candidates'
  ]) with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;
