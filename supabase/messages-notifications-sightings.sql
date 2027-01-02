-- Messages edit/delete, in-app notifications, stolen broadcast + sightings.
-- Idempotent. Run on Crafted IE.

alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists deleted_at timestamptz;
alter table public.conversations add column if not exists hidden_for uuid[] not null default '{}';
alter table public.conversations add column if not exists context_tag text;
alter table public.conversations add column if not exists context_type text;
alter table public.stolen_gear_alerts add column if not exists notified_count integer;
alter table public.stolen_gear_alerts add column if not exists notified_at timestamptz;

-- Own messages: edit / soft-delete (tombstone) only.
drop policy if exists "Senders update own messages" on public.messages;
create policy "Senders update own messages" on public.messages
  for update using (auth.uid() = sender_id) with check (auth.uid() = sender_id);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  link_type text,
  link_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "Owners read notifications" on public.notifications;
create policy "Owners read notifications" on public.notifications for select using (auth.uid() = user_id);
drop policy if exists "Owners update notifications" on public.notifications;
create policy "Owners update notifications" on public.notifications for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, update on public.notifications to authenticated;

create table if not exists public.stolen_sightings (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.stolen_gear_alerts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  location_town text not null default '',
  location_text text not null default '',
  details text not null default '',
  contact_phone text not null default '',
  share_contact boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists stolen_sightings_alert_idx on public.stolen_sightings(alert_id, created_at desc);
create index if not exists stolen_sightings_owner_idx on public.stolen_sightings(owner_id, created_at desc);
alter table public.stolen_sightings enable row level security;
drop policy if exists "Owner reporter admin read sightings" on public.stolen_sightings;
create policy "Owner reporter admin read sightings" on public.stolen_sightings for select using (
  auth.uid() = owner_id or auth.uid() = reporter_id
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin)
);
grant select on public.stolen_sightings to authenticated;

-- Broadcast: notify every member within the tier radius. Idempotent per alert.
create or replace function public.broadcast_stolen_alert(p_alert_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.stolen_gear_alerts%rowtype;
  v_radius numeric;
  v_count integer;
begin
  select * into a from public.stolen_gear_alerts where id = p_alert_id;
  if not found then raise exception 'alert_not_found'; end if;
  if auth.uid() is not null and auth.uid() <> a.reporter_id then raise exception 'not_alert_owner'; end if;
  v_radius := case a.tier when 'nationwide' then 9999 when 'county' then 150 else 50 end;
  if a.notified_at is not null then
    return jsonb_build_object('alerted', coalesce(a.notified_count,0), 'radius_km', v_radius, 'already', true);
  end if;
  insert into public.notifications(user_id, type, title, body, link_type, link_id)
  select p.id, 'stolen_alert',
    'Stolen gear alert near ' || a.theft_location_town,
    a.item_title || ' reported stolen in ' || a.theft_location_town || ', Co. ' || a.theft_location_county || '. Tap to view and report a sighting.',
    'stolen', a.id
  from public.profiles p
  where p.id <> a.reporter_id
    and p.latitude is not null and p.longitude is not null
    and (6371 * acos(least(1, greatest(-1,
      cos(radians(a.latitude)) * cos(radians(p.latitude)) * cos(radians(p.longitude) - radians(a.longitude))
      + sin(radians(a.latitude)) * sin(radians(p.latitude)))))) <= v_radius;
  get diagnostics v_count = row_count;
  update public.stolen_gear_alerts set notified_count = v_count, notified_at = now() where id = a.id;
  return jsonb_build_object('alerted', v_count, 'radius_km', v_radius, 'already', false);
end $$;
grant execute on function public.broadcast_stolen_alert(uuid) to authenticated;

-- Sighting: record + notify owner + direct message to owner, atomically.
create or replace function public.report_stolen_sighting(
  p_alert_id uuid, p_location_town text, p_location_text text,
  p_details text, p_contact_phone text, p_share_contact boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.stolen_gear_alerts%rowtype;
  v_reporter uuid := auth.uid();
  v_name text;
  v_sighting uuid;
  v_conv uuid;
  v_msg text;
begin
  if v_reporter is null then raise exception 'not_signed_in'; end if;
  select * into a from public.stolen_gear_alerts where id = p_alert_id;
  if not found then raise exception 'alert_not_found'; end if;
  if a.reporter_id = v_reporter then raise exception 'own_alert'; end if;
  select name into v_name from public.profiles where id = v_reporter;

  insert into public.stolen_sightings(alert_id, reporter_id, owner_id, location_town, location_text, details, contact_phone, share_contact)
  values (a.id, v_reporter, a.reporter_id, coalesce(p_location_town,''), coalesce(p_location_text,''),
          coalesce(p_details,''), case when p_share_contact then coalesce(p_contact_phone,'') else '' end,
          coalesce(p_share_contact,false))
  returning id into v_sighting;

  update public.stolen_gear_alerts set sightings_count = coalesce(sightings_count,0) + 1 where id = a.id;

  insert into public.notifications(user_id, type, title, body, link_type, link_id)
  values (a.reporter_id, 'stolen_sighting',
    'Sighting reported: ' || a.item_title,
    coalesce(v_name,'A member') || ' reported a sighting in ' || coalesce(nullif(p_location_town,''),'your area') || '. ' || coalesce(p_details,''),
    'stolen', a.id);

  select id into v_conv from public.conversations
   where participant_ids @> array[v_reporter, a.reporter_id]
     and cardinality(participant_ids) = 2
   order by updated_at desc limit 1;
  if v_conv is null then
    insert into public.conversations(participant_ids, context_tag, context_type, last_message_text, last_message_time)
    values (array[v_reporter, a.reporter_id], 'Sighting: ' || a.item_title, 'general', '', now())
    returning id into v_conv;
  end if;

  v_msg := '👀 Sighting reported for your stolen alert "' || a.item_title || '".'
    || E'\nLocation: ' || coalesce(nullif(p_location_town,''),'Not given')
    || case when coalesce(p_location_text,'') <> '' then ' — ' || p_location_text else '' end
    || case when coalesce(p_details,'') <> '' then E'\nDetails: ' || p_details else '' end
    || case when p_share_contact and coalesce(p_contact_phone,'') <> ''
         then E'\nYou can contact me on: ' || p_contact_phone
         else E'\nReply here to contact me.' end;

  insert into public.messages(conversation_id, sender_id, recipient_id, text, attached_tool_name)
  values (v_conv, v_reporter, a.reporter_id, v_msg, a.item_title);

  update public.conversations
     set last_message_text = v_msg, last_message_time = now(), updated_at = now(),
         context_tag = coalesce(context_tag, 'Sighting: ' || a.item_title),
         hidden_for = array_remove(coalesce(hidden_for,'{}'), a.reporter_id)
   where id = v_conv;

  return jsonb_build_object('sighting_id', v_sighting, 'conversation_id', v_conv,
                            'owner_id', a.reporter_id, 'owner_notified', true);
end $$;
grant execute on function public.report_stolen_sighting(uuid,text,text,text,text,boolean) to authenticated;

notify pgrst, 'reload schema';
