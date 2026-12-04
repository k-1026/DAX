-- 20261203090000_mail_category.sql 되돌리기: 세 함수를 20261124000100_first_mail.sql의 정의로 되돌린다.
-- 저장된 선호 조건의 '업종' 값은 남겨 둔다(쓰이지 않을 뿐 해가 없음).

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

create or replace function public.mail_first_collect()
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

create or replace function public.my_first_mail_preview()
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

grant execute on function public.mail_first_collect() to service_role;
grant execute on function public.my_first_mail_preview() to authenticated;
