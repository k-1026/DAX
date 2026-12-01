-- 실서비스(uvepib) 적용 묶음 B: 저장소 new(ed9c46f)의 migration 파일 13~26번을 글자 그대로 순서대로 이어 붙임
-- 한 번에 Run 하면 하나의 묶음으로 처리돼요. 중간에 오류가 나면 이 묶음 전체가 취소돼요.
-- 들어 있는 파일(번호 · 파일 · 지문 앞 12자리):
--   13 · 20261123000100_listing_detail.sql · 3f4c37a65e26
--   14 · 20261123000200_map_points.sql · d341f73b31aa
--   15 · 20261123000300_saved_compare.sql · b4a26887a2cd
--   16 · 20261123000400_preferences.sql · f356759c79e2
--   17 · 20261123000500_avatars.sql · 8970c87eda25
--   18 · 20261123000600_my_feedback.sql · c1ec266d8253
--   19 · 20261123000700_search_floors.sql · c357b3e774b4
--   20 · 20261123000800_ai_usage.sql · 9642f64028c2
--   21 · 20261123000900_search_summary.sql · 88f1ab9df21f
--   22 · 20261124000100_first_mail.sql · 48cae6284c04
--   23 · 20261124000200_ai_assistant_feature.sql · 6aabf93e000f
--   24 · 20261124000300_admin_ai_usage.sql · 0b7153ee3033
--   25 · 20261126000100_ai_limits_update.sql · d9127a30cc66
--   26 · 20261126000200_saved_memo.sql · a521abb70232


-- ===================== 13번: 20261123000100_listing_detail.sql =====================
-- 6-B: 매물 상세, 싫어요 이유 1개, 문제 신고(비로그인 포함)
-- 근거: 앱 개발/대화로그.md 턴 128~134, 00_근거_기능_매핑.md U03·U04·U12·U13·U14, 01 문서 A-2-6
-- 되돌리기: supabase/rollback/20261123000100_listing_detail_rollback.sql

-- 1. 기준값 -------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('guest.report_daily_limit', '3',  '비로그인 문제 신고 횟수 (IP당 하루)'),
  ('listing.stale_days',       '30', '중개사 확인 후 이 일수가 지나면 "오래된 정보" 표시');

-- 2. 싫어요 이유는 1개만 (다른 이유는 리뷰 글로 받는다) -----------------------------
alter table public.listing_feedback
  add constraint listing_feedback_one_reason check (cardinality(bad_reasons) <= 1);

-- 3. 매물 상세 ------------------------------------------------------------------
-- 회원은 본인 로그인으로, 비로그인은 서버(서비스 키)가 확인 표시를 검사한 뒤 대신 호출한다.
-- 비로그인에게는 원문 링크를 주지 않는다.
create function public.listing_detail(p_listing uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  item public.listings%rowtype;
  data jsonb;
  mine jsonb;
begin
  select * into item from public.listings where id = p_listing;
  if item.id is null then
    return jsonb_build_object('found', false);
  end if;
  -- 선공개 매물은 구독 회원·관리자만
  if item.public_at > now() and tier not in ('subscriber', 'admin') then
    return jsonb_build_object('found', false);
  end if;
  -- 비로그인은 게시 중인 매물만
  if tier = 'guest' and item.status <> 'active' then
    return jsonb_build_object('found', false);
  end if;

  data := item.listing_data;

  if tier <> 'guest' then
    select jsonb_build_object('rating', f.rating, 'bad_reasons', f.bad_reasons, 'review', f.review,
                              'masked_count', f.masked_count, 'updated_at', f.updated_at)
    into mine
    from public.listing_feedback f
    where f.listing_id = item.id and f.user_id = (select auth.uid()) and f.category_id is null;
  end if;

  return jsonb_build_object(
    'found', true,
    'tier', tier,
    'id', item.id,
    'status', item.status,
    'source', item.source,
    'checked_at', item.last_checked_at,
    'first_seen_at', item.first_seen_at,
    'gone_at', item.gone_at,
    'stale_days', public.pipeline_setting('listing.stale_days'),
    'data', jsonb_build_object(
      'gu', data ->> 'gu', 'dong', data ->> 'dong', 'floor', data ->> 'floor',
      'total_floors', data ->> 'total_floors',
      'area_m2', public.pipeline_num(data ->> 'area_m2'),
      'supply_area_m2', public.pipeline_num(data ->> 'supply_area_m2'),
      'deposit', public.pipeline_num(data ->> 'deposit'),
      'rent', public.pipeline_num(data ->> 'rent'),
      'maintenance_fee', public.pipeline_num(data ->> 'maintenance_fee'),
      'property_type', data ->> 'property_type', 'subtype', data ->> 'subtype',
      'building_name', data ->> 'building_name',
      'current_use', data ->> 'current_use', 'recommended_use', data ->> 'recommended_use',
      'approval_date', data ->> 'approval_date', 'posted_at', data ->> 'posted_at',
      'confirmed_at', data ->> 'confirmed_at', 'features', data ->> 'features',
      'station_distance_m', public.pipeline_num(data ->> 'station_distance_m'),
      'bus_stop_distance_m', public.pipeline_num(data ->> 'bus_stop_distance_m'),
      -- 원문 링크는 로그인 회원에게만
      'url', case when tier = 'guest' then null else data ->> 'url' end
    ),
    'flags', (
      select coalesce(jsonb_agg(jsonb_build_object('signal', f.signal, 'reason', f.reason) order by f.flagged_at), '[]'::jsonb)
      from public.listing_flags f
      where f.listing_id = item.id and f.cleared_at is null
    ),
    'my_feedback', mine
  );
end;
$$;

revoke all on function public.listing_detail(uuid) from public, anon, authenticated;
grant execute on function public.listing_detail(uuid) to authenticated, service_role;

-- 4. 문제 신고 ------------------------------------------------------------------
-- 이용자가 직접 신고한 매물 정보 오류도 "확인 필요"로 표시한다.
alter table public.listing_flags drop constraint listing_flags_signal_check;
alter table public.listing_flags add constraint listing_flags_signal_check
  check (signal in ('duplicate', 'long_posting', 'relisted', 'price_outlier', 'use_mismatch', 'reported'));

create table public.problem_reports (
  id                 uuid primary key default gen_random_uuid(),
  -- 비로그인 신고는 회원 번호 없이 IP 해시만 남긴다. 탈퇴하면 회원 번호를 지운다.
  user_id            uuid references public.profiles (id) on delete set null,
  ip_hash            text check (char_length(ip_hash) between 16 and 128),
  is_guest           boolean not null,
  kind               text not null check (kind in ('payment', 'privacy', 'outage', 'listing_error', 'other')),
  listing_id         uuid references public.listings (id) on delete set null,
  body               text check (char_length(body) <= 600),
  masked_count       integer not null default 0,
  urgent             boolean not null default false,
  urgent_notified_at timestamptz,
  status             text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at         timestamptz not null default now()
);

create index problem_reports_ip_idx on public.problem_reports (ip_hash, created_at);
create index problem_reports_urgent_idx on public.problem_reports (created_at) where urgent and urgent_notified_at is null;

alter table public.problem_reports enable row level security;
revoke all on public.problem_reports from anon, authenticated;
grant select (id, is_guest, kind, listing_id, body, masked_count, urgent, urgent_notified_at, status, created_at)
  on public.problem_reports to authenticated;

create policy "관리자만 신고 조회"
  on public.problem_reports for select to authenticated
  using ((select public.is_admin()));

-- 신고 받기: 글은 저장할 때 개인정보를 가리고, 비로그인은 IP당 하루 횟수와 글자 수를 제한한다.
create function public.submit_problem_report(
  p_kind text,
  p_body text,
  p_listing uuid default null,
  p_ip_hash text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  is_guest boolean := (select auth.uid()) is null;
  v_body text := nullif(btrim(p_body), '');
  max_len integer;
  masked jsonb;
  new_id uuid;
  is_urgent boolean := p_kind in ('payment', 'privacy', 'outage');
begin
  if p_kind not in ('payment', 'privacy', 'outage', 'listing_error', 'other') then
    return jsonb_build_object('ok', false, 'error', 'kind');
  end if;
  max_len := case when is_guest then 300 else 500 end;
  if v_body is null then
    return jsonb_build_object('ok', false, 'error', 'empty');
  end if;
  if char_length(v_body) > max_len then
    return jsonb_build_object('ok', false, 'error', 'too_long', 'max', max_len);
  end if;
  if p_listing is not null and not exists (select 1 from public.listings where id = p_listing) then
    return jsonb_build_object('ok', false, 'error', 'listing');
  end if;

  if is_guest then
    if p_ip_hash is null or char_length(p_ip_hash) < 16 then
      return jsonb_build_object('ok', false, 'error', 'ip_required');
    end if;
    if (select count(*) from public.problem_reports
        where ip_hash = p_ip_hash and created_at > now() - interval '1 day')
       >= public.pipeline_setting('guest.report_daily_limit') then
      return jsonb_build_object('ok', false, 'error', 'rate_limited');
    end if;
  end if;

  masked := public.mask_personal_text(v_body);

  insert into public.problem_reports (user_id, ip_hash, is_guest, kind, listing_id, body, masked_count, urgent)
  values (v_user, case when is_guest then p_ip_hash end, is_guest, p_kind, p_listing,
          masked ->> 'text', (masked ->> 'count')::integer, is_urgent)
  returning id into new_id;

  if p_kind = 'listing_error' and p_listing is not null then
    insert into public.listing_flags (listing_id, signal, reason)
    values (p_listing, 'reported', '이용자가 매물 정보가 실제와 다르다고 신고해 확인이 필요합니다.')
    on conflict (listing_id, signal) where cleared_at is null do nothing;
  end if;

  return jsonb_build_object('ok', true, 'id', new_id, 'urgent', is_urgent);
end;
$$;

revoke all on function public.submit_problem_report(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.submit_problem_report(text, text, uuid, text) to authenticated, service_role;

-- 5. 긴급 알림에 문제 신고도 포함한다 (5분 모니터링이 사용) ----------------------------
create or replace function public.improvement_urgent_unnotified()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind) order by created_at), '[]'::jsonb)
  from (
    select id, urgent_kind as kind, created_at
    from public.listing_feedback
    where urgent_kind is not null and urgent_notified_at is null
    union all
    select id, kind, created_at
    from public.problem_reports
    where urgent and urgent_notified_at is null
  ) pending;
