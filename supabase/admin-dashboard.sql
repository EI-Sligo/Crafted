-- ============================================================================
-- §19 ADMIN DASHBOARD (see supabase/admin-dashboard.sql)
-- Admin flag + suspension + provider plan columns on profiles, admin-editable
-- pricing, app settings and an admin audit log. All three new tables are
-- service-role only (RLS on, no anon/authenticated policies, grants revoked):
-- the Pages Functions API (/api/admin/*, public /api/settings) is the only
-- reader/writer. Idempotent: safe to re-run, and safe if the provider-pricing
-- work already added the provider_* columns.
-- Make the first admin by hand afterwards, e.g.:
--   update public.profiles set is_admin = true where email = 'you@example.ie';
-- ============================================================================
begin;

-- 1. Profile admin / suspension / provider columns ---------------------------
alter table public.profiles
  add column if not exists is_admin boolean not null default false,
  add column if not exists is_suspended boolean not null default false,
  add column if not exists provider_plan text,
  add column if not exists provider_status text,
  add column if not exists provider_expires_at timestamptz;

-- business_tier is text but carries a CHECK constraint that would reject the
-- provider plans; widen it (preserving the existing values).
alter table public.profiles
  drop constraint if exists profiles_business_tier_check;
alter table public.profiles
  add constraint profiles_business_tier_check
  check (business_tier is null or business_tier in (
    'standard', 'employer_pro', 'manufacturer_showcase',
    'provider_public', 'provider_private'
  ));

-- 2. Admin-editable pricing ---------------------------------------------------
-- Checkout reads this table (service role) for amount/label/active and falls
-- back to the hardcoded catalogue in functions/_lib.ts if it is missing.
create table if not exists public.pricing (
  product_id text primary key,
  label text not null,
  amount_cents integer not null check (amount_cents between 50 and 1000000),
  currency text not null default 'eur',
  interval text,
  active boolean not null default true,
  vat_inclusive boolean not null default true,
  updated_at timestamptz not null default now()
);
-- In case an earlier/partial version of the table exists.
alter table public.pricing
  add column if not exists label text,
  add column if not exists amount_cents integer,
  add column if not exists currency text not null default 'eur',
  add column if not exists interval text,
  add column if not exists active boolean not null default true,
  add column if not exists vat_inclusive boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

-- Seed every catalogue product (functions/_lib.ts PRICE_CATALOGUE) plus the
-- provider plans. Existing (admin-edited) rows are never overwritten.
insert into public.pricing (product_id, label, amount_cents, currency, interval, active, vat_inclusive) values
  ('stolen_tier_1',      'Stolen Gear — Local Radar (50km)',               199,  'eur', 'one_time', true, true),
  ('stolen_tier_2',      'Stolen Gear — Regional Alert (150km)',           499,  'eur', 'one_time', true, true),
  ('stolen_tier_3',      'Stolen Gear — National Red Alert',               999,  'eur', 'one_time', true, true),
  ('job_tier_1',         'Job Listing — Basic Site Listing',               99,   'eur', 'one_time', true, true),
  ('job_tier_2',         'Job Listing — Priority Trade Hiring',            299,  'eur', 'one_time', true, true),
  ('job_tier_3',         'Job Listing — Contractor Pro Blast',             599,  'eur', 'one_time', true, true),
  ('class_tier_1',       'Classified — Standard',                          99,   'eur', 'one_time', true, true),
  ('class_tier_2',       'Classified — Boosted Listing',                   299,  'eur', 'one_time', true, true),
  ('class_tier_3',       'Classified — Premium Showcase',                  499,  'eur', 'one_time', true, true),
  ('ad_tier_1',          'Single Feed Ad Campaign',                        2999, 'eur', 'one_time', true, true),
  ('ad_tier_2',          'National Contractor / Tool Blast',               7999, 'eur', 'one_time', true, true),
  ('bus_tier_2',         'Employer Pro Subscription',                      1999, 'eur', 'month',    true, true),
  ('bus_tier_3',         'Tool & Material Manufacturer Showcase',          4999, 'eur', 'month',    true, true),
  ('apprentice_sponsor', 'Apprentice Sponsor Tier Subscription',           2900, 'eur', 'month',    true, true),
  ('master_contractor',  'Master Contractor Tier Subscription',            7900, 'eur', 'month',    true, true),
  ('provider_public',    'Training Provider — Public Listing',             1999, 'eur', 'month',    true, true),
  ('provider_private',   'Training Provider — Private Listing',            4999, 'eur', 'month',    true, true)
on conflict (product_id) do nothing;

-- 3. App settings -------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (key, value) values
  ('registration_open', 'true'::jsonb),
  ('maintenance_banner', '""'::jsonb)
on conflict (key) do nothing;

-- 4. Admin audit log ----------------------------------------------------------
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_audit_log_created_at
  on public.admin_audit_log (created_at desc);

-- 5. Lock the new tables to the service role ----------------------------------
-- RLS on with NO anon/authenticated policies, and table grants revoked, so
-- clients cannot read pricing/settings/audit directly; the API mediates.
alter table public.pricing enable row level security;
alter table public.app_settings enable row level security;
alter table public.admin_audit_log enable row level security;
revoke all on public.pricing from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;
revoke all on public.admin_audit_log from anon, authenticated;
grant select, insert, update, delete on public.pricing to service_role;
grant select, insert, update, delete on public.app_settings to service_role;
grant select, insert, update, delete on public.admin_audit_log to service_role;

-- 6. Protect the new privileged profile columns from self-update --------------
-- Extends the §8 trigger function, preserving its existing logic exactly and
-- adding is_admin / is_suspended / provider_* (service role / direct SQL only).
create or replace function public.protect_privileged_profile_columns()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  -- Service role (webhook/admin) and direct SQL (postgres) may set these.
  if coalesce(auth.role(), '') in ('service_role', '') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.premium_tier := 'none';
    new.business_tier := 'standard';
    new.has_cif_badge := false;
    new.is_verified := false;
    new.followers_count := 0;
    new.is_admin := false;
    new.is_suspended := false;
    new.provider_plan := 'none';
    if new.provider_status = 'verified' then new.provider_status := 'pending_verification'; end if;
    new.provider_expires_at := null;
  else
    new.premium_tier := old.premium_tier;
    new.business_tier := old.business_tier;
    new.has_cif_badge := old.has_cif_badge;
    new.is_verified := old.is_verified;
    new.followers_count := old.followers_count;
    new.is_admin := old.is_admin;
    new.is_suspended := old.is_suspended;
    new.provider_plan := old.provider_plan;
    if old.provider_status = 'verified' then new.provider_status := 'verified';
    elsif new.provider_status = 'verified' then new.provider_status := old.provider_status; end if;
    new.provider_expires_at := old.provider_expires_at;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_privileged_profile_columns on public.profiles;
create trigger protect_privileged_profile_columns
  before insert or update on public.profiles
  for each row execute function public.protect_privileged_profile_columns();

notify pgrst, 'reload schema';

commit;
