-- ============================================================================
-- CRAFTED IE — CONSOLIDATED FRESH-PROJECT SETUP
-- Project: Crafted IE (eu-west-1 / Ireland), ref kzsyvxarfgtycpphtvse
-- Source: EI-Sligo/Crafted, branch inclusive-trade-status, SUPABASE_SCHEMA.md
--         §2 master + §4 storage + §5/§12 auth trigger + §6 pricing tiers
--         + §8 security + §9 country + §10 CV + §11 infra + §12 status,
--         consolidated for a FRESH project with explicit GRANTs
--         (project was created with "Grant API access automatically" OFF).
-- Idempotent: safe to re-run. No seed/demo users, no secrets, no data drops.
-- Deprecated apprentice logbook table/view intentionally omitted (CV instead).
-- Run the WHOLE file once in Supabase Dashboard -> SQL Editor.
-- ============================================================================

begin;

-- ============================================================================
-- CRAFTED TRADENET IRELAND — COMPLETE MASTER SCHEMA
-- ============================================================================

-- 1. EXTENSIONS
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- 2. CUSTOM TYPES & ENUMS

-- Complete 40+ Irish trade specialisms, construction crafts, and apprenticeship pathways
do $$ begin
  create type public.trade_type as enum (
    -- Architecture & Construction
    'Carpentry & Joinery',
    'Plumbing',
    'Brick & Stonelaying',
    'Plastering & Drylining',
    'Painting & Decorating',
    'Stonecutting & Stonemasonry',
    'Roofing & Cladding',
    'Scaffolding',
    'Wood Manufacturing & Finishing',
    'Civil Engineering',
    'Geo-drilling',
    'Tiling',
    'Flooring',
    'Groundworks',
    'Landscaping',
    'General Operative',
    'Glazing',
    'Insulation & Retrofit',

    -- Electrical & Engineering
    'Electrician',
    'Electrical Instrumentation',
    'Industrial Electrical',
    'Instrumentation',
    'Electronic Security Systems',
    'Refrigeration & Air Conditioning',
    'Mechanical Automation and Maintenance Fitting (MAMF)',
    'Metal Fabrication & Welding',
    'Toolmaking',
    'Pipefitting',
    'Engineering Services Maintenance',
    'OEM Engineering',
    'Manufacturing Engineering',
    'Polymer Processing',

    -- Motor & Heavy Plant
    'Motor Mechanics',
    'Heavy Vehicle Mechanics',
    'Vehicle Body Repairs',
    'Agricultural Mechanics',
    'Construction Plant Fitting',

    -- Logistics, Utilities & Tech
    'Logistics Associate',
    'Network Engineer',
    'Cybersecurity',
    'Telecommunications Field Technician',
    'Arboriculture',
    'Butchery',
    'Chef de Partie',
    'Hairdressing',

    -- Common Trade Aliases & Apprenticeship Phases
    'Plumber',
    'HVAC & Refrigeration',
    'Bricklayer & Mason',
    'Welder & Fabricator',
    'Plasterer & Dryliner',
    'Roofer',
    'Painter & Decorator',
    'Carpenter',
    'Apprentice (Phase 1-3)',
    'Apprentice (Phase 4-7)',
    'General Contractor'
  );
exception
  when duplicate_object then null;
end $$;

-- Account classification
do $$ begin
  create type public.account_type as enum ('individual', 'business');
exception when duplicate_object then null; end $$;

-- Job board hire classification
do $$ begin
  create type public.job_type as enum ('Apprentice', 'Qualified Hire', 'Subcontract', 'Experienced Hire', 'Labourer / General Operative');
exception when duplicate_object then null; end $$;

-- Marketplace category
do $$ begin
  create type public.marketplace_category as enum (
    'Tools',
    'Power Tools',
    'Vans & Vehicles',
    'Materials',
    'Safety Gear',
    'Plant & Machinery'
  );
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 3. CORE APPLICATION TABLES
-- ----------------------------------------------------------------------------

-- A. PROFILES (Extends auth.users with verified trade credentials & skills)
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  name text not null,
  handle text unique not null,
  trade public.trade_type not null default 'General Contractor',
  account_type public.account_type default 'individual',
  business_category text check (business_category in ('contractor_employer', 'tool_manufacturer', 'material_supplier', null)),
  business_tier text check (business_tier in ('standard', 'employer_pro', 'manufacturer_showcase', null)) default 'standard',
  has_safe_pass boolean default false,
  safe_pass_expiry text,
  is_apprentice boolean default false,
  solas_id text, -- Apprentice National Registration ID (e.g. APP-IE-849201)
  apprentice_phase text,
  years_experience integer default 0,
  avatar_url text default null, -- Defaults to null so new users choose their own avatar
  bio text default '',
  phone text default '', -- Defaults to blank so users enter their own phone
  email text default '',
  cv_link text,
  town text not null default 'Dublin City',
  county text not null default 'Dublin',
  country text default 'Ireland',
  country_code text default 'IE',
  latitude double precision not null default 53.3498,
  longitude double precision not null default -6.2603,
  has_cif_badge boolean default false,
  premium_tier text check (premium_tier in ('none', 'apprentice_sponsor', 'master_contractor', null)) default 'none',
  followers_count integer default 0,
  following_user_ids text[] default '{}'::text[],
  saved_posts text[] default '{}'::text[],
  portfolio jsonb default '[]'::jsonb,
  work_history jsonb default '[]'::jsonb,
  skills jsonb default '[]'::jsonb,
  is_verified boolean default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- B. SUBSCRIPTION TIERS (Stripe pricing & membership tiers)
