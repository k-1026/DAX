-- 브라우저 알림(구독 회원 새 매물 알림): 회원이 허락한 브라우저 주소를 저장하고,
-- 매물 갱신 때 구독 회원 중 조건에 맞는 새 매물이 있는 사람의 브라우저로 알림을 보낸다.
-- 알림 켜기·시험 알림은 로그인 회원 누구나, 새 매물 알림은 구독 회원에게만.
-- 이 DB는 서버 키(service_role)도 표를 직접 쓰지 않고 아래 함수로만 쓴다(팀 방식).
-- 되돌리기: supabase/rollback/20261201120000_browser_alerts_rollback.sql

-- 1. 브라우저 알림 주소 표 -----------------------------------------------------------
-- endpoint: 브라우저 회사(구글·모질라 등)가 준 알림 받는 주소. 브라우저마다 하나.
create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  endpoint     text not null unique check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh       text not null check (length(p256dh) between 1 and 200),
  auth         text not null check (length(auth) between 1 and 100),
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- 2. 회원용: 알림 켜기·끄기, 내 브라우저 목록 ------------------------------------------
-- 같은 브라우저에서 다른 계정으로 다시 켜면 그 계정으로 옮긴다(브라우저 하나 = 주인 하나).
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  if p_endpoint is null or p_endpoint not like 'https://%' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 1 and 200
     or coalesce(length(p_auth), 0) not between 1 and 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  -- 한 회원당 브라우저 10개까지
  if (select count(*) from public.push_subscriptions
      where user_id = viewer and endpoint <> p_endpoint) >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (viewer, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        created_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

-- p_endpoint 를 비우면 내 브라우저 알림을 모두 끈다.
create function public.push_unsubscribe(p_endpoint text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
  removed integer;
begin
  if viewer is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  delete from public.push_subscriptions
  where user_id = viewer and (p_endpoint is null or endpoint = p_endpoint);
  get diagnostics removed = row_count;
  return jsonb_build_object('ok', true, 'removed', removed);
end;
$$;

-- 시험 알림을 보낼 때 쓰는 내 브라우저 목록(본인 것만).
create function public.my_push_targets()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth
  ) order by s.created_at), '[]'::jsonb)
  from public.push_subscriptions s
  where s.user_id = (select auth.uid());
$$;

-- 3. 서버 전용: 매물 갱신 1회에서 알림 받을 구독 회원 브라우저 모으기 -------------------
-- 대상: 구독 중(메일과 같은 기준) + 이번 갱신에 조건에 맞는 새 매물이 있음 + 브라우저 알림 켬.
-- 메일 동의와는 따로 본다(브라우저 알림은 회원이 브라우저에서 직접 허락한 것).
create function public.push_collect_batch(p_run uuid)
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

-- 보낸 결과 기록: 성공이면 보낸 시각, 브라우저가 알림을 끈 경우(404·410)면 주소를 지운다.
create function public.push_mark_result(p_endpoint text, p_gone boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_gone then
    delete from public.push_subscriptions where endpoint = p_endpoint;
  else
    update public.push_subscriptions set last_sent_at = now() where endpoint = p_endpoint;
  end if;
end;
$$;

-- 4. 실행 권한 ----------------------------------------------------------------
revoke all on function public.push_subscribe(text, text, text) from public, anon, authenticated;
revoke all on function public.push_unsubscribe(text) from public, anon, authenticated;
revoke all on function public.my_push_targets() from public, anon, authenticated;
revoke all on function public.push_collect_batch(uuid) from public, anon, authenticated;
revoke all on function public.push_mark_result(text, boolean) from public, anon, authenticated;

grant execute on function public.push_subscribe(text, text, text) to authenticated;
grant execute on function public.push_unsubscribe(text) to authenticated;
grant execute on function public.my_push_targets() to authenticated;
grant execute on function public.push_collect_batch(uuid) to service_role;
grant execute on function public.push_mark_result(text, boolean) to service_role;
