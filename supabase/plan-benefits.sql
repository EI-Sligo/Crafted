-- Structured tracked benefit rules per offering (admin-editable).
create table if not exists public.plan_benefits (
  id uuid primary key default gen_random_uuid(),
  product_id text not null,
  benefit_type text not null check (benefit_type in ('job_basic','ad_standard','class_boost','course_unlimited','badge','none')),
  quantity int not null default 0 check (quantity >= 0 and quantity <= 1000),
  period text not null default 'month' check (period in ('month','year','once')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (product_id, benefit_type)
);
alter table public.plan_benefits enable row level security;
revoke all on public.plan_benefits from anon, authenticated;
grant select, insert, update, delete on public.plan_benefits to service_role;
insert into public.plan_benefits (product_id, benefit_type, quantity, period, sort_order) values
 ('bus_tier_2','job_basic',4,'month',0),
 ('bus_tier_3','ad_standard',1,'month',0),
 ('master_contractor','class_boost',2,'month',0),
 ('provider_public','course_unlimited',0,'month',0),
 ('provider_private','course_unlimited',0,'month',0),
 ('apprentice_sponsor','badge',0,'month',0)
on conflict (product_id, benefit_type) do nothing;
notify pgrst, 'reload schema';
