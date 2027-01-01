create table if not exists public.benefit_packages (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null, name text not null, description text not null default '',
  credit_type text not null check (credit_type in ('job_basic','ad_standard','class_boost','course_unlimited','badge','none')),
  quantity int not null default 0 check (quantity>=0 and quantity<=1000),
  period text not null default 'month' check (period in ('month','once')),
  duration_months int not null default 0 check (duration_months>=0 and duration_months<=120),
  applies_to text[] not null default '{}', active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.benefit_packages enable row level security;
revoke all on public.benefit_packages from anon, authenticated;
grant select,insert,update,delete on public.benefit_packages to service_role;
insert into public.benefit_packages (slug,name,description,credit_type,quantity,period,duration_months,applies_to,active) values
 ('employer-jobs','Employer job credits','4 free Basic job postings every month','job_basic',4,'month',0,array['bus_tier_2'],true),
 ('manufacturer-ad','Manufacturer feed ad','1 free Standard feed ad every month','ad_standard',1,'month',0,array['bus_tier_3'],true),
 ('master-boosts','Master boosts','2 free classified boosts every month','class_boost',2,'month',0,array['master_contractor'],true),
 ('provider-courses','Unlimited courses','Unlimited course listings while subscribed','course_unlimited',0,'month',0,array['provider_public','provider_private'],true)
on conflict (slug) do nothing;
notify pgrst,'reload schema';