$$;

create or replace function public.improvement_mark_urgent_notified(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.listing_feedback set urgent_notified_at = now()
  where id = any (p_ids) and urgent_notified_at is null;
  update public.problem_reports set urgent_notified_at = now()
  where id = any (p_ids) and urgent_notified_at is null;
$$;

-- ===================== 14번: 20261123000200_map_points.sql =====================
-- 6-C: 지도에 찍을 매물 좌표 (회원: 한 쪽 전체, 비로그인: 목록에 보인 3곳)
-- 근거: 앱 개발/대화로그.md 턴 139~147, 00_근거_기능_매핑.md U07
-- 되돌리기: supabase/rollback/20261123000200_map_points_rollback.sql

-- 검색 결과 한 쪽(최대 50곳)의 좌표만 돌려준다. 비로그인에게는 주지 않는다.
-- 좌표가 없는 매물은 빠진다(화면에서 "목록에서 볼 수 있어요" 안내).
create function public.listing_map_points(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
begin
  if tier = 'guest' or p_ids is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', l.id,
             'lat', public.pipeline_num(l.listing_data ->> 'lat'),
             'lng', public.pipeline_num(l.listing_data ->> 'lng')))
    from public.listings l
    where l.id = any (p_ids[1:50])
      and l.status = 'active'
      and (tier in ('subscriber', 'admin') or l.public_at <= now())
      and public.pipeline_num(l.listing_data ->> 'lat') between 33 and 39
      and public.pipeline_num(l.listing_data ->> 'lng') between 124 and 132
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.listing_map_points(uuid[]) from public, anon, authenticated;
grant execute on function public.listing_map_points(uuid[]) to authenticated, service_role;

-- 비로그인: 목록에 보여 준 곳(guest.listing_limit, 3곳)까지만 좌표를 준다.
-- 비로그인은 직접 실행할 수 없고, 서버(서비스 키)가 검색 결과의 매물 id로만 대신 호출한다.
create function public.guest_map_points(p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id,
           'lat', public.pipeline_num(l.listing_data ->> 'lat'),
           'lng', public.pipeline_num(l.listing_data ->> 'lng'))), '[]'::jsonb)
  from public.listings l
  where l.id = any (p_ids[1:public.pipeline_setting('guest.listing_limit')::integer])
    and l.status = 'active'
    and l.public_at <= now()
    and public.pipeline_num(l.listing_data ->> 'lat') between 33 and 39
    and public.pipeline_num(l.listing_data ->> 'lng') between 124 and 132;
$$;

revoke all on function public.guest_map_points(uuid[]) from public, anon, authenticated;
grant execute on function public.guest_map_points(uuid[]) to service_role;

-- ===================== 15번: 20261123000300_saved_compare.sql =====================
-- 6-D: 계정별 담기·목록·비교. 모든 쓰기는 본인 인증과 한도를 검사하는 RPC만 허용한다.
-- 기존 saved_lists / saved_listings와 my_access()를 사용한다.
-- 되돌리기: supabase/rollback/20261123000300_saved_compare_rollback.sql

-- 내부 표시 함수. 선공개 권한이 사라지면 매물 내용은 반환하지 않는다.
create function public.saved_item(p_listing uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case
    when l.public_at > now() and public.current_tier() not in ('subscriber','admin')
      then jsonb_build_object('listing_id',l.id,'available',false)
    else jsonb_build_object(
      'listing_id',l.id,'available',true,'status',l.status,'source',l.source,
      'checked_at',l.last_checked_at,
      'data',jsonb_build_object(
        'gu',l.listing_data->>'gu','dong',l.listing_data->>'dong',
        'building_name',l.listing_data->>'building_name',
        'address',coalesce(nullif(l.listing_data->>'address',''),nullif(l.listing_data->>'road_address','')),
        'floor',l.listing_data->>'floor','area_m2',public.pipeline_num(l.listing_data->>'area_m2'),
        'deposit',public.pipeline_num(l.listing_data->>'deposit'),
        'rent',public.pipeline_num(l.listing_data->>'rent'),
        'maintenance_fee',public.pipeline_num(l.listing_data->>'maintenance_fee'),
        'confirmed_at',l.listing_data->>'confirmed_at'
      ),
      'needs_check',exists(select 1 from public.listing_flags f where f.listing_id=l.id and f.cleared_at is null)
    ) end
  from public.listings l where l.id=p_listing;
$$;
revoke all on function public.saved_item(uuid) from public, anon, authenticated;

create function public.saved_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := (select auth.uid());
  access jsonb := public.my_access();
begin
  if viewer is null or not exists(select 1 from public.profiles where id=viewer and deleted_at is null) then
    return jsonb_build_object('ok',false,'error','login_required');
  end if;
  return jsonb_build_object(
    'ok',true,'tier',access->'tier','saved_limit',access->'saved_limit','compare_limit',access->'compare_limit',
    'lists',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by created_at,id),'[]'::jsonb)
             from public.saved_lists where user_id=viewer),
    'items',(select coalesce(jsonb_agg(public.saved_item(s.listing_id) ||
             jsonb_build_object('list_id',s.list_id,'saved_at',s.saved_at) order by s.saved_at desc,s.listing_id),'[]'::jsonb)
             from public.saved_listings s join public.saved_lists l on l.id=s.list_id where l.user_id=viewer),
    'total',(select count(distinct s.listing_id) from public.saved_listings s
             join public.saved_lists l on l.id=s.list_id where l.user_id=viewer)
  );
