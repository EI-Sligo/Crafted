-- Profile privacy: phone/email private by default; public only if opted in.
-- Existing contact_preferences choices are respected (backfilled below).
alter table public.profiles
 add column if not exists show_phone_public boolean not null default false,
 add column if not exists show_email_public boolean not null default false;
update public.profiles set
 show_phone_public=coalesce((contact_preferences->>'showPhone')::boolean,false),
 show_email_public=coalesce((contact_preferences->>'showEmail')::boolean,false)
where contact_preferences is not null;
drop view if exists public.public_profiles;
create view public.public_profiles as
 select id,name,handle,trade,account_type,business_category,business_tier,has_safe_pass,safe_pass_expiry,
  is_apprentice,apprentice_phase,years_experience,avatar_url,bio,
  case when show_phone_public then phone else '' end as phone,
  case when show_email_public then email else '' end as email,
  show_phone_public,show_email_public,
  town,county,country,country_code,
  round(latitude::numeric,2)::double precision as latitude,
  round(longitude::numeric,2)::double precision as longitude,
  has_cif_badge,premium_tier,followers_count,following_user_ids,portfolio,work_history,skills,is_verified,created_at,
  headline,secondary_trades,availability,contact_preferences,cv_skills,credential_records,apprentice_employer,
  apprentice_hours,cv_link,trade_status,trained_via,testimonials,training_provider_category,provider_status,
  supplier_type,supplier_status,company_name,website,supplier_categories,brands,branches,opening_hours,
  supplier_contact_email,supplier_contact_phone
 from public.profiles;
grant select on public.public_profiles to anon,authenticated;
notify pgrst,'reload schema';
