-- Provider verification flow: public bodies free until approved.
-- Draft courses allowed; publish only verified + active plan (card or invoice).
begin;
alter table public.profiles
 add column if not exists provider_org_name text,
 add column if not exists provider_email_domain text,
 add column if not exists provider_verification_details text,
 add column if not exists provider_submitted_at timestamptz,
 add column if not exists provider_billing_method text not null default 'none'
   check (provider_billing_method in ('none','card','invoice'));
alter table public.profiles drop constraint if exists profiles_provider_status_check;
alter table public.profiles add constraint profiles_provider_status_check
 check (provider_status in ('none','pending_verification','verified','rejected'));
alter table public.courses add column if not exists status text not null default 'draft'
 check (status in ('draft','active'));
alter table public.courses alter column status set default 'draft';

create or replace function public.can_publish_courses(uid uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=uid
  and p.provider_status='verified'
  and p.provider_plan in ('provider_public','provider_private')
  and p.provider_expires_at is not null and p.provider_expires_at>now());
$$;
revoke execute on function public.can_publish_courses(uuid) from public, anon;
grant execute on function public.can_publish_courses(uuid) to authenticated;

-- Force draft unless entitled (covers direct API inserts/updates).
create or replace function public.enforce_course_publish_gate()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.role(),'') in ('service_role','') then return new; end if;
 if new.status='active' and not public.can_publish_courses(new.provider_id) then
   new.status:='draft';
 end if;
 return new;
end $$;
drop trigger if exists enforce_course_publish_gate on public.courses;
create trigger enforce_course_publish_gate before insert or update on public.courses
 for each row execute function public.enforce_course_publish_gate();

alter table public.courses enable row level security;
drop policy if exists "Public read courses" on public.courses;
create policy "Public read courses" on public.courses for select
 using (status='active' or auth.uid()=provider_id);
drop policy if exists "Providers insert courses" on public.courses;
create policy "Providers insert courses" on public.courses for insert
 with check (auth.uid()=provider_id and (status='draft' or public.can_publish_courses(auth.uid())));
drop policy if exists "Providers update courses" on public.courses;
create policy "Providers update courses" on public.courses for update
 using (auth.uid()=provider_id)
 with check (auth.uid()=provider_id and (status='draft' or public.can_publish_courses(auth.uid())));
drop policy if exists "Providers delete courses" on public.courses;
create policy "Providers delete courses" on public.courses for delete using (auth.uid()=provider_id);

-- Existing courses from unverified/inactive providers become drafts.
update public.courses c set status='draft'
 where c.status='active' and not public.can_publish_courses(c.provider_id);

-- Sponsor -> Supporter with real tracked packages.
update public.pricing set label='Supporter', tagline='Boosts, search priority and profile views'
 where product_id='apprentice_sponsor';
insert into public.benefit_packages (slug,name,description,credit_type,quantity,period,duration_months,applies_to,active) values
 ('supporter-boost','Supporter boost','1 free classified boost every month','class_boost',1,'month',0,array['apprentice_sponsor'],true),
 ('supporter-search-priority','Supporter search priority','Featured badge and top placement in people search for 30 days','search_priority',30,'month',0,array['apprentice_sponsor'],true)
on conflict (slug) do update set active=true, applies_to=excluded.applies_to, quantity=excluded.quantity;
notify pgrst,'reload schema';
commit;
