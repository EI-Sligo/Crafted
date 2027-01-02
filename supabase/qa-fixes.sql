-- QA fixes 2027-01-02
-- 1) Provider verification submitted account_type='training_provider' but the
--    enum only had individual/business, so every submission 500'd.
alter type public.account_type add value if not exists 'training_provider';

-- 2) Ad drafts could be self-activated: posts UPDATE did not protect
--    status/is_boosted/expires_at. Preserve them for non-service roles;
--    boosted/expiry can only be set by payment/credit (service role).
create or replace function public.protect_paid_placement_flags()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then
    return new;
  end if;
  if tg_table_name = 'marketplace_items' then
    if tg_op = 'INSERT' then
      new.is_boosted := false; new.boost_expires_at := null; new.status := 'draft';
      if new.tier in ('boosted', 'premium', 'featured') then new.tier := 'standard'; end if;
    else
      new.is_boosted := old.is_boosted; new.boost_expires_at := old.boost_expires_at;
      new.tier := old.tier; new.status := old.status; new.seller_id := old.seller_id; new.created_at := old.created_at;
    end if;
  elsif tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      new.is_featured := false; new.status := 'draft'; new.applications_count := 0;
    else
      new.is_featured := old.is_featured; new.status := old.status; new.tier := old.tier;
      new.applications_count := old.applications_count; new.employer_id := old.employer_id; new.created_at := old.created_at;
    end if;
  elsif tg_table_name = 'posts' then
    if tg_op = 'INSERT' then
      new.is_boosted := false; new.expires_at := null;
    else
      new.user_id := old.user_id;
      new.status := old.status; new.is_boosted := old.is_boosted; new.expires_at := old.expires_at;
      if pg_trigger_depth() <= 1 then
        new.likes_count := old.likes_count;
      end if;
      new.views_count := old.views_count; new.comments_count := old.comments_count; new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $function$;

-- 3) Classified photo limit was client-only: free 3, paid plans 10.
create or replace function public.enforce_classified_photo_limit()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_limit integer := 3; v_count integer;
begin
  if coalesce(auth.role(), '') in ('service_role', '') then return new; end if;
  v_count := coalesce(array_length(new.images, 1), 0);
  if exists (select 1 from public.profiles p where p.id = new.seller_id
             and (coalesce(p.premium_tier,'none') <> 'none'
                  or coalesce(p.business_tier,'standard') <> 'standard'
                  or coalesce(p.provider_plan,'none') <> 'none'
                  or p.supplier_type is not null)) then
    v_limit := 10;
  end if;
  if v_count > v_limit then
    raise exception 'Photo limit reached: % photos on your plan', v_limit using errcode = '23514';
  end if;
  return new;
end $function$;
drop trigger if exists enforce_classified_photo_limit on public.marketplace_items;
create trigger enforce_classified_photo_limit
  before insert or update of images on public.marketplace_items
  for each row execute procedure public.enforce_classified_photo_limit();

-- 4) Same-name registration handle collision fix.
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_trade text;
  v_name text;
  v_status text;
  v_lat double precision;
  v_lng double precision;
  v_years integer;
  v_handle text;
  v_suffix integer := 1;
begin
  v_name := coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1));
  v_trade := coalesce(new.raw_user_meta_data ->> 'trade', 'General Contractor');
  if not exists (select 1 from pg_catalog.pg_enum e
                 join pg_catalog.pg_type t on t.oid = e.enumtypid
                 where t.typname = 'trade_type' and e.enumlabel = v_trade) then
    v_trade := 'General Contractor';
  end if;
  v_status := coalesce(new.raw_user_meta_data ->> 'tradeStatus', 'experienced_tradesperson');
  if v_status not in (
    'apprentice','qualified_tradesperson','experienced_tradesperson',
    'self_taught_handyman','labourer_general_operative',
    'retired_tradesperson','employer_business'
  ) then
    v_status := 'experienced_tradesperson';
  end if;

  v_lat := case when coalesce(new.raw_user_meta_data ->> 'latitude',
                            new.raw_user_meta_data -> 'location' ->> 'latitude') ~ '^-?[0-9]+(\.[0-9]+)?$'
                then coalesce(new.raw_user_meta_data ->> 'latitude',
                              new.raw_user_meta_data -> 'location' ->> 'latitude')::double precision
                else 53.3498 end;
  v_lng := case when coalesce(new.raw_user_meta_data ->> 'longitude',
                            new.raw_user_meta_data -> 'location' ->> 'longitude') ~ '^-?[0-9]+(\.[0-9]+)?$'
                then coalesce(new.raw_user_meta_data ->> 'longitude',
                              new.raw_user_meta_data -> 'location' ->> 'longitude')::double precision
                else -6.2603 end;
  v_years := case when (new.raw_user_meta_data ->> 'yearsExperience') ~ '^[0-9]+$'
                  then (new.raw_user_meta_data ->> 'yearsExperience')::integer
                  else 0 end;

  -- Unique handle: same-name users get a numeric suffix instead of a
  -- duplicate-key registration failure.
  v_handle := coalesce(new.raw_user_meta_data ->> 'handle',
                       '@' || lower(regexp_replace(v_name, '[^a-zA-Z0-9]', '', 'g')));
  if v_handle = '@' then v_handle := '@tradesperson'; end if;
  while exists (select 1 from public.profiles p where p.handle = v_handle and p.id <> new.id) loop
    v_suffix := v_suffix + 1;
    v_handle := coalesce(new.raw_user_meta_data ->> 'handle',
                         '@' || lower(regexp_replace(v_name, '[^a-zA-Z0-9]', '', 'g'))) || v_suffix::text;
  end loop;

  insert into public.profiles (
    id, name, handle, trade, account_type, email, phone, avatar_url,
    town, county, latitude, longitude, has_safe_pass, is_apprentice,
    solas_id, apprentice_phase, years_experience, following_user_ids,
    followers_count, skills, portfolio, work_history,
    trade_status, trained_via, testimonials, country_code
  )
  values (
    new.id,
    v_name,
    v_handle,
    v_trade::public.trade_type,
    case when v_status = 'employer_business' then 'business'::public.account_type else 'individual'::public.account_type end,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    null,
    coalesce(new.raw_user_meta_data ->> 'town',
             new.raw_user_meta_data -> 'location' ->> 'town', 'Dublin City'),
    coalesce(new.raw_user_meta_data ->> 'county',
             new.raw_user_meta_data -> 'location' ->> 'county', 'Dublin'),
    v_lat,
    v_lng,
    false,
    v_status = 'apprentice',
    null,
    case when v_status = 'apprentice' then new.raw_user_meta_data ->> 'apprenticePhase' else null end,
    v_years,
    '{}'::text[], 0, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
    v_status,
    nullif(new.raw_user_meta_data ->> 'trainedVia', ''),
    '[]'::jsonb,
    case when new.raw_user_meta_data ->> 'countryCode' = 'GB' then 'GB' else 'IE' end
  )
  on conflict (id) do update set
    email = excluded.email,
    phone = case when coalesce(public.profiles.phone, '') = '' then excluded.phone else public.profiles.phone end,
    years_experience = case when coalesce(public.profiles.years_experience, 0) = 0
                            then excluded.years_experience else public.profiles.years_experience end,
    town = excluded.town,
    county = excluded.county,
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    updated_at = timezone('utc'::text, now());

  return new;
end;
$function$
;
