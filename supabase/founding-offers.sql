-- Founding offers + promo codes (2027-01-01)
alter table public.profiles add column if not exists is_founding boolean not null default false;
alter table public.profiles add column if not exists founding_claimed_at timestamptz;
alter table public.profiles add column if not exists free_boost_used_at timestamptz;
create table if not exists public.promo_codes (
  code text primary key,
  percent_off int check (percent_off between 1 and 100),
  free_month boolean not null default false,
  max_uses int check (max_uses is null or max_uses > 0),
  uses int not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  code text not null, user_id uuid not null, session_id text unique,
  created_at timestamptz not null default now()
);
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
revoke all on public.promo_codes, public.promo_redemptions from anon, authenticated;
grant select, insert, update, delete on public.promo_codes, public.promo_redemptions to service_role;
insert into public.app_settings (key, value) values
  ('founding_enabled', 'true'::jsonb), ('founding_percent', '50'::jsonb),
  ('founding_months', '12'::jsonb), ('founding_places', '100'::jsonb),
  ('free_boost_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- Users cannot self-grant founding/free-boost.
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
  else
    new.premium_tier := old.premium_tier;
    new.business_tier := old.business_tier;
    new.has_cif_badge := old.has_cif_badge;
    new.is_verified := old.is_verified;
    new.followers_count := old.followers_count;
  end if;
  return new;
end;
$$;
notify pgrst, 'reload schema';
