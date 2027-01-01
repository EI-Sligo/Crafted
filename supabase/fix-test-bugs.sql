-- Crafted test-bug fixes (2027-01-01): employer company persistence +
-- signup trigger carrying phone / years / true location coordinates.
-- Idempotent: safe to re-run.

begin;

-- 10. Job card company name: persist the entered company.
alter table public.jobs add column if not exists employer_company text;

-- 7/2. Signup trigger: read latitude/longitude from top-level metadata
-- or the nested location object (previously Dublin defaults were stored
-- next to a non-Dublin town, breaking distances), and carry phone/years
-- through email-confirmation signups. Safe-cast numeric metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_trade text;
  v_name text;
  v_status text;
  v_lat double precision;
  v_lng double precision;
  v_years integer;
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
    coalesce(new.raw_user_meta_data ->> 'handle', '@' || lower(regexp_replace(v_name, '[^a-zA-Z0-9]', '', 'g'))),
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
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

revoke execute on function public.handle_new_user() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
