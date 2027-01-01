-- Draft-until-paid for jobs & marketplace classifieds (idempotent).
-- New client-created rows are forced to 'draft' by trigger; only the
-- service role (Stripe webhook) can set 'active'. Drafts are readable
-- only by their owner. Existing rows stay 'active'.
begin;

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

commit;
