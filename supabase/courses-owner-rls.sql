-- Courses owner-only RLS re-assert (idempotent). Same policies as §16;
-- run to verify non-owners cannot update/delete courses server-side.
begin;
alter table public.courses enable row level security;
drop policy if exists "Public read courses" on public.courses;
create policy "Public read courses" on public.courses for select using (true);
drop policy if exists "Providers insert courses" on public.courses;
create policy "Providers insert courses" on public.courses
  for insert with check (auth.uid() = provider_id);
drop policy if exists "Providers update courses" on public.courses;
create policy "Providers update courses" on public.courses
  for update using (auth.uid() = provider_id) with check (auth.uid() = provider_id);
drop policy if exists "Providers delete courses" on public.courses;
create policy "Providers delete courses" on public.courses
  for delete using (auth.uid() = provider_id);
notify pgrst, 'reload schema';
commit;