end;
$$;

create function public.saved_list_create(p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := (select auth.uid());
  tier text := public.current_tier();
  new_id uuid;
begin
  if viewer is null then return jsonb_build_object('ok',false,'error','login_required'); end if;
  -- 같은 회원 행을 잠가 여러 창에서 동시에 저장해도 한도를 넘지 않게 한다.
  perform 1 from public.profiles where id=viewer and deleted_at is null for update;
  if not found then return jsonb_build_object('ok',false,'error','login_required'); end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 50 then
    return jsonb_build_object('ok',false,'error','name');
  end if;
  if tier='member' and exists(select 1 from public.saved_lists where user_id=viewer) then
    return jsonb_build_object('ok',false,'error','list_limit');
  end if;
  insert into public.saved_lists(user_id,name) values(viewer,btrim(p_name)) returning id into new_id;
  return jsonb_build_object('ok',true,'id',new_id);
end;
$$;

create function public.saved_set(p_listing uuid,p_saved boolean,p_list uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := (select auth.uid());
  access jsonb := public.my_access();
  target uuid := p_list;
  cap integer := (access->>'saved_limit')::integer;
  already_saved boolean;
begin
  if viewer is null then return jsonb_build_object('ok',false,'error','login_required'); end if;
  perform 1 from public.profiles where id=viewer and deleted_at is null for update;
  if not found then return jsonb_build_object('ok',false,'error','login_required'); end if;
  if p_saved is null then return jsonb_build_object('ok',false,'error','invalid'); end if;
  if target is not null and not exists(select 1 from public.saved_lists where id=target and user_id=viewer) then
    return jsonb_build_object('ok',false,'error','not_found');
  end if;
  if target is null then
    select id into target from public.saved_lists where user_id=viewer order by created_at,id limit 1;
  end if;

  -- 해제는 게시 종료·구독 만료·한도 초과 상태에서도 가능하다.
  if not p_saved then
    delete from public.saved_listings where list_id=target and listing_id=p_listing;
    return jsonb_build_object('ok',true);
  end if;
  if not exists(select 1 from public.listings where id=p_listing and status='active'
       and (public_at<=now() or access->>'tier' in ('subscriber','admin'))) then
    return jsonb_build_object('ok',false,'error','not_available');
  end if;
  if exists(select 1 from public.saved_listings where list_id=target and listing_id=p_listing) then
    return jsonb_build_object('ok',true);
  end if;
  -- 구독 만료 후 남은 두 번째 목록에는 추가 저장하지 않는다(해제는 가능).
  if access->>'tier'='member' and target is distinct from
       (select id from public.saved_lists where user_id=viewer order by created_at,id limit 1) then
    return jsonb_build_object('ok',false,'error','list_limit');
  end if;
  select exists(select 1 from public.saved_listings s join public.saved_lists l on l.id=s.list_id
     where l.user_id=viewer and s.listing_id=p_listing) into already_saved;
  if not already_saved and cap is not null and
     (select count(distinct s.listing_id) from public.saved_listings s join public.saved_lists l on l.id=s.list_id
       where l.user_id=viewer)>=cap then
    return jsonb_build_object('ok',false,'error','saved_limit');
  end if;
  if target is null then
    insert into public.saved_lists(user_id) values(viewer) returning id into target;
  end if;
  insert into public.saved_listings(list_id,listing_id) values(target,p_listing) on conflict do nothing;
  return jsonb_build_object('ok',true,'list_id',target);
end;
$$;

create function public.saved_compare(p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := (select auth.uid());
  access jsonb := public.my_access();
  ids uuid[] := array(select distinct x from unnest(p_ids) x where x is not null);
  cap integer := (access->>'compare_limit')::integer;
begin
  if viewer is null or not exists(select 1 from public.profiles where id=viewer and deleted_at is null) then
    return jsonb_build_object('ok',false,'error','login_required');
  end if;
  if cardinality(ids)<2 then return jsonb_build_object('ok',false,'error','choose_two'); end if;
  if cap is null or cardinality(ids)>cap then return jsonb_build_object('ok',false,'error','compare_limit'); end if;
  if exists(select 1 from unnest(ids) as selected(listing_id) where not exists(
    select 1 from public.saved_listings s join public.saved_lists l on l.id=s.list_id
      where s.listing_id=selected.listing_id and l.user_id=viewer)) then
    return jsonb_build_object('ok',false,'error','not_saved');
  end if;
  if exists(select 1 from public.listings where id=any(ids) and public_at>now()
      and access->>'tier' not in ('subscriber','admin')) then
    return jsonb_build_object('ok',false,'error','not_available');
  end if;
  return jsonb_build_object('ok',true,'items',
    (select jsonb_agg(public.saved_item(id) order by n) from unnest(p_ids) with ordinality as selected(id,n)
       where n=array_position(p_ids,id)));
end;
$$;

revoke all on function public.saved_state() from public,anon,authenticated;
revoke all on function public.saved_list_create(text) from public,anon,authenticated;
revoke all on function public.saved_set(uuid,boolean,uuid) from public,anon,authenticated;
revoke all on function public.saved_compare(uuid[]) from public,anon,authenticated;
grant execute on function public.saved_state() to authenticated;
grant execute on function public.saved_list_create(text) to authenticated;
grant execute on function public.saved_set(uuid,boolean,uuid) to authenticated;
grant execute on function public.saved_compare(uuid[]) to authenticated;

-- ===================== 16번: 20261123000400_preferences.sql =====================
-- 6-E-1: 선호 조건 1세트 저장 (마이페이지)
-- 근거: 00_근거_기능_매핑.md U15, 앱 개발/대화로그.md 6-E 확정
-- 되돌리기: supabase/rollback/20261123000400_preferences_rollback.sql

-- 내 선호 조건 읽기 (없으면 빈 조건)
create function public.my_preferences()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select filters from public.user_preferences where user_id = auth.uid()), '{}'::jsonb);
$$;

-- 내 선호 조건 저장 (1세트). 허용한 항목만 걸러서 저장한다.
create function public.set_my_preferences(p_filters jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  clean jsonb := '{}'::jsonb;
  key text;
  val numeric;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  if p_filters is null or jsonb_typeof(p_filters) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  -- 지역: 문자열 목록, 각 20자 이내, 최대 50개
  foreach key in array array['gu', 'dong'] loop
    if jsonb_typeof(p_filters -> key) = 'array' then
      clean := clean || jsonb_build_object(key, coalesce((
        select jsonb_agg(v) from (
          select distinct t.v from jsonb_array_elements_text(p_filters -> key) as t(v)
          where char_length(t.v) between 1 and 20 limit 50) s(v)
      ), '[]'::jsonb));
    end if;
  end loop;

  -- 금액·면적: 0 이상 1,000,000 미만의 숫자만
  foreach key in array array['rent_max', 'deposit_max', 'area_min', 'area_max'] loop
    if jsonb_typeof(p_filters -> key) = 'number' then
      val := (p_filters ->> key)::numeric;
      if val >= 0 and val < 1000000 then
        clean := clean || jsonb_build_object(key, val);
      end if;
    end if;
  end loop;

  insert into public.user_preferences (user_id, filters, updated_at)
  values (uid, clean, now())
  on conflict (user_id) do update set filters = excluded.filters, updated_at = now();

  return jsonb_build_object('ok', true, 'filters', clean);
end;
$$;

revoke all on function public.my_preferences() from public, anon, authenticated;
revoke all on function public.set_my_preferences(jsonb) from public, anon, authenticated;
grant execute on function public.my_preferences() to authenticated;
grant execute on function public.set_my_preferences(jsonb) to authenticated;

-- ===================== 17번: 20261123000500_avatars.sql =====================
-- 6-E-2: 프로필 사진 올리기 (Supabase Storage 'avatars') + 가입 직후 사진 설정 화면 표시
-- 되돌리기: supabase/rollback/20261123000500_avatars_rollback.sql

-- 사진 보관 칸: 누구나 볼 수 있고(공개 주소), 2MB 이하 JPG·PNG·WebP만 받는다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 올리기·바꾸기·지우기는 본인 폴더({내 id}/…)에서만 할 수 있다.
create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- 목록 조회는 본인 폴더만(공개 주소로 파일을 보는 데는 정책이 필요 없다).
create policy avatars_select_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 이메일로 가입한 회원에게 가입 직후 "사진 설정" 화면을 한 번만 보여 주기 위한 표시.
-- 건너뛰면 이 시각이 찍히고, 다시 보여 주지 않는다.
alter table public.profiles add column avatar_prompted_at timestamptz;
grant update (avatar_prompted_at) on public.profiles to authenticated;

-- ===================== 18번: 20261123000600_my_feedback.sql =====================
-- 6-E-3: 마이페이지 "내 평가" 목록 (본인 평가만, 최신순)
-- 되돌리기: supabase/rollback/20261123000600_my_feedback_rollback.sql
-- 삭제는 기존 규칙("본인 평가 삭제")으로 직접 한다. 이 함수는 매물 이름을 붙여 읽기만 한다.

create function public.my_feedback_list(p_limit integer default 5, p_offset integer default 0)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.listing_feedback f where f.user_id = auth.uid()),
    'items', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select f.id, f.listing_id, f.rating, f.bad_reasons, f.review, f.created_at,
               l.listing_data ->> 'gu' as gu,
               l.listing_data ->> 'dong' as dong,
               l.listing_data ->> 'floor' as floor
        from public.listing_feedback f
        join public.listings l on l.id = f.listing_id
        where f.user_id = auth.uid()
        order by f.created_at desc
        limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
      ) x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.my_feedback_list(integer, integer) from public, anon, authenticated;
