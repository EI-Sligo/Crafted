-- §18 Training-provider pricing (idempotent).
-- Rates (Declan-approved 2027-01-01): SOLAS/state, ETB and TU/college
-- providers €19.99/mo reduced rate (provider_public); private providers
-- €49.99/mo (provider_private). No provider type is free.
-- provider_plan / provider_expires_at are set ONLY by the Stripe webhook
-- (service role). provider_status: self-declared state/ETB/TU providers
-- are 'pending_verification'; 'verified' is set MANUALLY by an admin via
-- direct SQL/service role after checking identity (e.g. official email
-- domain / CRO / institution listing) — users can never self-verify.
begin;

alter table public.profiles
  add column if not exists training_provider_category text
    check (training_provider_category in
      ('government_nonprofit','etb','technological_university','private_provider', null)),
  add column if not exists provider_plan text not null default 'none'
    check (provider_plan in ('none','provider_public','provider_private')),
  add column if not exists provider_status text not null default 'none'
    check (provider_status in ('none','pending_verification','verified')),
  add column if not exists provider_expires_at timestamptz;

-- Extend privileged-column protection: plan/expiry are webhook-only;
-- verified status is admin-only. Users may set their category and mark
-- themselves pending_verification, nothing more.
create or replace function public.protect_privileged_profile_columns()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.premium_tier := 'none';
    new.business_tier := 'standard';
    new.has_cif_badge := false;
    new.is_verified := false;
    new.followers_count := 0;
    new.provider_plan := 'none';
    new.provider_expires_at := null;
    if new.provider_status = 'verified' then
      new.provider_status := 'pending_verification';
    end if;
  else
    new.premium_tier := old.premium_tier;
    new.business_tier := old.business_tier;
    new.has_cif_badge := old.has_cif_badge;
    new.is_verified := old.is_verified;
    new.followers_count := old.followers_count;
    new.provider_plan := old.provider_plan;
    new.provider_expires_at := old.provider_expires_at;
    if old.provider_status = 'verified' then
      new.provider_status := 'verified';
    elsif new.provider_status = 'verified' then
      new.provider_status := old.provider_status;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_privileged_profile_columns on public.profiles;
create trigger protect_privileged_profile_columns
  before insert or update on public.profiles
  for each row execute function public.protect_privileged_profile_columns();
revoke execute on function public.protect_privileged_profile_columns()
  from public, anon, authenticated;

-- Public view: expose provider category + verification status (so a
-- pending provider is never shown as verified), never plan/expiry.
-- Recreated from the §12 definition plus the two provider columns;
-- keep in sync if the view gains columns later.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='profiles'
               and column_name='trade_status') then
    execute $view$
      create or replace view public.public_profiles as
      select
        id, name, handle, trade, account_type, business_category, business_tier,
        has_safe_pass, safe_pass_expiry, is_apprentice, apprentice_phase,
        years_experience, avatar_url, bio, town, county, country, country_code,
        round(latitude::numeric, 2)::double precision as latitude,
        round(longitude::numeric, 2)::double precision as longitude,
        has_cif_badge, premium_tier, followers_count, following_user_ids,
        portfolio, work_history, skills, is_verified, created_at,
        headline, secondary_trades, availability, contact_preferences,
        cv_skills, credential_records, apprentice_employer, apprentice_hours,
        cv_link, trade_status, trained_via, testimonials,
        training_provider_category, provider_status
      from public.profiles
    $view$;
  end if;
end $$;
grant select on public.public_profiles to anon, authenticated;

-- Course listing/editing requires an active provider subscription.
-- Existing courses stay publicly readable; owners can always delete.
create or replace function public.has_active_provider_plan(uid uuid)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid
      and p.provider_plan in ('provider_public','provider_private')
      and (p.provider_expires_at is null or p.provider_expires_at > now())
  );
$$;
revoke execute on function public.has_active_provider_plan(uuid) from public, anon;
grant execute on function public.has_active_provider_plan(uuid) to authenticated;

alter table public.courses enable row level security;
drop policy if exists "Providers insert courses" on public.courses;
create policy "Providers insert courses" on public.courses
  for insert with check (
    auth.uid() = provider_id
    and public.has_active_provider_plan(auth.uid())
  );
drop policy if exists "Providers update courses" on public.courses;
create policy "Providers update courses" on public.courses
  for update using (auth.uid() = provider_id)
  with check (
    auth.uid() = provider_id
    and public.has_active_provider_plan(auth.uid())
  );
-- Delete policy unchanged (owner-only, no plan needed to remove).

notify pgrst, 'reload schema';

commit;
