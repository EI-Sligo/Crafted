-- Find a Tradesperson directory + homeowner accounts + review moderation.
do $$ begin
  alter type public.account_type add value if not exists 'homeowner';
exception when others then null; end $$;

-- Review owner reply + reporting/moderation + reviewer account link.
alter table public.tool_reviews
  add column if not exists owner_reply text not null default '',
  add column if not exists owner_reply_at timestamptz,
  add column if not exists reviewer_id uuid,
  add column if not exists reported_at timestamptz,
  add column if not exists report_reason text not null default '',
  add column if not exists reported_by uuid,
  add column if not exists is_hidden boolean not null default false;

-- Public sees non-hidden reviews; owner still sees their own (owner policy).
drop policy if exists tool_reviews_public_read on public.tool_reviews;
create policy tool_reviews_public_read on public.tool_reviews for select
  to anon, authenticated using (not is_hidden);
grant select on public.tool_reviews to anon, authenticated;

create or replace function public.reply_to_review(p_id uuid, p_reply text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  update public.tool_reviews
     set owner_reply=left(coalesce(p_reply,''),2000), owner_reply_at=now()
   where id=p_id and owner_id=auth.uid();
  return found;
end $$;
revoke all on function public.reply_to_review(uuid,text) from public,anon;
grant execute on function public.reply_to_review(uuid,text) to authenticated;

create or replace function public.report_review(p_id uuid, p_reason text)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_reviews%rowtype; a record;
begin
  if auth.uid() is null then return false; end if;
  select * into r from public.tool_reviews where id=p_id;
  if not found then return false; end if;
  update public.tool_reviews
     set reported_at=now(), report_reason=left(coalesce(p_reason,''),1000), reported_by=auth.uid()
   where id=p_id;
  for a in select id from public.profiles where is_admin loop
    perform public.notify_user(a.id,'review_reported','Review reported',
      'A '||r.rating||'-star review was reported: '||left(coalesce(p_reason,''),200),
      'review',r.id,'review-report:'||r.id||':'||auth.uid()::text);
  end loop;
  return true;
end $$;
revoke all on function public.report_review(uuid,text) from public,anon;
grant execute on function public.report_review(uuid,text) to authenticated;

create or replace function public.admin_moderate_review(p_id uuid, p_action text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and is_admin) then
    return false;
  end if;
  if p_action='hide' then
    update public.tool_reviews set is_hidden=true where id=p_id;
  elsif p_action='restore' then
    update public.tool_reviews set is_hidden=false, reported_at=null, report_reason='' where id=p_id;
  elsif p_action='dismiss_report' then
    update public.tool_reviews set reported_at=null, report_reason='' where id=p_id;
  else
    return false;
  end if;
  return found;
end $$;
revoke all on function public.admin_moderate_review(uuid,text) from public,anon;
grant execute on function public.admin_moderate_review(uuid,text) to authenticated;

-- Saved tradespeople (homeowner + anyone).
create table if not exists public.saved_tradespeople(
  owner_id uuid not null references auth.users(id) on delete cascade,
  saved_id uuid not null,
  created_at timestamptz not null default now(),
  primary key(owner_id,saved_id)
);
alter table public.saved_tradespeople enable row level security;
drop policy if exists saved_tradespeople_owner on public.saved_tradespeople;
create policy saved_tradespeople_owner on public.saved_tradespeople for all
  to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
grant select,insert,delete on public.saved_tradespeople to authenticated;

-- Homeowner job enquiries: homeowner posts, tradespeople browse + message.
create table if not exists public.job_enquiries(
  id uuid primary key default gen_random_uuid(),
  homeowner_id uuid not null references auth.users(id) on delete cascade,
  homeowner_name text not null default '',
  trade text not null default '',
  title text not null default '',
  description text not null default '',
  town text not null default '',
  county text not null default '',
  budget text not null default '',
  status text not null default 'open' check(status in ('open','closed')),
  created_at timestamptz not null default now()
);
create index if not exists idx_job_enquiries_open on public.job_enquiries(status,created_at desc);
alter table public.job_enquiries enable row level security;
drop policy if exists job_enquiries_read on public.job_enquiries;
create policy job_enquiries_read on public.job_enquiries for select to authenticated
  using(status='open' or homeowner_id=auth.uid());
drop policy if exists job_enquiries_owner_write on public.job_enquiries;
create policy job_enquiries_owner_write on public.job_enquiries for insert
  to authenticated with check(homeowner_id=auth.uid());
drop policy if exists job_enquiries_owner_update on public.job_enquiries;
create policy job_enquiries_owner_update on public.job_enquiries for update
  to authenticated using(homeowner_id=auth.uid()) with check(homeowner_id=auth.uid());
drop policy if exists job_enquiries_owner_delete on public.job_enquiries;
create policy job_enquiries_owner_delete on public.job_enquiries for delete
  to authenticated using(homeowner_id=auth.uid());
grant select,insert,update,delete on public.job_enquiries to authenticated;

-- Upgrade homeowner -> tradesperson/business (server-checked, own row only).
create or replace function public.upgrade_my_account(p_to text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or p_to not in ('individual','business') then return false; end if;
  update public.profiles set account_type=p_to::public.account_type where id=auth.uid();
  return found;
end $$;
revoke all on function public.upgrade_my_account(text) from public,anon;
grant execute on function public.upgrade_my_account(text) to authenticated;

notify pgrst,'reload schema';
create or replace function public.submit_tool_review(p_token uuid,p_rating int,p_name text,p_body text)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype;
begin
  if p_rating<1 or p_rating>5 then return false; end if;
  select * into r from public.tool_records
   where share_token=p_token and share_enabled=true and kind='review_request';
  if not found then return false; end if;
  if exists(select 1 from public.tool_reviews where record_id=r.id) then return false; end if;
  insert into public.tool_reviews(record_id,owner_id,rating,reviewer_name,body,reviewer_id)
  values(r.id,r.owner_id,p_rating,left(coalesce(p_name,''),120),left(coalesce(p_body,''),2000),auth.uid());
  update public.tool_records set status='reviewed',updated_at=now() where id=r.id;
  perform public.notify_user(r.owner_id,'review_received',
    'New '||p_rating||'-star review', coalesce(nullif(trim(p_name),''),'A client')||' left you a review.',
    'review',r.id,'review:'||r.id);
  return true;
end $$;

create or replace function public.admin_list_reviews()
returns setof public.tool_reviews language plpgsql security definer set search_path=public as $$
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and is_admin) then return; end if;
  return query select * from public.tool_reviews
    order by (reported_at is not null) desc, created_at desc limit 200;
end $$;
revoke all on function public.admin_list_reviews() from public,anon;
grant execute on function public.admin_list_reviews() to authenticated;
