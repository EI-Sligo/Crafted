-- P0 security fixes found by Crafted full test part A (2027-01-02)
-- 1) Privileged profile columns: is_admin etc. were client-writable.
create or replace function public.protect_privileged_profile_columns()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then return new; end if;
  if tg_op = 'INSERT' then
    new.premium_tier := 'none'; new.business_tier := 'standard';
    new.has_cif_badge := false; new.is_verified := false; new.followers_count := 0;
    new.is_admin := false; new.is_suspended := false;
    new.provider_status := 'none'; new.provider_plan := 'none'; new.provider_expires_at := null;
    new.is_founding := false; new.founding_claimed_at := null;
    new.free_boost_used_at := null; new.search_priority_until := null;
    new.stripe_customer_id := null;
    if new.supplier_type is not null then new.supplier_status := 'pending_verification'; else new.supplier_status := 'none'; end if;
  else
    new.premium_tier := old.premium_tier; new.business_tier := old.business_tier;
    new.has_cif_badge := old.has_cif_badge; new.is_verified := old.is_verified;
    new.followers_count := old.followers_count;
    new.is_admin := old.is_admin; new.is_suspended := old.is_suspended;
    new.provider_status := old.provider_status; new.provider_plan := old.provider_plan;
    new.provider_expires_at := old.provider_expires_at;
    new.is_founding := old.is_founding; new.founding_claimed_at := old.founding_claimed_at;
    new.free_boost_used_at := old.free_boost_used_at;
    new.search_priority_until := old.search_priority_until;
    new.stripe_customer_id := old.stripe_customer_id;
    if old.supplier_status = 'verified' and new.supplier_type is not distinct from old.supplier_type then
      new.supplier_status := 'verified';
    elsif new.supplier_type is not null then
      new.supplier_status := case when old.supplier_status='rejected' and new.supplier_type is not distinct from old.supplier_type then 'rejected' else 'pending_verification' end;
    else new.supplier_status := 'none'; end if;
  end if;
  return new;
end; $function$;

-- 2) Credit RPCs were PUBLIC-executable (anon could grant credits).
revoke execute on function public.grant_credits(uuid,text,integer,text,timestamp with time zone,text) from public, anon, authenticated;
revoke execute on function public.adjust_credits(uuid,text,integer,text) from public, anon, authenticated;
revoke execute on function public.consume_credit(uuid,text,text) from public, anon, authenticated;
grant execute on function public.grant_credits(uuid,text,integer,text,timestamp with time zone,text) to service_role;
grant execute on function public.adjust_credits(uuid,text,integer,text) to service_role;
grant execute on function public.consume_credit(uuid,text,text) to service_role;
-- Authenticated-only RPCs: remove PUBLIC/anon execute.
revoke execute on function public.broadcast_stolen_alert(uuid) from public, anon;
revoke execute on function public.upgrade_my_account(text) from public, anon;
grant execute on function public.broadcast_stolen_alert(uuid) to authenticated, service_role;
grant execute on function public.upgrade_my_account(text) to authenticated, service_role;

-- 3) Posts: boosted flag was settable on INSERT (trigger only on UPDATE).
drop trigger if exists protect_paid_placement_flags on public.posts;
create trigger protect_paid_placement_flags before insert or update on public.posts
  for each row execute function public.protect_paid_placement_flags();

-- 4) Stolen alerts: paid tiers draft-until-paid, no self-boost/notify counts.
create or replace function public.protect_stolen_alert()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then return new; end if;
  if tg_op = 'INSERT' then
    new.is_boosted := false; new.notified_count := null; new.notified_at := null; new.sightings_count := 0;
    if coalesce(new.tier,'local') in ('county','nationwide','regional','national') then
      -- Paid reach unlocks only via Stripe webhook / credit activation.
      new.status := 'draft';
    else
      new.tier := 'local'; new.status := 'ACTIVE_ALERT';
    end if;
  else
    new.reporter_id := old.reporter_id; new.created_at := old.created_at;
    new.is_boosted := old.is_boosted; new.tier := old.tier; new.status := old.status;
    new.notified_count := old.notified_count; new.notified_at := old.notified_at;
    new.sightings_count := old.sightings_count;
  end if;
  return new;
