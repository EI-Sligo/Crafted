-- Every benefit must be trackable/enforced. Text-only claims removed.
alter table public.profiles add column if not exists search_priority_until timestamptz;
create table if not exists public.profile_views (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null, viewer_id uuid, created_at timestamptz not null default now()
);
create index if not exists profile_views_profile_idx on public.profile_views(profile_id, created_at desc);
alter table public.profile_views enable row level security;
revoke all on public.profile_views from anon, authenticated;
grant select,insert on public.profile_views to service_role;
-- widen credit types
do $$ begin
  alter table public.user_credits drop constraint if exists user_credits_credit_type_check;
  alter table public.user_credits add constraint user_credits_credit_type_check check (credit_type in ('job_basic','ad_standard','class_boost','stolen_regional','job_priority','ad_featured'));
  alter table public.plan_benefits drop constraint if exists plan_benefits_benefit_type_check;
  alter table public.plan_benefits add constraint plan_benefits_benefit_type_check check (benefit_type in ('job_basic','ad_standard','class_boost','course_unlimited','badge','none','stolen_regional','job_priority','ad_featured','search_priority','extra_photos','profile_views','verified_badge'));
  alter table public.benefit_packages drop constraint if exists benefit_packages_credit_type_check;
  alter table public.benefit_packages add constraint benefit_packages_credit_type_check check (credit_type in ('job_basic','ad_standard','class_boost','course_unlimited','badge','none','stolen_regional','job_priority','ad_featured','search_priority','extra_photos','profile_views','verified_badge'));
exception when others then raise notice '%', sqlerrm; end $$;
insert into public.benefit_packages (slug,name,description,credit_type,quantity,period,duration_months,applies_to,active) values
 ('search-priority','Featured in people search','Featured badge and top placement in people search for 30 days','search_priority',30,'month',0,array['master_contractor','bus_tier_2','bus_tier_3'],true),
 ('extra-photos','Extra listing photos','Up to 10 photos per classified listing (free accounts: 3)','extra_photos',10,'month',0,array['master_contractor','bus_tier_2','bus_tier_3'],true),
 ('profile-views','Profile view count','See how many times your profile was viewed','profile_views',0,'month',0,array['apprentice_sponsor','master_contractor','bus_tier_2','bus_tier_3','provider_public','provider_private'],true),
 ('stolen-regional-credit','Free regional stolen alert','1 free regional (150km) stolen-gear alert every month','stolen_regional',1,'month',0,array['master_contractor','bus_tier_2'],true),
 ('priority-job-credit','Free Priority job','1 free Priority job listing every month','job_priority',1,'month',0,array['bus_tier_2'],true),
 ('featured-ad-credit','Free Featured ad','1 free Featured feed ad every month','ad_featured',1,'month',0,array['bus_tier_3'],true),
 ('verified-badge','Verified badge','Verified badge after admin verification','verified_badge',0,'month',0,array['provider_public','provider_private'],true)
on conflict (slug) do nothing;
-- Remove all text-only benefit bullets; tiers show active packages only.
update public.pricing set benefits=array[]::text[];
notify pgrst,'reload schema';