grant execute on function public.my_feedback_list(integer, integer) to authenticated;

-- ===================== 19번: 20261123000700_search_floors.sql =====================
-- 6단계 조건 패널: 층 조건(1층 / 지상 2층 이상 / 지하)을 검색에 추가
-- 근거: 앱 개발/10_발표데모_분석.md, 대화로그 턴 171~172. 검색 함수(20261119001100_search.sql)를 같은 모양으로 다시 만들고 층 조건만 더한다.
-- 되돌리기: supabase/rollback/20261123000700_search_floors_rollback.sql (층 조건이 없던 이전 함수로 되돌림)

create or replace function public.search_listings(
  p_filters jsonb default '{}',
  p_sort text default 'recommended',
  p_offset integer default 0,
  p_ip_hash text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  is_guest boolean := tier = 'guest';
  page_size integer;
  hourly_limit integer := public.pipeline_setting('guest.search_hourly_limit')::integer;
  badge_days integer := public.pipeline_setting('search.badge_days')::integer;
  active_version bigint := (select id from public.scoring_versions where status = 'active' limit 1);
  category bigint := public.pipeline_num(p_filters ->> 'category_id')::bigint;
  sort_key text := coalesce(nullif(p_sort, ''), 'recommended');
  -- 목록이 아닌 값은 조건 없음으로 본다.
  gus text[] := case when jsonb_typeof(p_filters -> 'gu') = 'array'
                     then array(select jsonb_array_elements_text(p_filters -> 'gu')) else '{}' end;
  dongs text[] := case when jsonb_typeof(p_filters -> 'dong') = 'array'
                       then array(select jsonb_array_elements_text(p_filters -> 'dong')) else '{}' end;
  rent_max numeric := public.pipeline_num(p_filters ->> 'rent_max');
  deposit_max numeric := public.pipeline_num(p_filters ->> 'deposit_max');
  area_min numeric := public.pipeline_num(p_filters ->> 'area_min');
  area_max numeric := public.pipeline_num(p_filters ->> 'area_max');
  -- 층: ground1(1층) · upper(지상 2층 이상) · basement(지하). 목록이 아니면 조건 없음.
  floors text[] := case when jsonb_typeof(p_filters -> 'floors') = 'array'
                        then array(select jsonb_array_elements_text(p_filters -> 'floors')) else '{}' end;
  start_at integer := greatest(coalesce(p_offset, 0), 0);
  total integer;
  items jsonb;
begin
  if sort_key not in ('recommended', 'rent', 'deposit', 'area', 'recent') then
    sort_key := 'recommended';
  end if;

  if is_guest then
    -- 비로그인: 정렬·다음 쪽 없이 추천순 상위 몇 개만. IP당 조회 횟수를 제한한다.
    page_size := public.pipeline_setting('guest.listing_limit')::integer;
    sort_key := 'recommended';
    start_at := 0;

    if p_ip_hash is null or char_length(p_ip_hash) < 16 then
      return jsonb_build_object('tier', tier, 'error', 'ip_required');
    end if;

    delete from public.guest_search_hits where hit_at < now() - interval '1 day';
    if (select count(*) from public.guest_search_hits
        where ip_hash = p_ip_hash and hit_at > now() - interval '1 hour') >= hourly_limit then
      return jsonb_build_object('tier', tier, 'rate_limited', true, 'items', '[]'::jsonb, 'total', null);
    end if;
    insert into public.guest_search_hits (ip_hash) values (p_ip_hash);
  else
    page_size := public.pipeline_setting('search.page_size')::integer;
  end if;

  with matches as (
    select l.id as listing_id, l.listing_data as data, l.first_seen_at, l.last_checked_at, l.source,
           (select s.total_score from public.listing_scores s
            where s.listing_id = l.id and s.category_id = category and s.version_id = active_version) as score
    from public.listings l
    where l.status = 'active'
      -- 24시간 선공개: 구독 회원·관리자만 공개 시각 전 매물을 본다.
      and (tier in ('subscriber', 'admin') or l.public_at <= now())
      and (cardinality(gus) = 0 or l.listing_data ->> 'gu' = any (gus))
      and (cardinality(dongs) = 0 or l.listing_data ->> 'dong' = any (dongs))
      and (rent_max is null or coalesce(public.pipeline_num(l.listing_data ->> 'rent'), 0)
                               + coalesce(public.pipeline_num(l.listing_data ->> 'maintenance_fee'), 0) <= rent_max)
      and (deposit_max is null or public.pipeline_num(l.listing_data ->> 'deposit') <= deposit_max)
      and (area_min is null or public.pipeline_num(l.listing_data ->> 'area_m2') >= area_min)
      and (area_max is null or public.pipeline_num(l.listing_data ->> 'area_m2') <= area_max)
      and (cardinality(floors) = 0
           or ('ground1' = any (floors) and l.listing_data ->> 'floor' = '1층')
           or ('upper' = any (floors) and l.listing_data ->> 'floor' ~ '^[0-9]+층$'
               and substring(l.listing_data ->> 'floor' from '^[0-9]+')::integer >= 2)
           or ('basement' = any (floors) and l.listing_data ->> 'floor' like '지하%'))
  ), ranked as (
    select count(*) over () as match_count,
           row_number() over (
             order by
               case when sort_key = 'recommended' then m.score end desc nulls last,
               case when sort_key = 'rent' then public.pipeline_num(m.data ->> 'rent') end asc nulls last,
               case when sort_key = 'deposit' then public.pipeline_num(m.data ->> 'deposit') end asc nulls last,
               case when sort_key = 'area' then public.pipeline_num(m.data ->> 'area_m2') end desc nulls last,
               -- 점수가 없거나 같으면 최근 확인순
               m.data ->> 'confirmed_at' desc nulls last,
               m.last_checked_at desc,
               m.listing_id
           ) as position,
           m.*
    from matches m
  )
  select coalesce(max(r.match_count), 0),
         coalesce(jsonb_agg(jsonb_build_object(
             'id', r.listing_id,
             'gu', r.data ->> 'gu', 'dong', r.data ->> 'dong',
             'floor', r.data ->> 'floor', 'total_floors', r.data ->> 'total_floors',
             'area_m2', public.pipeline_num(r.data ->> 'area_m2'),
             'deposit', public.pipeline_num(r.data ->> 'deposit'),
             'rent', public.pipeline_num(r.data ->> 'rent'),
             'maintenance_fee', public.pipeline_num(r.data ->> 'maintenance_fee'),
             'property_type', r.data ->> 'property_type', 'subtype', r.data ->> 'subtype',
             'building_name', r.data ->> 'building_name',
             'current_use', r.data ->> 'current_use', 'recommended_use', r.data ->> 'recommended_use',
             'confirmed_at', r.data ->> 'confirmed_at',
             'checked_at', r.last_checked_at,
             'source', r.source,
             'score', r.score,
             'is_new', r.first_seen_at > now() - make_interval(days => badge_days),
             'price_changed', exists (
               select 1 from public.listing_versions v
               where v.listing_id = r.listing_id and v.change_type = 'changed'
                 and v.created_at > now() - make_interval(days => badge_days)
                 and v.changed_fields ?| array['rent', 'deposit', 'maintenance_fee']
             ),
             'needs_check', exists (
               select 1 from public.listing_flags f where f.listing_id = r.listing_id and f.cleared_at is null
             )
           ) order by r.position) filter (where r.position > start_at and r.position <= start_at + page_size),
           '[]'::jsonb)
  into total, items
  from ranked r;

  return jsonb_build_object(
    'tier', tier,
    'total', total,
    'offset', start_at,
    'page_size', page_size,
    'sort', sort_key,
    'has_scores', active_version is not null and category is not null,
    'items', items,
    'rate_limited', false
  );
end;
$$;

revoke all on function public.search_listings(jsonb, text, integer, text) from public, anon, authenticated;
grant execute on function public.search_listings(jsonb, text, integer, text) to authenticated, service_role;

-- ===================== 20번: 20261123000800_ai_usage.sql =====================
-- 6-F AI-1: AI 사용 기록과 횟수 확인·차감 (문장으로 찾기)
-- 근거: 01 문서 B절 비용 관리(비로그인 전체 3회 / 로그인 하루 10회 / 구독 하루 30회), 03 문서 ai_usage, 04 문서 등급 규칙
-- 되돌리기: supabase/rollback/20261123000800_ai_usage_rollback.sql
-- 이 단계의 AI는 규칙 기반 시험용이라 제공사·모델·토큰 칸은 비워 둔다(나중에 실제 AI 연결 시 채움).

create table public.ai_usage (
  id            bigint generated always as identity primary key,
  -- 탈퇴하면 회원 번호를 지우고 통계용으로만 남긴다.
  user_id       uuid references public.profiles (id) on delete set null,
  -- 비로그인: 접속지를 변환한 값(원래 값은 알 수 없음)
  guest_hash    text check (guest_hash is null or char_length(guest_hash) between 16 and 128),
  feature       text not null check (feature in ('ai1_search_text', 'ai2_explain', 'ai3_compare')),
  -- 한국 시간 날짜
  used_on       date not null default ((now() at time zone 'Asia/Seoul')::date),
  counted       boolean not null default true,
  provider      text,
  model         text,
  input_tokens  integer,
  output_tokens integer,
  cost_krw      numeric,
  created_at    timestamptz not null default now()
);

create index ai_usage_user_day_idx on public.ai_usage (user_id, used_on);
create index ai_usage_guest_idx on public.ai_usage (guest_hash, used_on);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- 남은 횟수 확인 (차감 없음). 비로그인은 서버(서비스 키)가 접속지 값을 넣어 대신 부른다.
create function public.ai_status(p_guest_hash text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Seoul')::date;
  lim integer;
  used integer;
  period text;
begin
  if tier = 'admin' then
    return jsonb_build_object('tier', tier, 'limit', null, 'used', 0, 'remaining', null, 'period', 'day');
  elsif tier = 'guest' then
    if p_guest_hash is null or char_length(p_guest_hash) < 16 then
      return jsonb_build_object('tier', tier, 'error', 'guest_required');
    end if;
    lim := public.pipeline_setting('guest.ai_total_limit')::integer;
    period := 'total';
    select count(*) into used from public.ai_usage where guest_hash = p_guest_hash and counted;
  else
    lim := case when tier = 'subscriber'
                then public.pipeline_setting('subscriber.ai_daily_limit')::integer
                else public.pipeline_setting('member.ai_daily_limit')::integer end;
    period := 'day';
    select count(*) into used from public.ai_usage where user_id = uid and used_on = today and counted;
  end if;
  return jsonb_build_object('tier', tier, 'limit', lim, 'used', used,
                            'remaining', greatest(lim - used, 0), 'period', period);
end;
$$;

-- 1회 차감. 한도를 넘으면 기록하지 않고 ok=false.
create function public.ai_use(p_feature text, p_guest_hash text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Seoul')::date;
  status jsonb;
  remaining integer;
begin
  if p_feature not in ('ai1_search_text', 'ai2_explain', 'ai3_compare') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_feature');
  end if;
  -- 같은 사람이 동시에 눌러도 한도를 넘지 않게 한 줄씩 처리한다.
  perform pg_advisory_xact_lock(hashtext(coalesce(uid::text, p_guest_hash, 'none')));

  status := public.ai_status(p_guest_hash);
  if status ? 'error' then
    return jsonb_build_object('ok', false, 'reason', status ->> 'error');
  end if;
  remaining := (status ->> 'remaining')::integer;

  if tier = 'guest' then
    -- 비로그인 전체 하루 상한(우회 대비)
    if (select count(*) from public.ai_usage where user_id is null and guest_hash is not null and used_on = today)
       >= public.pipeline_setting('guest.ai_daily_cap')::integer then
      return jsonb_build_object('ok', false, 'reason', 'daily_cap') || (status - 'tier');
    end if;
  end if;

  if remaining is not null and remaining <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'limit') || (status - 'tier');
  end if;

  insert into public.ai_usage (user_id, guest_hash, feature)
  values (case when tier = 'guest' then null else uid end,
          case when tier = 'guest' then p_guest_hash else null end,
          p_feature);

  return jsonb_build_object('ok', true) || public.ai_status(p_guest_hash) - 'tier';
end;
$$;

revoke all on function public.ai_status(text) from public, anon, authenticated;
revoke all on function public.ai_use(text, text) from public, anon, authenticated;
-- 회원은 본인 로그인으로, 비로그인은 서버(서비스 키)가 대신 부른다.
grant execute on function public.ai_status(text) to authenticated, service_role;
grant execute on function public.ai_use(text, text) to authenticated, service_role;

-- ===================== 21번: 20261123000900_search_summary.sql =====================
-- 추천 패널 위쪽 "분석 요약": 조건에 맞는 전체 매물의 집계 (읽기 전용)
-- 근거: 대화로그 턴 178 이후 "AI 분석 요약·질문 칩", 10_발표데모_분석.md
-- 되돌리기: supabase/rollback/20261123000900_search_summary_rollback.sql
-- 조건을 거는 방식은 search_listings와 같다. 비로그인에게는 개별 매물 정보(가장 싼 곳 등)를 주지 않고 숫자만 준다.
-- 비로그인은 서버(서비스 키)가 대신 부른다.

create or replace function public.search_summary(p_filters jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  is_guest boolean := tier = 'guest';
  badge_days integer := public.pipeline_setting('search.badge_days')::integer;
  gus text[] := case when jsonb_typeof(p_filters -> 'gu') = 'array'
                     then array(select jsonb_array_elements_text(p_filters -> 'gu')) else '{}' end;
  dongs text[] := case when jsonb_typeof(p_filters -> 'dong') = 'array'
                       then array(select jsonb_array_elements_text(p_filters -> 'dong')) else '{}' end;
  floors text[] := case when jsonb_typeof(p_filters -> 'floors') = 'array'
                        then array(select jsonb_array_elements_text(p_filters -> 'floors')) else '{}' end;
  rent_max numeric := public.pipeline_num(p_filters ->> 'rent_max');
  deposit_max numeric := public.pipeline_num(p_filters ->> 'deposit_max');
  area_min numeric := public.pipeline_num(p_filters ->> 'area_min');
  area_max numeric := public.pipeline_num(p_filters ->> 'area_max');
  result jsonb;
begin
  with m as (
    select l.id, l.first_seen_at,
           l.listing_data ->> 'gu' as gu, l.listing_data ->> 'dong' as dong, l.listing_data ->> 'floor' as floor,
           public.pipeline_num(l.listing_data ->> 'rent') as rent,
           coalesce(public.pipeline_num(l.listing_data ->> 'rent'), 0)
             + coalesce(public.pipeline_num(l.listing_data ->> 'maintenance_fee'), 0) as monthly,
           public.pipeline_num(l.listing_data ->> 'deposit') as deposit,
           public.pipeline_num(l.listing_data ->> 'area_m2') as area
    from public.listings l
    where l.status = 'active'
      and (tier in ('subscriber', 'admin') or l.public_at <= now())
      and (cardinality(gus) = 0 or l.listing_data ->> 'gu' = any (gus))
      and (cardinality(dongs) = 0 or l.listing_data ->> 'dong' = any (dongs))
      and (rent_max is null or coalesce(public.pipeline_num(l.listing_data ->> 'rent'), 0)
                               + coalesce(public.pipeline_num(l.listing_data ->> 'maintenance_fee'), 0) <= rent_max)
      and (deposit_max is null or public.pipeline_num(l.listing_data ->> 'deposit') <= deposit_max)
      and (area_min is null or public.pipeline_num(l.listing_data ->> 'area_m2') >= area_min)
      and (area_max is null or public.pipeline_num(l.listing_data ->> 'area_m2') <= area_max)
      and (cardinality(floors) = 0
           or ('ground1' = any (floors) and l.listing_data ->> 'floor' = '1층')
           or ('upper' = any (floors) and l.listing_data ->> 'floor' ~ '^[0-9]+층$'
               and substring(l.listing_data ->> 'floor' from '^[0-9]+')::integer >= 2)
           or ('basement' = any (floors) and l.listing_data ->> 'floor' like '지하%'))
  ), fresh as (
    select * from m where first_seen_at > now() - make_interval(days => badge_days)
  )
  select jsonb_build_object(
    'total', (select count(*) from m),
    'by_gu', coalesce((select jsonb_agg(jsonb_build_object('name', g.gu, 'count', g.n))
                       from (select gu, count(*) n from m where gu is not null group by gu order by n desc, gu limit 3) g), '[]'::jsonb),
    'by_dong', coalesce((select jsonb_agg(jsonb_build_object('name', d.gu || ' ' || d.dong, 'count', d.n))
                         from (select gu, dong, count(*) n from m where dong is not null group by gu, dong order by n desc, gu, dong limit 3) d), '[]'::jsonb),
    'monthly_p25', (select percentile_cont(0.25) within group (order by monthly) from m),
    'monthly_median', (select percentile_cont(0.5) within group (order by monthly) from m),
    'monthly_p75', (select percentile_cont(0.75) within group (order by monthly) from m),
    'new_count', (select count(*) from fresh),
    -- 개별 매물은 로그인 회원에게만 알려 준다(비로그인은 null).
    'cheapest', case when is_guest then null else
      (select to_jsonb(c) from (select id, gu, dong, floor, rent, monthly, deposit, area from m where rent is not null order by monthly asc, id limit 1) c) end,
    'widest', case when is_guest then null else
      (select to_jsonb(w) from (select id, gu, dong, floor, rent, monthly, deposit, area from m where area is not null order by area desc, id limit 1) w) end,
    'newest', case when is_guest then null else
      (select to_jsonb(n) from (select id, gu, dong, floor, rent, monthly, deposit, area from fresh order by first_seen_at desc, id limit 1) n) end
  ) into result;

  return result;
end;
$$;

revoke all on function public.search_summary(jsonb) from public, anon, authenticated;
grant execute on function public.search_summary(jsonb) to authenticated, service_role;

-- ===================== 22번: 20261124000100_first_mail.sql =====================
-- 7단계 첫 추천 메일(M01): 선호 조건을 저장하면 "첫 메일 대기" 표시 → 예약 실행이 1회만 발송
-- 근거: 00_근거_기능_매핑.md M01·M04, 04_회원_동의_권한_규칙.md 8절(광고성 메일 규칙), 대화로그 7단계 정리
-- 되돌리기: supabase/rollback/20261124000100_first_mail_rollback.sql
-- "상위 5곳"은 점수가 연결되기 전까지 최근 확인순이다(5단계에서 점수순으로 바꾼다).

alter table public.user_preferences add column first_mail_requested_at timestamptz;

-- 선호 조건 저장: 기존 동작에 "첫 메일 대기" 표시를 더한다(아직 첫 메일을 받지 않았고 조건이 있을 때만).
create or replace function public.set_my_preferences(p_filters jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  clean jsonb := '{}'::jsonb;
  key text;
  val numeric;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'login_required');
  end if;
  if p_filters is null or jsonb_typeof(p_filters) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  foreach key in array array['gu', 'dong'] loop
    if jsonb_typeof(p_filters -> key) = 'array' then
      clean := clean || jsonb_build_object(key, coalesce((
        select jsonb_agg(v) from (
          select distinct t.v from jsonb_array_elements_text(p_filters -> key) as t(v)
          where char_length(t.v) between 1 and 20 limit 50) s(v)
      ), '[]'::jsonb));
    end if;
  end loop;

  foreach key in array array['rent_max', 'deposit_max', 'area_min', 'area_max'] loop
    if jsonb_typeof(p_filters -> key) = 'number' then
      val := (p_filters ->> key)::numeric;
      if val >= 0 and val < 1000000 then
        clean := clean || jsonb_build_object(key, val);
      end if;
    end if;
  end loop;

  -- 지역이 빈 목록이면 조건 없음으로 본다.
  if clean ? 'gu' and jsonb_array_length(clean -> 'gu') = 0 then clean := clean - 'gu'; end if;
  if clean ? 'dong' and jsonb_array_length(clean -> 'dong') = 0 then clean := clean - 'dong'; end if;

  insert into public.user_preferences (user_id, filters, updated_at, first_mail_requested_at)
  values (uid, clean, now(), case when clean <> '{}'::jsonb then now() end)
  on conflict (user_id) do update
    set filters = excluded.filters,
        updated_at = now(),
        first_mail_requested_at = case
          when public.user_preferences.first_mail_sent_at is null and excluded.filters <> '{}'::jsonb
            then coalesce(public.user_preferences.first_mail_requested_at, now())
          else public.user_preferences.first_mail_requested_at
        end;

  return jsonb_build_object('ok', true, 'filters', clean);
end;
$$;

revoke all on function public.set_my_preferences(jsonb) from public, anon, authenticated;
grant execute on function public.set_my_preferences(jsonb) to authenticated;

-- 첫 추천 메일을 받을 회원과 추천 상위 5곳 (예약 실행용, 서버만 호출)
create function public.mail_first_collect()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with recipients as (
    select p.id as user_id, p.contact_email as to_address, pref.filters
    from public.profiles p
    join public.user_preferences pref on pref.user_id = p.id
    where p.deleted_at is null
      and p.contact_email is not null
      and pref.first_mail_requested_at is not null
      and pref.first_mail_sent_at is null
      and pref.filters <> '{}'::jsonb
      and exists (
        select 1 from public.user_consents c
        where c.user_id = p.id and c.consent_type = 'email' and c.withdrawn_at is null
      )
    order by pref.first_mail_requested_at
    limit 50
  ), built as (
    select r.*,
      (select count(*)::integer from public.listings l
        where l.status = 'active' and l.public_at <= now()
          and public.mail_listing_matches(r.filters, l.listing_data)) as total,
      (select coalesce(jsonb_agg(picked.card), '[]'::jsonb) from (
        select jsonb_build_object('listing_id', l.id, 'data', l.listing_data) as card
        from public.listings l
        where l.status = 'active' and l.public_at <= now()
          and public.mail_listing_matches(r.filters, l.listing_data)
        order by l.listing_data ->> 'confirmed_at' desc nulls last, l.last_checked_at desc, l.id
        limit 5
      ) picked) as items
    from recipients r
  )
  -- 맞는 매물이 0곳이면 보내지 않고 대기한다(나중에 맞는 매물이 생기면 그때 보낸다).
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', b.user_id, 'to', b.to_address, 'filters', b.filters, 'total', b.total, 'items', b.items
  )), '[]'::jsonb)
  from built b where b.total > 0;
