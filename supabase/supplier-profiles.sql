-- Supplier / manufacturer / wholesaler self-serve profiles.
alter table public.profiles
  add column if not exists supplier_type text check (supplier_type in ('supplier','manufacturer','wholesaler')),
  add column if not exists supplier_status text not null default 'none' check (supplier_status in ('none','pending_verification','verified','rejected')),
  add column if not exists company_name text,
  add column if not exists website text,
  add column if not exists supplier_categories text[] not null default '{}',
  add column if not exists brands text[] not null default '{}',
  add column if not exists branches jsonb not null default '[]'::jsonb,
  add column if not exists opening_hours text,
  add column if not exists supplier_contact_email text,
  add column if not exists supplier_contact_phone text;
alter table public.profiles drop constraint if exists profiles_business_category_check;
alter table public.profiles add constraint profiles_business_category_check
  check (business_category is null or business_category in ('contractor_employer','tool_manufacturer','material_supplier','supplier','manufacturer','wholesaler'));
create index if not exists profiles_supplier_idx on public.profiles(supplier_type, supplier_status) where supplier_type is not null;

-- Clients may self-declare supplier type but never self-verify.
create or replace function public.protect_privileged_profile_columns()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then return new; end if;
  if tg_op = 'INSERT' then
    new.premium_tier := 'none'; new.business_tier := 'standard';
    new.has_cif_badge := false; new.is_verified := false; new.followers_count := 0;
    if new.supplier_type is not null then new.supplier_status := 'pending_verification'; else new.supplier_status := 'none'; end if;
  else
    new.premium_tier := old.premium_tier; new.business_tier := old.business_tier;
    new.has_cif_badge := old.has_cif_badge; new.is_verified := old.is_verified;
    new.followers_count := old.followers_count;
    if old.supplier_status = 'verified' and new.supplier_type is not distinct from old.supplier_type then
      new.supplier_status := 'verified';
    elsif new.supplier_type is not null then
      new.supplier_status := case when old.supplier_status='rejected' and new.supplier_type is not distinct from old.supplier_type then 'rejected' else 'pending_verification' end;
    else new.supplier_status := 'none'; end if;
  end if;
  return new;
end; $$;

create or replace view public.public_profiles as
 select id,name,handle,trade,account_type,business_category,business_tier,has_safe_pass,safe_pass_expiry,
  is_apprentice,apprentice_phase,years_experience,avatar_url,bio,town,county,country,country_code,
  round(latitude::numeric,2)::double precision as latitude, round(longitude::numeric,2)::double precision as longitude,
  has_cif_badge,premium_tier,followers_count,following_user_ids,portfolio,work_history,skills,is_verified,created_at,
  headline,secondary_trades,availability,contact_preferences,cv_skills,credential_records,apprentice_employer,
  apprentice_hours,cv_link,trade_status,trained_via,testimonials,training_provider_category,provider_status,
  supplier_type,supplier_status,company_name,website,supplier_categories,brands,branches,opening_hours,
  supplier_contact_email,supplier_contact_phone
 from public.profiles;
grant select on public.public_profiles to anon, authenticated;
notify pgrst, 'reload schema';