end; $function$;
drop trigger if exists protect_stolen_alert on public.stolen_gear_alerts;
create trigger protect_stolen_alert before insert or update on public.stolen_gear_alerts
  for each row execute function public.protect_stolen_alert();
-- Draft (unpaid) alerts are not public.
drop policy if exists "Public read stolen alerts" on public.stolen_gear_alerts;
create policy "Public read stolen alerts" on public.stolen_gear_alerts for select
  using (status = 'ACTIVE_ALERT' or auth.uid() = reporter_id);
-- Broadcast only for active alerts.
create or replace function public.broadcast_stolen_alert(p_alert_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare a public.stolen_gear_alerts%rowtype; v_radius numeric; v_count integer;
begin
  select * into a from public.stolen_gear_alerts where id = p_alert_id;
  if not found then raise exception 'alert_not_found'; end if;
  if auth.uid() is not null and auth.uid() <> a.reporter_id then raise exception 'not_alert_owner'; end if;
  if a.status <> 'ACTIVE_ALERT' then raise exception 'alert_not_active_payment_required'; end if;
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
end $function$;
revoke execute on function public.broadcast_stolen_alert(uuid) from public, anon;
grant execute on function public.broadcast_stolen_alert(uuid) to authenticated, service_role;

-- 5) Self-endorsement blocked.
drop policy if exists "Peers endorse skills" on public.skill_endorsements;
create policy "Peers endorse skills" on public.skill_endorsements for insert
  with check (auth.uid() = endorser_user_id and endorser_user_id <> target_user_id);

select 'fix_applied' as k;
create or replace function public.protect_stolen_alert()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then return new; end if;
  if tg_op = 'INSERT' then
    new.is_boosted := false; new.notified_count := null; new.notified_at := null; new.sightings_count := 0;
    if coalesce(new.tier,'local') in ('county','nationwide','regional','national') then
      new.status := 'draft';
    else
      new.tier := 'local'; new.status := 'ACTIVE_ALERT';
    end if;
  else
    new.reporter_id := old.reporter_id; new.created_at := old.created_at;
    new.is_boosted := old.is_boosted; new.tier := old.tier;
    new.notified_count := old.notified_count; new.notified_at := old.notified_at;
    -- Owner may close an active alert; nobody may self-activate a draft.
    if not (old.status = 'ACTIVE_ALERT' and new.status in ('ACTIVE_ALERT','resolved','recovered','closed','expired')) then
      new.status := old.status;
    end if;
  end if;
  return new;
end; $function$;
select 'ok' k;
-- Groups: logged-in users can discover groups and join (add only themselves).
create or replace function public.protect_group_update()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then return new; end if;
  new.creator_id := old.creator_id; new.created_at := old.created_at;
  if auth.uid() is distinct from old.creator_id then
    -- Non-creator: may only add themselves as a member, nothing else.
    new.name := old.name; new.description := old.description;
    if auth.uid() = any(coalesce(old.member_user_ids,'{}')) then
      new.member_user_ids := old.member_user_ids;
    else
      new.member_user_ids := array_append(coalesce(old.member_user_ids,'{}'), auth.uid());
    end if;
  end if;
  return new;
end; $function$;
drop trigger if exists protect_group_update on public.custom_groups;
create trigger protect_group_update before update on public.custom_groups
  for each row execute function public.protect_group_update();
drop policy if exists "Group members read" on public.custom_groups;
create policy "Group members read" on public.custom_groups for select
  using (auth.uid() is not null);
drop policy if exists "Group join update" on public.custom_groups;
create policy "Group join update" on public.custom_groups for update
  using (auth.uid() is not null) with check (auth.uid() is not null);
-- Stolen local is free everywhere in product copy/catalogue; pricing row said 99c.
update public.pricing set amount_cents = 0, updated_at = now() where product_id = 'stolen_tier_1';
select product_id, amount_cents from public.pricing where product_id='stolen_tier_1';