$$;

-- 첫 메일 보낼 자격을 한 번만 가져간다(동시에 불러도 한 번만 true).
create function public.mail_first_claim(p_user uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with claimed as (
    update public.user_preferences
    set first_mail_sent_at = now()
    where user_id = p_user and first_mail_sent_at is null and first_mail_requested_at is not null
    returning 1
  )
  select exists (select 1 from claimed);
$$;

-- 마이페이지 "메일 미리보기": 내 선호 조건으로 첫 추천 메일에 들어갈 매물 상위 5곳 (보내지 않는다)
create function public.my_first_mail_preview()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'filters', coalesce(pref.filters, '{}'::jsonb),
    'sent_at', pref.first_mail_sent_at,
    'total', (select count(*)::integer from public.listings l
              where pref.filters <> '{}'::jsonb and l.status = 'active' and l.public_at <= now()
                and public.mail_listing_matches(pref.filters, l.listing_data)),
    'items', (select coalesce(jsonb_agg(picked.card), '[]'::jsonb) from (
               select jsonb_build_object('listing_id', l.id, 'data', l.listing_data) as card
               from public.listings l
               where pref.filters <> '{}'::jsonb and l.status = 'active' and l.public_at <= now()
                 and public.mail_listing_matches(pref.filters, l.listing_data)
               order by l.listing_data ->> 'confirmed_at' desc nulls last, l.last_checked_at desc, l.id
               limit 5) picked)
  )
  from (select 1) x
  left join public.user_preferences pref on pref.user_id = auth.uid();
