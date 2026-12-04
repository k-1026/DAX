-- 되돌리기: 20261201143000_browser_alerts_listing.sql
-- push_collect_batch 를 20261201120000_browser_alerts.sql 버전(대표 매물 번호 없음)으로 되돌린다.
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
      (select c.listing_data from changes c
       where public.mail_listing_matches(m.filters, c.listing_data)
       order by public.pipeline_num(c.listing_data ->> 'rent') nulls last, c.listing_id
       limit 1) as top
    from members m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', b.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth,
    'new_total', b.new_total, 'top', b.top
  ) order by b.id, ps.created_at), '[]'::jsonb)
  from built b
  join public.push_subscriptions ps on ps.user_id = b.id
  where b.new_total > 0;
$$;
