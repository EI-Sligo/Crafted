-- Named subscription offer plans (2027-01-01). Founding is plan #1;
-- Declan can create similar plans. Only one auto_apply plan runs at checkout.
create table if not exists public.offer_plans (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  banner_text text not null default '',
  percent int not null default 50 check (percent between 1 and 90),
  months int not null default 12 check (months between 1 and 36),
  places int not null default 100 check (places >= 0),
  applies_to text[] not null default array['bus_tier_2','bus_tier_3','provider_public','provider_private'],
  enabled boolean not null default true,
  auto_apply boolean not null default false,
  is_founding boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.offer_claims (
  id uuid primary key default gen_random_uuid(),
  plan_slug text not null, user_id uuid not null, session_id text unique,
  created_at timestamptz not null default now(),
  unique (plan_slug, user_id)
);
alter table public.offer_plans enable row level security;
alter table public.offer_claims enable row level security;
revoke all on public.offer_plans, public.offer_claims from anon, authenticated;
grant select, insert, update, delete on public.offer_plans, public.offer_claims to service_role;
-- Seed founding from existing settings so nothing changes for users.
insert into public.offer_plans (slug,name,banner_text,percent,months,places,enabled,auto_apply,is_founding)
select 'founding','Founding Members','',
  coalesce((select (value)::int from public.app_settings where key='founding_percent'),50),
  coalesce((select (value)::int from public.app_settings where key='founding_months'),12),
  coalesce((select (value)::int from public.app_settings where key='founding_places'),100),
  coalesce((select (value)::boolean from public.app_settings where key='founding_enabled'),true),
  true,true
on conflict (slug) do nothing;
notify pgrst, 'reload schema';
