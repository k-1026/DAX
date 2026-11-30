-- 알림함(주 1회): 로그인한 모든 회원에게 지난 7일 동안의 매물 소식을 사이트 안 알림으로 쌓는다.
-- 내용은 구독 묶음 메일과 같다: 내 조건에 맞는 새 매물, 담은 매물의 변경, 담은 매물 거래 완료.
-- 매주 월요일 주간 실행(/api/cron/weekly)의 첫 단계(alerts_weekly)에서 만든다.
-- 이 DB는 서버 키(service_role)도 표를 직접 쓰지 않고 아래 함수로만 쓴다(팀 방식).
-- 되돌리기: supabase/rollback/20261130160000_alerts_rollback.sql

-- 1. 알림 표 ------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null default 'weekly_digest' check (kind in ('weekly_digest')),
  week_start  date not null,
  payload     jsonb not null default '{}',
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, kind, week_start)
);

create index notifications_user_id_idx on public.notifications (user_id, week_start desc);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create policy "본인 알림만 조회"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

-- 2. 주간 알림 만들기 (서버 전용) --------------------------------------------------
-- 같은 주에 다시 실행해도 회원마다 한 건만 만든다(재시도 안전).
-- 조건을 저장하지 않은 회원에게는 새 매물을 넣지 않는다(mail_listing_matches 규칙과 같음).
create function public.notifications_build_weekly(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  week date := (date_trunc('week', p_now at time zone 'Asia/Seoul'))::date;
  made integer;
begin
  with changes as (
    select l.id as listing_id, l.status, l.listing_data, l.public_at,
           bool_or(v.change_type in ('new', 'relisted')) as is_new,
           bool_or(v.change_type = 'changed') as is_changed,
           bool_or(v.change_type in ('changed', 'gone')) as maybe_gone,
           (array_agg(v.changed_fields order by v.created_at desc, v.id desc)
              filter (where v.change_type = 'changed'))[1] as fields
    from public.listing_versions v
    join public.listings l on l.id = v.listing_id
    where v.created_at > p_now - interval '7 days'
      and v.created_at <= p_now
    group by l.id
  ), members as (
    select p.id, coalesce(pref.filters, '{}'::jsonb) as filters
    from public.profiles p
    left join public.user_preferences pref on pref.user_id = p.id
    where p.deleted_at is null
  ), saved as (
    select distinct sl.user_id, s.listing_id
    from public.saved_listings s
    join public.saved_lists sl on sl.id = s.list_id
  ), built as (
    select m.id as user_id,
      (
        select coalesce(jsonb_agg(picked.card), '[]'::jsonb)
        from (
          select jsonb_build_object('listing_id', c.listing_id, 'data', c.listing_data) as card
          from changes c
          where c.is_new and c.status = 'active' and c.public_at <= p_now
            and public.mail_listing_matches(m.filters, c.listing_data)
          order by public.pipeline_num(c.listing_data ->> 'rent') nulls last, c.listing_id
          limit 5
        ) picked
      ) as new_items,
      (
        select count(*)::integer
        from changes c
        where c.is_new and c.status = 'active' and c.public_at <= p_now
          and public.mail_listing_matches(m.filters, c.listing_data)
      ) as new_total,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'listing_id', c.listing_id, 'data', c.listing_data, 'fields', c.fields
        ) order by c.listing_id), '[]'::jsonb)
        from changes c
        join saved s on s.listing_id = c.listing_id and s.user_id = m.id
        where c.is_changed and c.status = 'active'
      ) as changed_items,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'listing_id', c.listing_id, 'data', c.listing_data
        ) order by c.listing_id), '[]'::jsonb)
        from changes c
        join saved s on s.listing_id = c.listing_id and s.user_id = m.id
        where c.maybe_gone and c.status in ('gone', 'sold_out')
      ) as sold_items
    from members m
  )
  insert into public.notifications (user_id, kind, week_start, payload)
  select user_id, 'weekly_digest', week, jsonb_build_object(
    'new', new_items, 'new_total', new_total, 'changed', changed_items, 'sold', sold_items
  )
  from built
  where new_total > 0 or jsonb_array_length(changed_items) > 0 or jsonb_array_length(sold_items) > 0
  on conflict (user_id, kind, week_start) do nothing;

  get diagnostics made = row_count;
  return jsonb_build_object('week_start', week, 'created', made);
end;
$$;

-- 3. 회원용: 내 알림 목록, 안 읽은 개수, 읽음 표시 -----------------------------------
create function public.my_notifications(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  return jsonb_build_object(
    'ok', true,
    'unread', (select count(*)::integer from public.notifications
               where user_id = viewer and read_at is null),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', n.id, 'kind', n.kind, 'week_start', n.week_start, 'payload', n.payload,
        'read_at', n.read_at, 'created_at', n.created_at
      ) order by n.week_start desc, n.created_at desc), '[]'::jsonb)
      from (
        select * from public.notifications
        where user_id = viewer
        order by week_start desc, created_at desc
        limit least(greatest(coalesce(p_limit, 20), 1), 50)
      ) n
    )
  );
end;
$$;

create function public.my_unread_notifications()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.notifications
  where user_id = (select auth.uid()) and read_at is null;
$$;

-- p_id 를 비우면 내 알림을 모두 읽음으로 표시한다.
create function public.notification_mark_read(p_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  changed integer;
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  update public.notifications
  set read_at = now()
  where user_id = viewer and read_at is null and (p_id is null or id = p_id);
  get diagnostics changed = row_count;
  return jsonb_build_object('ok', true, 'updated', changed);
end;
$$;

-- 4. 주간 실행 단계에 알림 만들기 추가 (맨 앞: 다른 단계가 실패해도 알림은 먼저 만든다) ----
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
    'alerts_weekly',
    'feedback_classify', 'feedback_second_check', 'feedback_report', 'quality_eval',
    'improvement_group', 'improvement_candidates'
  ]) with ordinality as steps (step_key, step_order);

  return new_run;
end;
$$;

-- 5. 실행 권한 ----------------------------------------------------------------
revoke all on function public.notifications_build_weekly(timestamptz) from public, anon, authenticated;
revoke all on function public.my_notifications(integer) from public, anon, authenticated;
revoke all on function public.my_unread_notifications() from public, anon, authenticated;
revoke all on function public.notification_mark_read(uuid) from public, anon, authenticated;

grant execute on function public.notifications_build_weekly(timestamptz) to service_role;
grant execute on function public.my_notifications(integer) to authenticated;
grant execute on function public.my_unread_notifications() to authenticated;
grant execute on function public.notification_mark_read(uuid) to authenticated;
