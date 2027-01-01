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