$$;

revoke all on function public.mail_first_collect() from public, anon, authenticated;
revoke all on function public.mail_first_claim(uuid) from public, anon, authenticated;
revoke all on function public.my_first_mail_preview() from public, anon, authenticated;
grant execute on function public.mail_first_collect() to service_role;
grant execute on function public.mail_first_claim(uuid) to service_role;
grant execute on function public.my_first_mail_preview() to authenticated;

-- ===================== 23번: 20261124000200_ai_assistant_feature.sql =====================
-- 공실이(AI 상담견) 대화도 AI 사용 횟수에 넣는다: 기능 이름 'ai4_assistant' 추가
-- 근거: 대화로그 턴 206(결과를 찾을 때 1회 차감, 매물이 0곳이면 차감 안 함)
-- 되돌리기: supabase/rollback/20261124000200_ai_assistant_feature_rollback.sql

-- 기능 이름 허용 목록에 'ai4_assistant'를 더한다(기존 이름은 그대로).
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.ai_usage'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%ai1_search_text%'
  loop
    execute format('alter table public.ai_usage drop constraint %I', c.conname);
  end loop;
end
$$;
alter table public.ai_usage add constraint ai_usage_feature_check
  check (feature in ('ai1_search_text', 'ai2_explain', 'ai3_compare', 'ai4_assistant'));

