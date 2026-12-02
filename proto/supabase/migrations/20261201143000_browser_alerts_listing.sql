-- 브라우저 알림: 알림을 누르면 대표 매물 상세로 가도록, 알림 대상에 대표 매물 번호(top_id)를 함께 넘긴다.
-- 20261201120000_browser_alerts.sql 의 push_collect_batch 를 새 버전으로 바꾼다(그 파일은 고치지 않음).
-- 대표 매물 고르는 기준은 그대로(조건 맞는 새 매물 중 월세 낮은 순). 권한도 그대로 유지된다.
-- 되돌리기: supabase/rollback/20261201143000_browser_alerts_listing_rollback.sql

create or replace function public.push_collect_batch(p_run uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with batch as (
    select batch_id from public.agent_runs where id = p_run
  ), changes as (
    select v.listing_id, l.listing_data
    from public.listing_versions v
    join public.listings l on l.id = v.listing_id
    where v.batch_id = (select batch_id from batch)
      and v.change_type in ('new', 'relisted')
      and l.status = 'active'
  ), members as (
    select p.id, coalesce(pref.filters, '{}'::jsonb) as filters
    from public.profiles p
    left join public.user_preferences pref on pref.user_id = p.id
    where p.deleted_at is null
      and exists (
        select 1 from public.subscriptions s
        where s.user_id = p.id
          and (
            (s.status in ('active', 'canceled') and s.current_period_end > now())
            or (s.status = 'past_due' and s.grace_until > now())
          )
      )
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
  ), built as (
    select m.id,
      (select count(*)::integer from changes c
       where public.mail_listing_matches(m.filters, c.listing_data)) as new_total,
      (select jsonb_build_object('id', c.listing_id, 'data', c.listing_data) from changes c
       where public.mail_listing_matches(m.filters, c.listing_data)
       order by public.pipeline_num(c.listing_data ->> 'rent') nulls last, c.listing_id
       limit 1) as picked
    from members m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', b.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth,
    'new_total', b.new_total, 'top', b.picked -> 'data', 'top_id', b.picked ->> 'id'
  ) order by b.id, ps.created_at), '[]'::jsonb)
  from built b
  join public.push_subscriptions ps on ps.user_id = b.id
  where b.new_total > 0;
$$;
