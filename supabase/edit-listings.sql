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