-- 1회 차감: 허용 기능 목록만 바뀐다(나머지는 20261123000800과 같다).
create or replace function public.ai_use(p_feature text, p_guest_hash text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  tier text := public.current_tier();
  uid uuid := auth.uid();
  today date := (now() at time zone 'Asia/Seoul')::date;
  status jsonb;
  remaining integer;
begin
  if p_feature not in ('ai1_search_text', 'ai2_explain', 'ai3_compare', 'ai4_assistant') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_feature');
  end if;

  perform pg_advisory_xact_lock(hashtext(coalesce(uid::text, p_guest_hash, 'none')));

  status := public.ai_status(p_guest_hash);
  if status ? 'error' then
    return jsonb_build_object('ok', false, 'reason', status ->> 'error');
  end if;
  remaining := (status ->> 'remaining')::integer;

  if tier = 'guest' then
    if (select count(*) from public.ai_usage where user_id is null and guest_hash is not null and used_on = today)
       >= public.pipeline_setting('guest.ai_daily_cap')::integer then
      return jsonb_build_object('ok', false, 'reason', 'daily_cap') || (status - 'tier');
    end if;
  end if;

  if remaining is not null and remaining <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'limit') || (status - 'tier');
  end if;

  insert into public.ai_usage (user_id, guest_hash, feature)
  values (case when tier = 'guest' then null else uid end,
          case when tier = 'guest' then p_guest_hash else null end,
          p_feature);

  return jsonb_build_object('ok', true) || public.ai_status(p_guest_hash) - 'tier';
end;
$$;

revoke all on function public.ai_use(text, text) from public, anon, authenticated;
grant execute on function public.ai_use(text, text) to authenticated, service_role;

-- ===================== 24번: 20261124000300_admin_ai_usage.sql =====================
-- 관리자 "AI 사용량" 화면용 읽기 전용 집계. 숫자 묶음만 돌려주고 회원 번호·접속 정보는 주지 않는다.
-- 근거: 대화로그 턴 205~207(오늘 한도를 다 쓴 사람 수, 탈퇴 회원 따로, 비회원 한도는 누적 기준,
--       기간 7/30/90일, 평소(최근 7일 평균) 대비, 한도 대비 사용 분포, 기능별 시리즈)
-- 되돌리기: supabase/rollback/20261124000300_admin_ai_usage_rollback.sql

drop function if exists public.admin_ai_usage(integer);

create function public.admin_ai_usage(p_days integer default 14)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  month_start date := date_trunc('month', (now() at time zone 'Asia/Seoul'))::date;
  days integer := least(greatest(coalesce(p_days, 14), 1), 90);
  member_limit integer := public.pipeline_setting('member.ai_daily_limit')::integer;
  subscriber_limit integer := public.pipeline_setting('subscriber.ai_daily_limit')::integer;
  guest_limit integer := public.pipeline_setting('guest.ai_total_limit')::integer;
  guest_cap integer := public.pipeline_setting('guest.ai_daily_cap')::integer;
  result jsonb;