create table if not exists public.subscription_tiers (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  tier_code text unique,
  price_euros numeric(10, 2) not null,
  duration_days integer not null,
  features jsonb default '[]'::jsonb,
  is_popular boolean default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- C. CERTIFICATIONS (Safe Pass, F-Gas, City & Guilds credentials)
create table if not exists public.certifications (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  cert_type text not null,
  issued_date date not null,
  expiry_date date not null,
  verification_code text unique not null,
  verified_by text default 'Self-declared',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- D. SKILL ENDORSEMENTS (Peer endorsement records)
create table if not exists public.skill_endorsements (
  id uuid default uuid_generate_v4() primary key,
  target_user_id uuid references public.profiles(id) on delete cascade not null,
  skill text not null,
  endorser_user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint unique_skill_endorsement unique (target_user_id, skill, endorser_user_id)
);

-- E. CUSTOM SITE GROUPS (Private subbie crews, e.g. "Intel Leixlip Fab 34 Crew")
create table if not exists public.custom_groups (
  id uuid default uuid_generate_v4() primary key,
  creator_id uuid references public.profiles(id) on delete cascade not null,
  name text not null,
  description text,
  member_user_ids uuid[] default '{}'::uuid[],
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- F. POSTS (Community trade feed, technical queries, tool discussions)
create table if not exists public.posts (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  trade_tag public.trade_type not null default 'Electrician',
  media_type text check (media_type in ('image', 'video', 'none')) default 'none',
  media_urls text[] default '{}'::text[],
  video_duration_seconds numeric(5, 2),
  likes_count integer default 0,
  views_count integer default 1,
  comments_count integer default 0,
  town text not null default 'Dublin City',
  county text not null default 'Dublin',
  latitude double precision not null default 53.3498,
  longitude double precision not null default -6.2603,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- G. POST COMMENTS
create table if not exists public.post_comments (
  id uuid default uuid_generate_v4() primary key,
  post_id uuid references public.posts(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- H. POST LIKES (Idempotent like tracking)
create table if not exists public.post_likes (
  id uuid default uuid_generate_v4() primary key,
  post_id uuid references public.posts(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint unique_post_like unique (post_id, user_id)
);

-- I. JOBS (Trade employment, apprentice indentures, subcontracts)
create table if not exists public.jobs (
  id uuid default uuid_generate_v4() primary key,
  employer_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  job_type public.job_type not null default 'Experienced Hire',
  trade public.trade_type not null default 'General Contractor',
  target_apprentice_phase text,
  description text not null,
  rate_text text not null,
  rate_type text check (rate_type in ('hourly', 'daily', 'fixed', 'price_work')) default 'hourly',
  rate_amount numeric(10, 2),
  duration text default 'Immediate - 6 Months',
  has_safe_pass_required boolean default false,
  town text not null default 'Dublin City',
  county text not null default 'Dublin',
  latitude double precision not null default 53.3498,
  longitude double precision not null default -6.2603,
  tier text check (tier in ('basic', 'priority', 'contractor_pro')) default 'basic',
  is_featured boolean default false,
  applications_count integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- J. MARKETPLACE (Trade tools, test gear, vans, materials)
create table if not exists public.marketplace_items (
  id uuid default uuid_generate_v4() primary key,
  seller_id uuid references public.profiles(id) on delete cascade not null,
  title text not null,
  category public.marketplace_category not null default 'Tools',
  price_euros numeric(10, 2) not null,
  description text not null,
  condition text not null default 'Good Working Order',
  images text[] default '{}'::text[],
  town text not null default 'Dublin City',
  county text not null default 'Dublin',
  latitude double precision not null default 53.3498,
  longitude double precision not null default -6.2603,
  tier text check (tier in ('standard', 'featured', 'premium')) default 'standard',
  is_boosted boolean default false,
  is_sold boolean default false,
  boost_expires_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- J2. COURSES (Training provider course listings)
create table if not exists public.courses (
  id uuid default uuid_generate_v4() primary key,
  provider_id uuid references public.profiles(id) on delete cascade not null,
  provider_name text not null,
  provider_avatar text default '',
  provider_type text default 'Training Provider',
  title text not null,
  category text not null default 'Up-skilling & Certification',
  description text not null,
  duration_text text not null default '2 Days',
  cost_text text not null default '€250',
  cost_amount numeric(10, 2) default 250,
  town text not null default 'Dublin City',
  county text not null default 'Dublin',
  latitude double precision not null default 53.3498,
  longitude double precision not null default -6.2603,
  start_date text not null default '2026-12-01',
  contact_email text not null,
  contact_phone text not null,
  is_free boolean default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- K. STOLEN GEAR RADAR (Red alert broadcast for stolen tools and vans)
create table if not exists public.stolen_gear_alerts (
  id uuid default uuid_generate_v4() primary key,
  reporter_id uuid references public.profiles(id) on delete cascade not null,
  reporter_phone text default '',
  reporter_trade public.trade_type default 'General Contractor',
  item_title text not null,
  item_description text not null,
  serial_numbers text,
  distinguishing_marks text,
  theft_location_town text not null default 'Dublin City',
  theft_location_county text not null default 'Dublin',
  county text not null default 'Dublin',
  latitude double precision not null default 53.3498,
  longitude double precision not null default -6.2603,
  date_stolen date not null,
  images text[] default '{}'::text[],
  tier text check (tier in ('local', 'county', 'nationwide')) default 'local',
  urgency text check (urgency in ('CRITICAL', 'HIGH', 'MEDIUM')) default 'CRITICAL',
  status text check (status in ('ACTIVE_ALERT', 'RECOVERED', 'INVESTIGATING')) default 'ACTIVE_ALERT',
  sightings_count integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- L. CONVERSATIONS & DIRECT MESSAGES
create table if not exists public.conversations (
  id uuid default uuid_generate_v4() primary key,
  participant_ids uuid[] not null,
  last_message_text text,
  last_message_time timestamp with time zone default timezone('utc'::text, now()),
  unread_count integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.messages (
  id uuid default uuid_generate_v4() primary key,
  conversation_id uuid references public.conversations(id) on delete cascade not null,
  sender_id uuid references public.profiles(id) on delete cascade not null,
  recipient_id uuid references public.profiles(id) on delete cascade not null,
  text text not null,
  attached_tool_name text,
  attached_job_title text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- (Deprecated apprentice logbook intentionally omitted on this fresh project:
--  the app uses CV/portfolio instead — schema §10.)

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLICIES (IDEMPOTENT)
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.subscription_tiers enable row level security;
alter table public.certifications enable row level security;
alter table public.skill_endorsements enable row level security;
alter table public.custom_groups enable row level security;
alter table public.posts enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.jobs enable row level security;
alter table public.marketplace_items enable row level security;
alter table public.stolen_gear_alerts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.courses enable row level security;

-- Courses
drop policy if exists "Public read courses" on public.courses;
create policy "Public read courses" on public.courses for select using (true);
drop policy if exists "Providers insert courses" on public.courses;
create policy "Providers insert courses" on public.courses for insert with check (auth.uid() = provider_id);
drop policy if exists "Providers update courses" on public.courses;
create policy "Providers update courses" on public.courses for update using (auth.uid() = provider_id) with check (auth.uid() = provider_id);
drop policy if exists "Providers delete courses" on public.courses;
create policy "Providers delete courses" on public.courses for delete using (auth.uid() = provider_id);

-- Profiles: the base table is owner-only (it holds phone/email/SOLAS ID/
-- precise coordinates). Other users read the public_profiles view (section 8),
-- which excludes private columns. Privileged columns (premium_tier,
-- business_tier, has_cif_badge, is_verified, followers_count) are protected
-- by the trigger in section 8 and set only server-side.
drop policy if exists "Public read profiles" on public.profiles;
drop policy if exists "Owners manage profiles" on public.profiles;
drop policy if exists "Owners read own profile" on public.profiles;
create policy "Owners read own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "Owners insert own profile" on public.profiles;
create policy "Owners insert own profile" on public.profiles for insert with check (auth.uid() = id);
drop policy if exists "Owners update own profile" on public.profiles;
create policy "Owners update own profile" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "Owners delete own profile" on public.profiles;
create policy "Owners delete own profile" on public.profiles for delete using (auth.uid() = id);

-- Subscription Tiers
drop policy if exists "Public read tiers" on public.subscription_tiers;
create policy "Public read tiers" on public.subscription_tiers for select using (true);

-- Certifications
drop policy if exists "Public read certs" on public.certifications;
drop policy if exists "Owners read certs" on public.certifications;
create policy "Owners read certs" on public.certifications for select using (auth.uid() = user_id);
drop policy if exists "Owners manage certs" on public.certifications;
create policy "Owners manage certs" on public.certifications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Skill Endorsements
drop policy if exists "Public read endorsements" on public.skill_endorsements;
create policy "Public read endorsements" on public.skill_endorsements for select using (true);
drop policy if exists "Peers endorse skills" on public.skill_endorsements;
create policy "Peers endorse skills" on public.skill_endorsements for insert with check (auth.uid() = endorser_user_id);
drop policy if exists "Peers withdraw endorsement" on public.skill_endorsements;
create policy "Peers withdraw endorsement" on public.skill_endorsements for delete using (auth.uid() = endorser_user_id);

-- Custom Groups
drop policy if exists "Group creators manage" on public.custom_groups;
create policy "Group creators manage" on public.custom_groups for all using (auth.uid() = creator_id);
drop policy if exists "Group members read" on public.custom_groups;
create policy "Group members read" on public.custom_groups for select using (auth.uid() = any(member_user_ids));

-- Posts
drop policy if exists "Public read posts" on public.posts;
create policy "Public read posts" on public.posts for select using (true);
drop policy if exists "Authors insert posts" on public.posts;
create policy "Authors insert posts" on public.posts for insert with check (auth.uid() = user_id);
drop policy if exists "Authors update posts" on public.posts;
create policy "Authors update posts" on public.posts for update using (auth.uid() = user_id);
drop policy if exists "Authors delete posts" on public.posts;
create policy "Authors delete posts" on public.posts for delete using (auth.uid() = user_id);

-- Comments
drop policy if exists "Public read comments" on public.post_comments;
create policy "Public read comments" on public.post_comments for select using (true);
drop policy if exists "Authenticated insert comments" on public.post_comments;
create policy "Authenticated insert comments" on public.post_comments for insert with check (auth.uid() = user_id);
drop policy if exists "Author update comments" on public.post_comments;
create policy "Author update comments" on public.post_comments for update using (auth.uid() = user_id);
drop policy if exists "Author delete comments" on public.post_comments;
create policy "Author delete comments" on public.post_comments for delete using (auth.uid() = user_id);

-- Likes
drop policy if exists "Public read likes" on public.post_likes;
create policy "Public read likes" on public.post_likes for select using (true);
drop policy if exists "User manage likes" on public.post_likes;
create policy "User manage likes" on public.post_likes for all using (auth.uid() = user_id);

-- Jobs
drop policy if exists "Public read jobs" on public.jobs;
create policy "Public read jobs" on public.jobs for select using (true);
drop policy if exists "Employers insert jobs" on public.jobs;
create policy "Employers insert jobs" on public.jobs for insert with check (auth.uid() = employer_id);
drop policy if exists "Employers update jobs" on public.jobs;
create policy "Employers update jobs" on public.jobs for update using (auth.uid() = employer_id);
drop policy if exists "Employers delete jobs" on public.jobs;
create policy "Employers delete jobs" on public.jobs for delete using (auth.uid() = employer_id);

-- Marketplace
drop policy if exists "Public read marketplace" on public.marketplace_items;
create policy "Public read marketplace" on public.marketplace_items for select using (true);
drop policy if exists "Sellers insert items" on public.marketplace_items;
create policy "Sellers insert items" on public.marketplace_items for insert with check (auth.uid() = seller_id);
drop policy if exists "Sellers update items" on public.marketplace_items;
create policy "Sellers update items" on public.marketplace_items for update using (auth.uid() = seller_id);
drop policy if exists "Sellers delete items" on public.marketplace_items;
create policy "Sellers delete items" on public.marketplace_items for delete using (auth.uid() = seller_id);

-- Stolen Gear Alerts
drop policy if exists "Public read stolen alerts" on public.stolen_gear_alerts;
create policy "Public read stolen alerts" on public.stolen_gear_alerts for select using (true);
drop policy if exists "Reporters insert stolen alerts" on public.stolen_gear_alerts;
create policy "Reporters insert stolen alerts" on public.stolen_gear_alerts for insert with check (auth.uid() = reporter_id);
drop policy if exists "Reporters update stolen alerts" on public.stolen_gear_alerts;
create policy "Reporters update stolen alerts" on public.stolen_gear_alerts for update using (auth.uid() = reporter_id);

-- Conversations & Messages
drop policy if exists "Reporters delete stolen alerts" on public.stolen_gear_alerts;
create policy "Reporters delete stolen alerts" on public.stolen_gear_alerts for delete using (auth.uid() = reporter_id);
drop policy if exists "Participants view conversations" on public.conversations;
create policy "Participants view conversations" on public.conversations for select using (auth.uid() = any(participant_ids));
drop policy if exists "Participants update conversations" on public.conversations;
create policy "Participants update conversations" on public.conversations for update using (auth.uid() = any(participant_ids));
drop policy if exists "Participants insert conversations" on public.conversations;
create policy "Participants insert conversations" on public.conversations for insert with check (auth.uid() = any(participant_ids));

drop policy if exists "Participants read messages" on public.messages;
create policy "Participants read messages" on public.messages for select using (
  exists (
    select 1 from public.conversations
    where conversations.id = messages.conversation_id
    and auth.uid() = any(conversations.participant_ids)
  )
);
drop policy if exists "Senders insert messages" on public.messages;
create policy "Senders insert messages" on public.messages for insert with check (auth.uid() = sender_id);

-- Apprentice Logbooks

-- ===== §8 SECURITY HARDENING =====
-- 1. Public/private profile split -------------------------------------------
drop policy if exists "Public read profiles" on public.profiles;
drop policy if exists "Owners manage profiles" on public.profiles;
drop policy if exists "Owners read own profile" on public.profiles;
create policy "Owners read own profile" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "Owners insert own profile" on public.profiles;
create policy "Owners insert own profile" on public.profiles
  for insert with check (auth.uid() = id);
drop policy if exists "Owners update own profile" on public.profiles;
create policy "Owners update own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "Owners delete own profile" on public.profiles;
create policy "Owners delete own profile" on public.profiles
  for delete using (auth.uid() = id);

create or replace view public.public_profiles as
select
  id, name, handle, trade, account_type, business_category, business_tier,
  has_safe_pass, safe_pass_expiry, is_apprentice, apprentice_phase,
  years_experience, avatar_url, bio, town, county, country, country_code,
  round(latitude::numeric, 2)::double precision as latitude,
  round(longitude::numeric, 2)::double precision as longitude,
  has_cif_badge, premium_tier, followers_count, following_user_ids,
  portfolio, work_history, skills, is_verified, created_at
from public.profiles;
-- The view runs with the view owner's rights (security_invoker = off, the
-- default), so it can read past the owner-only table policy while exposing
-- only the safe columns above.
grant select on public.public_profiles to anon, authenticated;

-- 2. Privileged profile columns: service-role only --------------------------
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
drop trigger if exists protect_privileged_profile_columns on public.profiles;
create trigger protect_privileged_profile_columns
  before insert or update on public.profiles
  for each row execute function public.protect_privileged_profile_columns();

-- 3. Paid placement flags: service-role only --------------------------------
create or replace function public.protect_paid_placement_flags()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then
    return new;
  end if;
  if tg_table_name = 'marketplace_items' then
    if tg_op = 'INSERT' then
      new.is_boosted := false;
      new.boost_expires_at := null;
      if new.tier in ('boosted', 'premium') then new.tier := 'standard'; end if;
    else
      new.is_boosted := old.is_boosted;
      new.boost_expires_at := old.boost_expires_at;
      new.tier := old.tier;
    end if;
  elsif tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      new.is_featured := false;
    else
      new.is_featured := old.is_featured;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_paid_placement_flags on public.marketplace_items;
create trigger protect_paid_placement_flags
  before insert or update on public.marketplace_items
  for each row execute function public.protect_paid_placement_flags();
drop trigger if exists protect_paid_placement_flags on public.jobs;
create trigger protect_paid_placement_flags
  before insert or update on public.jobs
  for each row execute function public.protect_paid_placement_flags();

-- 4. Owner-scoped storage writes: see STORAGE section below.

-- 5. Stripe entitlements (webhook-written only) ------------------------------
alter table public.profiles add column if not exists stripe_customer_id text;

create table if not exists public.stripe_entitlements (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  product_id text not null,
  item_id text,
  status text not null default 'active',
  stripe_customer_id text,
  stripe_subscription_id text unique,
  stripe_checkout_session_id text unique,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);
alter table public.stripe_entitlements enable row level security;
drop policy if exists "Owners read own entitlements" on public.stripe_entitlements;
create policy "Owners read own entitlements" on public.stripe_entitlements
  for select using (auth.uid() = user_id);
-- No insert/update/delete policies: only the service role (webhook) writes.

-- ===== §9 COUNTRY CODE =====
alter table public.profiles add column if not exists country_code text default 'IE';
update public.profiles set country_code='IE' where country_code is null;

-- ===== §10 CV & PORTFOLIO =====
-- (New trade enum values are in the initial enum above.)

-- CV / portfolio columns on profiles
alter table public.profiles
  add column if not exists headline text,
  add column if not exists secondary_trades text[] default '{}'::text[],
  add column if not exists availability text default 'not_specified'
    check (availability in ('looking_for_work','available_for_nixers','not_available','not_specified')),
  add column if not exists contact_preferences jsonb
    default '{"allowMessages":true,"showPhone":false,"showEmail":false}'::jsonb,
  add column if not exists cv_skills text[] default '{}'::text[],
  add column if not exists credential_records jsonb default '[]'::jsonb,
  add column if not exists apprentice_employer text,
  add column if not exists apprentice_hours integer,
  add column if not exists cv_link text;

-- Jobs can require any credential-catalogue ids, not just Safe Pass
alter table public.jobs
  add column if not exists required_credential_ids text[] default '{}'::text[];
update public.jobs
  set required_credential_ids = array['site_safety']
  where has_safe_pass_required and (required_credential_ids is null or required_credential_ids = '{}');

-- Public CV view: CV fields are public; phone, email and solas_id never are.
-- Contact details are only shared in-app when the owner opts in via
-- contact_preferences (enforced client-side; the view never exposes them).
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
  cv_skills, credential_records, apprentice_employer, apprentice_hours, cv_link
from public.profiles;
grant select on public.public_profiles to anon, authenticated;

-- ===== §11 INFRASTRUCTURE (push tokens, indexes; media bucket below) =====
create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'web',
  updated_at timestamptz not null default now()
);
alter table public.push_tokens enable row level security;
-- No client policies: tokens are written/read only by the API (service role).

create index if not exists idx_posts_created_at on public.posts (created_at desc);
create index if not exists idx_jobs_created_at on public.jobs (created_at desc);
create index if not exists idx_marketplace_created_at on public.marketplace_items (created_at desc);
create index if not exists idx_courses_created_at on public.courses (created_at desc);
create index if not exists idx_stolen_created_at on public.stolen_gear_alerts (created_at desc);
create index if not exists idx_messages_conversation_created on public.messages (conversation_id, created_at desc);
create index if not exists idx_profiles_trade on public.profiles (trade);


-- ===== §12 INCLUSIVE TRADE STATUS =====
-- Inclusive status + CV trust fields
alter table public.profiles
  add column if not exists trade_status text
    check (trade_status in (
      'apprentice','qualified_tradesperson','experienced_tradesperson',
      'self_taught_handyman','labourer_general_operative',
      'retired_tradesperson','employer_business'
    )),
  add column if not exists trained_via text,
  add column if not exists testimonials jsonb default '[]'::jsonb;

-- Backfill existing users. The old UI forced non-apprentices to display as
-- qualified, so do not preserve that claim without formal-registration
-- evidence; experience-based statuses are editable in one tap.
update public.profiles
set trade_status = case
  when account_type = 'business' or business_category is not null then 'employer_business'
  when is_apprentice or apprentice_phase is not null then 'apprentice'
  when trade::text = 'General Operative' then 'labourer_general_operative'
  when solas_id is not null
    or credential_records @> '[{"credentialId":"apprenticeship_authority"}]'::jsonb
    or credential_records @> '[{"credentialId":"electrical_registration"}]'::jsonb
    or credential_records @> '[{"credentialId":"gas_registration"}]'::jsonb
    or credential_records @> '[{"credentialId":"f_gas"}]'::jsonb
    then 'qualified_tradesperson'
  when coalesce(years_experience, 0) >= 2 then 'experienced_tradesperson'
  else 'self_taught_handyman'
end
where trade_status is null;

update public.profiles set is_apprentice = (trade_status = 'apprentice');

-- Jobs: experienced and labourer/general-operative roles alongside existing types.
-- Default is open (no required tickets) in the app; employers add only
-- tickets genuinely required for the work.

-- Public view: status/CV trust fields are public; phone, email and
-- solas_id never are.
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
  cv_skills, credential_records, apprentice_employer, apprentice_hours, cv_link,
  trade_status, trained_via, testimonials
from public.profiles;
grant select on public.public_profiles to anon, authenticated;

-- ============================================================================
-- STORAGE BUCKETS + POLICIES (schema §4 + §11 media bucket)
-- Public buckets (public URLs); writes scoped to <bucket>/<auth.uid()>/...
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',     'avatars',     true, 15728640, array['image/jpeg','image/png','image/webp','image/gif']),
  ('portfolio',   'portfolio',   true, 15728640, array['image/jpeg','image/png','image/webp','image/gif']),
  ('posts',       'posts',       true, 15728640, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','video/webm']),
  ('marketplace', 'marketplace', true, 15728640, array['image/jpeg','image/png','image/webp','image/gif']),
  ('stolen_gear', 'stolen_gear', true, 15728640, array['image/jpeg','image/png','image/webp','image/gif']),
  ('media',       'media',       true, 15728640, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/quicktime','video/webm'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public read avatars" on storage.objects;
create policy "Public read avatars" on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists "Users upload own avatars" on storage.objects;
create policy "Users upload own avatars" on storage.objects for insert
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update own avatars" on storage.objects;
create policy "Users update own avatars" on storage.objects for update
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete own avatars" on storage.objects;
create policy "Users delete own avatars" on storage.objects for delete
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Public read portfolio" on storage.objects;
create policy "Public read portfolio" on storage.objects for select using (bucket_id = 'portfolio');
drop policy if exists "Users upload own portfolio" on storage.objects;
create policy "Users upload own portfolio" on storage.objects for insert
  with check (bucket_id = 'portfolio' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update own portfolio" on storage.objects;
create policy "Users update own portfolio" on storage.objects for update
  using (bucket_id = 'portfolio' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'portfolio' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete own portfolio" on storage.objects;
create policy "Users delete own portfolio" on storage.objects for delete
  using (bucket_id = 'portfolio' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Public read posts" on storage.objects;
create policy "Public read posts" on storage.objects for select using (bucket_id = 'posts');
drop policy if exists "Users upload own posts" on storage.objects;
create policy "Users upload own posts" on storage.objects for insert
  with check (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update own posts" on storage.objects;
create policy "Users update own posts" on storage.objects for update
  using (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete own posts" on storage.objects;
create policy "Users delete own posts" on storage.objects for delete
  using (bucket_id = 'posts' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Public read marketplace" on storage.objects;
create policy "Public read marketplace" on storage.objects for select using (bucket_id = 'marketplace');
drop policy if exists "Users upload own marketplace" on storage.objects;
create policy "Users upload own marketplace" on storage.objects for insert
  with check (bucket_id = 'marketplace' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update own marketplace" on storage.objects;
create policy "Users update own marketplace" on storage.objects for update
  using (bucket_id = 'marketplace' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'marketplace' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete own marketplace" on storage.objects;
create policy "Users delete own marketplace" on storage.objects for delete
  using (bucket_id = 'marketplace' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Public read stolen_gear" on storage.objects;
create policy "Public read stolen_gear" on storage.objects for select using (bucket_id = 'stolen_gear');
drop policy if exists "Users upload own stolen_gear" on storage.objects;
create policy "Users upload own stolen_gear" on storage.objects for insert
  with check (bucket_id = 'stolen_gear' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update own stolen_gear" on storage.objects;
create policy "Users update own stolen_gear" on storage.objects for update
  using (bucket_id = 'stolen_gear' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'stolen_gear' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete own stolen_gear" on storage.objects;
create policy "Users delete own stolen_gear" on storage.objects for delete
  using (bucket_id = 'stolen_gear' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Public read media" on storage.objects;
create policy "Public read media" on storage.objects for select using (bucket_id = 'media');
drop policy if exists "Users upload own media" on storage.objects;
create policy "Users upload own media" on storage.objects for insert
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users update own media" on storage.objects;
create policy "Users update own media" on storage.objects for update
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Users delete own media" on storage.objects;
create policy "Users delete own media" on storage.objects for delete
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);


-- ===== AUTH TRIGGER (final §12 version) =====
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_trade text;
  v_name text;
  v_status text;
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
    coalesce(new.raw_user_meta_data ->> 'town', 'Dublin City'),
    coalesce(new.raw_user_meta_data ->> 'county', 'Dublin'),
    coalesce((new.raw_user_meta_data ->> 'latitude')::double precision, 53.3498),
    coalesce((new.raw_user_meta_data ->> 'longitude')::double precision, -6.2603),
    false,
    v_status = 'apprentice',
    null,
    case when v_status = 'apprentice' then new.raw_user_meta_data ->> 'apprenticePhase' else null end,
    coalesce((new.raw_user_meta_data ->> 'yearsExperience')::integer, 0),
    '{}'::text[], 0, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
    v_status,
    nullif(new.raw_user_meta_data ->> 'trainedVia', ''),
    '[]'::jsonb,
    case when new.raw_user_meta_data ->> 'countryCode' = 'GB' then 'GB' else 'IE' end
  )
  on conflict (id) do update set
    email = excluded.email,
    updated_at = timezone('utc'::text, now());

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ===== PRICING TIERS (config seed, no users) =====
insert into public.subscription_tiers (name, tier_code, price_euros, duration_days, features, is_popular)
values
  (
    'Apprentice Sponsor Tier',
    'tier_sponsor',
    4.99,
    30,
    '["Gold Sponsor checkmark", "Free boosts on tool sales", "Direct apprentice Q&A access"]'::jsonb,
    false
  ),
  (
    'Master Contractor Pro',
    'tier_master',
    19.99,
    30,
    '["Featured Contractor badge in Feed", "Unlimited Priority Job Listings", "Direct trade apprentice applicant dispatch"]'::jsonb,
    true
  ),
  (
    'Tool & Material Manufacturer Showcase',
    'tier_manufacturer',
    49.99,
    30,
    '["Verified Manufacturer badge", "Pinned product showcase in Marketplace", "Direct lead generation from site crews"]'::jsonb,
    false
  ),
  (
    'Stolen Tool Radar Blast (150km)',
    'tier_stolen_regional',
    4.99,
    5,
    '["150km regional broadcast", "High-priority red alert ticker", "Scrap yard notification push"]'::jsonb,
    false
  )
on conflict (tier_code) do update set
  price_euros = excluded.price_euros,
  features = excluded.features;

-- ============================================================================
-- EXPLICIT API GRANTS (auto-grant was OFF at project creation)
-- RLS still applies on top of these table privileges.
-- ============================================================================
grant usage on schema public to anon, authenticated, service_role;

-- Start from a known state for API roles (service_role bypasses RLS anyway).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- Public-read content; writes for signed-in users (RLS restricts to owner).
grant select on public.subscription_tiers, public.posts, public.post_comments,
  public.post_likes, public.jobs, public.marketplace_items, public.courses,
  public.stolen_gear_alerts, public.skill_endorsements, public.public_profiles
  to anon, authenticated;
grant insert, update, delete on public.posts, public.post_comments,
  public.post_likes, public.jobs, public.marketplace_items, public.courses,
  public.stolen_gear_alerts, public.skill_endorsements
  to authenticated;

-- Owner/participant-only tables: signed-in only.
grant select, insert, update, delete on public.profiles, public.certifications,
  public.custom_groups, public.conversations, public.messages
  to authenticated;

-- Webhook/API-written tables: clients may only read their own entitlements;
-- push_tokens has no client access at all.
grant select on public.stripe_entitlements to authenticated;

-- Server-side (Stripe webhook, push API, account deletion).
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Trigger/helper functions are not API-callable.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.protect_privileged_profile_columns() from public, anon, authenticated;
revoke execute on function public.protect_paid_placement_flags() from public, anon, authenticated;

-- Future tables created by postgres in public: no automatic API access.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  grant all on tables to service_role;

-- ===== §13 DRAFT-UNTIL-PAID (jobs & classifieds) =====

alter table public.jobs
  add column if not exists status text not null default 'active'
  check (status in ('draft', 'active'));
alter table public.marketplace_items
  add column if not exists status text not null default 'active'
  check (status in ('draft', 'active'));

drop policy if exists "Public read jobs" on public.jobs;
create policy "Public read jobs" on public.jobs
  for select using (status = 'active' or auth.uid() = employer_id);

drop policy if exists "Public read marketplace" on public.marketplace_items;
create policy "Public read marketplace" on public.marketplace_items
  for select using (status = 'active' or auth.uid() = seller_id);

-- Extend paid-placement protection: clients cannot self-activate.
create or replace function public.protect_paid_placement_flags()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then
    return new;
  end if;
  if tg_table_name = 'marketplace_items' then
    if tg_op = 'INSERT' then
      new.is_boosted := false;
      new.boost_expires_at := null;
      new.status := 'draft';
      if new.tier in ('boosted', 'premium') then new.tier := 'standard'; end if;
    else
      new.is_boosted := old.is_boosted;
      new.boost_expires_at := old.boost_expires_at;
      new.tier := old.tier;
      new.status := old.status;
    end if;
  elsif tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      new.is_featured := false;
      new.status := 'draft';
    else
      new.is_featured := old.is_featured;
      new.status := old.status;
    end if;
  end if;
  return new;
end;
$$;


-- ===== §14 TEST-BUG FIXES (employer_company + signup trigger) =====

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

-- ============================================================================
-- VERIFICATION (read-only; run after the commit above if you want a report)
-- ============================================================================
-- select tablename, rowsecurity from pg_tables where schemaname='public' order by 1;
-- select id, public from storage.buckets order by 1;
-- select count(*) as public_profiles_columns from information_schema.columns
--   where table_schema='public' and table_name='public_profiles';

-- ===== §15 EDIT OWN LISTINGS (see supabase/edit-listings.sql) =====
-- Edit-own-listings hardening (idempotent).
-- Owners may edit their own jobs / marketplace classifieds / feed posts
-- (owner-update RLS policies already exist). This migration makes sure an
-- edit can never change paid placement or ownership:
--   * jobs: status, tier, is_featured, applications_count, employer_id
--     are preserved on client updates (tier/counters/owner were not
--     previously protected; status/is_featured already were).
--   * marketplace_items: status, tier, is_boosted, boost_expires_at,
--     seller_id preserved (seller_id newly protected).
--   * posts: user_id and like/view/comment counters preserved.
--   * RLS update policies gain WITH CHECK so ownership cannot be
--     reassigned to another user.
-- Only the service role (Stripe webhook) can change paid fields.
begin;

-- 1. Extend paid-placement protection ---------------------------------------
create or replace function public.protect_paid_placement_flags()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then
    return new;
  end if;
  if tg_table_name = 'marketplace_items' then
    if tg_op = 'INSERT' then
      new.is_boosted := false;
      new.boost_expires_at := null;
      new.status := 'draft';
      if new.tier in ('boosted', 'premium', 'featured') then new.tier := 'standard'; end if;
    else
      new.is_boosted := old.is_boosted;
      new.boost_expires_at := old.boost_expires_at;
      new.tier := old.tier;
      new.status := old.status;
      new.seller_id := old.seller_id;
      new.created_at := old.created_at;
    end if;
  elsif tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      new.is_featured := false;
      new.status := 'draft';
      new.applications_count := 0;
    else
      new.is_featured := old.is_featured;
      new.status := old.status;
      new.tier := old.tier;
      new.applications_count := old.applications_count;
      new.employer_id := old.employer_id;
      new.created_at := old.created_at;
    end if;
  elsif tg_table_name = 'posts' then
    if tg_op = 'UPDATE' then
      new.user_id := old.user_id;
      new.likes_count := old.likes_count;
      new.views_count := old.views_count;
      new.comments_count := old.comments_count;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_paid_placement_flags on public.marketplace_items;
create trigger protect_paid_placement_flags
  before insert or update on public.marketplace_items
  for each row execute function public.protect_paid_placement_flags();
drop trigger if exists protect_paid_placement_flags on public.jobs;
create trigger protect_paid_placement_flags
  before insert or update on public.jobs
  for each row execute function public.protect_paid_placement_flags();
drop trigger if exists protect_paid_placement_flags on public.posts;
create trigger protect_paid_placement_flags
  before update on public.posts
  for each row execute function public.protect_paid_placement_flags();

-- 2. Owner-update RLS with WITH CHECK (no ownership reassignment) -----------
drop policy if exists "Employers update jobs" on public.jobs;
create policy "Employers update jobs" on public.jobs
  for update using (auth.uid() = employer_id)
  with check (auth.uid() = employer_id);

drop policy if exists "Sellers update items" on public.marketplace_items;
create policy "Sellers update items" on public.marketplace_items
  for update using (auth.uid() = seller_id)
  with check (auth.uid() = seller_id);

drop policy if exists "Authors update posts" on public.posts;
create policy "Authors update posts" on public.posts
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

commit;

-- ===== §16 COURSES FUNDING (see supabase/courses-funding.sql) =====
-- Courses funding build-out (idempotent).
-- Providers (SOLAS, ATU, ETBs, private trainers…) list courses that are
-- free, part-funded (learner pays cost_amount after funding), or paid.
-- Listing a course is free; enrolment/payment happens with the provider
-- via enrol_url, never through Crafted checkout.
begin;

alter table public.courses
  add column if not exists funding_type text
    check (funding_type in ('free', 'part_funded', 'paid')),
  add column if not exists is_online boolean not null default false,
  add column if not exists enrol_url text;

-- Backfill from the legacy is_free flag.
update public.courses
set funding_type = case when is_free then 'free' else 'paid' end
where funding_type is null;

alter table public.courses
  alter column funding_type set default 'paid';

-- Keep is_free consistent with funding_type for older clients.
create or replace function public.sync_course_funding()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.funding_type is null then
    new.funding_type := case when new.is_free then 'free' else 'paid' end;
  end if;
  new.is_free := (new.funding_type = 'free');
  if new.funding_type = 'free' then
    new.cost_amount := 0;
  end if;
  -- Ownership can never be reassigned by an edit.
  if tg_op = 'UPDATE' then
    new.provider_id := old.provider_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_course_funding on public.courses;
create trigger sync_course_funding
  before insert or update on public.courses
  for each row execute function public.sync_course_funding();

create index if not exists idx_courses_funding_type
  on public.courses (funding_type, created_at desc);
create index if not exists idx_courses_county_online
  on public.courses (county, is_online);

-- RLS: public read; owner-only insert/update/delete (WITH CHECK so
-- ownership cannot be reassigned).
alter table public.courses enable row level security;

drop policy if exists "Public read courses" on public.courses;
create policy "Public read courses" on public.courses
  for select using (true);

drop policy if exists "Providers insert courses" on public.courses;
create policy "Providers insert courses" on public.courses
  for insert with check (auth.uid() = provider_id);

drop policy if exists "Providers update courses" on public.courses;
create policy "Providers update courses" on public.courses
  for update using (auth.uid() = provider_id)
  with check (auth.uid() = provider_id);

drop policy if exists "Providers delete courses" on public.courses;
create policy "Providers delete courses" on public.courses
  for delete using (auth.uid() = provider_id);

notify pgrst, 'reload schema';

commit;

-- §17 Boost tier fix (see supabase/boost-tier-fix.sql)
-- Boost activation fix (idempotent).
-- Root cause: marketplace_items.tier check allows standard/featured/premium
-- only, but the Stripe webhook set tier='boosted', so the whole entitlement
-- PATCH was rejected and paid boosts never activated. Code now maps to
-- 'featured'; this widens the constraint anyway and backfills boosts that
-- were paid for (active class_tier_2/3 entitlements) but never applied.
begin;

alter table public.marketplace_items
  drop constraint if exists marketplace_items_tier_check;
alter table public.marketplace_items
  add constraint marketplace_items_tier_check
  check (tier in ('standard', 'featured', 'boosted', 'premium'));

-- Backfill: apply still-valid paid boosts from recorded entitlements.
update public.marketplace_items m
set status = 'active',
    is_boosted = true,
    tier = case when e.product_id = 'class_tier_3' then 'premium' else 'featured' end,
    boost_expires_at = e.updated_at + case when e.product_id = 'class_tier_3'
      then interval '14 days' else interval '7 days' end
from public.stripe_entitlements e
where e.item_id = m.id::text
  and e.user_id = m.seller_id
  and e.product_id in ('class_tier_2', 'class_tier_3')
  and e.status = 'active'
  and e.updated_at + case when e.product_id = 'class_tier_3'
      then interval '14 days' else interval '7 days' end > now()
  and (m.is_boosted is distinct from true or m.boost_expires_at is null);

notify pgrst, 'reload schema';

commit;

-- §18 Training-provider pricing (see supabase/provider-pricing.sql)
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