begin
  if not public.is_admin() then
    raise exception '관리자만 볼 수 있습니다.' using errcode = '42501';
  end if;

  with recent as (
    select a.user_id, a.guest_hash, a.feature, a.used_on,
      case
        when a.user_id is null and a.guest_hash is not null then 'guest'
        when a.user_id is null then 'withdrawn'
        when p.role = 'admin' and p.deleted_at is null then 'admin'
        when exists (
          select 1 from public.subscriptions s
          where s.user_id = a.user_id
            and ((s.status in ('active', 'canceled') and s.current_period_end > now())
              or (s.status = 'past_due' and s.grace_until > now()))
        ) then 'subscriber'
        else 'member'
      end as tier
    from public.ai_usage a
    left join public.profiles p on p.id = a.user_id
    -- 지난 기간과 비교할 수 있게 기간의 두 배까지 읽는다.
    where a.counted and a.used_on >= least(month_start, today - (days * 2 - 1))
  ), per_user_day as (
    select tier, user_id, used_on, count(*) as n
    from recent where tier in ('member', 'subscriber')
    group by tier, user_id, used_on
  )
  select jsonb_build_object(
    'days', days,
    'today', (select count(*) from recent where used_on = today),
    'month', (select count(*) from recent where used_on >= month_start),
    'period', (select count(*) from recent where used_on > today - days),
    'prev_period', (select count(*) from recent where used_on <= today - days and used_on > today - days * 2),
    -- 평소 = 오늘을 뺀 최근 7일의 하루 평균
    'avg7', (select round(count(*) / 7.0, 1) from recent where used_on >= today - 7 and used_on < today),
    'features', (
      select coalesce(jsonb_object_agg(feature, jsonb_build_object('today', t, 'month', m, 'period', p)), '{}'::jsonb)
      from (
        select feature,
               count(*) filter (where used_on = today) as t,
               count(*) filter (where used_on >= month_start) as m,
               count(*) filter (where used_on > today - days) as p
        from recent group by feature
      ) f
    ),
    'tiers_today', (
      select coalesce(jsonb_object_agg(tier, jsonb_build_object('uses', n, 'people', ppl)), '{}'::jsonb)
      from (
        select tier, count(*) as n, count(distinct coalesce(user_id::text, guest_hash)) as ppl
        from recent where used_on = today group by tier
      ) t
    ),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', to_char(d.day, 'MM/DD'),
        'guest', coalesce(c.guest, 0), 'member', coalesce(c.member, 0),
        'subscriber', coalesce(c.subscriber, 0), 'admin', coalesce(c.admin, 0),
        'withdrawn', coalesce(c.withdrawn, 0),
        'ai1', coalesce(c.ai1, 0), 'ai2', coalesce(c.ai2, 0), 'ai3', coalesce(c.ai3, 0), 'ai4', coalesce(c.ai4, 0)
      ) order by d.day), '[]'::jsonb)
      from (select (today - g)::date as day from generate_series(0, days - 1) g) d
      left join (
        select used_on,
               count(*) filter (where tier = 'guest') as guest,
               count(*) filter (where tier = 'member') as member,
               count(*) filter (where tier = 'subscriber') as subscriber,
               count(*) filter (where tier = 'admin') as admin,
               count(*) filter (where tier = 'withdrawn') as withdrawn,
               count(*) filter (where feature = 'ai1_search_text') as ai1,
               count(*) filter (where feature = 'ai2_explain') as ai2,
               count(*) filter (where feature = 'ai3_compare') as ai3,
               count(*) filter (where feature = 'ai4_assistant') as ai4
        from recent group by used_on
      ) c on c.used_on = d.day
    ),
    -- 한도 대비 사용: 회원·구독 회원의 "사람·하루"를 한도의 몇 %를 썼는지로 나눈다.
    'distribution', jsonb_build_object(
      'member', (select jsonb_build_object(
        'b1', count(*) filter (where n < member_limit * 0.3),
        'b2', count(*) filter (where n >= member_limit * 0.3 and n < member_limit * 0.6),
        'b3', count(*) filter (where n >= member_limit * 0.6 and n < member_limit),
        'b4', count(*) filter (where n >= member_limit))
        from per_user_day where tier = 'member' and used_on > today - days),
      'subscriber', (select jsonb_build_object(
        'b1', count(*) filter (where n < subscriber_limit * 0.3),
        'b2', count(*) filter (where n >= subscriber_limit * 0.3 and n < subscriber_limit * 0.6),
        'b3', count(*) filter (where n >= subscriber_limit * 0.6 and n < subscriber_limit),
        'b4', count(*) filter (where n >= subscriber_limit))
        from per_user_day where tier = 'subscriber' and used_on > today - days)
    ),
    'reached', jsonb_build_object(
      'member', (select count(*) from (
        select user_id from recent where used_on = today and tier = 'member'
        group by user_id having count(*) >= member_limit) q),
      'subscriber', (select count(*) from (
        select user_id from recent where used_on = today and tier = 'subscriber'
        group by user_id having count(*) >= subscriber_limit) q),
      -- 비회원 한도는 하루가 아니라 접속 하나당 전체 횟수다.
      'guest_total', (select count(*) from (
        select guest_hash from public.ai_usage
        where counted and guest_hash is not null
        group by guest_hash having count(*) >= guest_limit) q)
    ),
    'guest_today', (select count(*) from recent where used_on = today and tier = 'guest'),
    'limits', jsonb_build_object('member', member_limit, 'subscriber', subscriber_limit, 'guest_total', guest_limit, 'guest_cap', guest_cap)
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_ai_usage(integer) from public, anon, authenticated;
grant execute on function public.admin_ai_usage(integer) to authenticated;

-- ===================== 25번: 20261126000100_ai_limits_update.sql =====================
-- 2026-11-26 확정한 AI 이용 한도로 바꾼다 (16_비용_예상.md 5절).
-- 되돌리기: supabase/rollback/20261126000100_ai_limits_update_rollback.sql
update public.app_settings set value = '100', updated_at = now() where key = 'guest.ai_daily_cap';
update public.app_settings set value = '5',   updated_at = now() where key = 'member.ai_daily_limit';
update public.app_settings set value = '20',  updated_at = now() where key = 'subscriber.ai_daily_limit';

-- ===================== 26번: 20261126000200_saved_memo.sql =====================
-- 담은 매물 메모 (구독 회원 혜택, 2026-11-26 결정). saved_listings.memo 칸은 이미 있다.
-- saved_state가 memo를 함께 돌려주고, saved_memo_set으로 구독·관리자만 쓴다. 구독이 끝나도 쓴 메모는 읽을 수 있다.
-- 되돌리기: supabase/rollback/20261126000200_saved_memo_rollback.sql

create or replace function public.saved_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := (select auth.uid());
  access jsonb := public.my_access();
begin
  if viewer is null or not exists(select 1 from public.profiles where id=viewer and deleted_at is null) then
    return jsonb_build_object('ok',false,'error','login_required');
  end if;
  return jsonb_build_object(
    'ok',true,'tier',access->'tier','saved_limit',access->'saved_limit','compare_limit',access->'compare_limit',
    'lists',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by created_at,id),'[]'::jsonb)
             from public.saved_lists where user_id=viewer),
    'items',(select coalesce(jsonb_agg(public.saved_item(s.listing_id) ||
             jsonb_build_object('list_id',s.list_id,'saved_at',s.saved_at,'memo',s.memo) order by s.saved_at desc,s.listing_id),'[]'::jsonb)
             from public.saved_listings s join public.saved_lists l on l.id=s.list_id where l.user_id=viewer),
    'total',(select count(distinct s.listing_id) from public.saved_listings s
             join public.saved_lists l on l.id=s.list_id where l.user_id=viewer)
  );
end;
$$;

create function public.saved_memo_set(p_list uuid, p_listing uuid, p_memo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := (select auth.uid());
  memo_text text := nullif(btrim(coalesce(p_memo,'')),'');
begin
  if viewer is null then return jsonb_build_object('ok',false,'error','login_required'); end if;
  if public.current_tier() not in ('subscriber','admin') then
    return jsonb_build_object('ok',false,'error','subscriber_only');
  end if;
  if char_length(coalesce(memo_text,'')) > 300 then return jsonb_build_object('ok',false,'error','memo_length'); end if;
  update public.saved_listings s set memo = memo_text
   where s.list_id = p_list and s.listing_id = p_listing
     and exists(select 1 from public.saved_lists l where l.id = s.list_id and l.user_id = viewer);
  if not found then return jsonb_build_object('ok',false,'error','memo_not_saved'); end if;
  return jsonb_build_object('ok',true);
end;
$$;

revoke all on function public.saved_memo_set(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.saved_memo_set(uuid,uuid,text) to authenticated;
