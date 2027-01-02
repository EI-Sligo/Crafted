-- Crafted trades tools: private owner-only records + public share RPCs.
-- Kinds: tool, snag, customer, timesheet, mileage, expense, cert, stock,
-- reminder, review_request, rams. Free core; 'tools_unlimited' benefit
-- package type raises record limits (enforced client-side, tracked in admin).
create table if not exists public.tool_records(
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in('tool','snag','customer','timesheet','mileage','expense','cert','stock','reminder','review_request','rams')),
  title text not null default '',
  data jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  due_date date,
  amount numeric,
  share_token uuid not null default gen_random_uuid(),
  share_enabled boolean not null default false,
  view_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_tool_records_owner on public.tool_records(owner_id,kind,created_at desc);
create unique index if not exists idx_tool_records_token on public.tool_records(share_token);
alter table public.tool_records enable row level security;
drop policy if exists tool_records_owner_all on public.tool_records;
create policy tool_records_owner_all on public.tool_records for all to authenticated
  using(owner_id=auth.uid()) with check(owner_id=auth.uid());
revoke all on public.tool_records from anon;
grant select,insert,update,delete on public.tool_records to authenticated;

create table if not exists public.tool_reviews(
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.tool_records(id) on delete cascade,
  owner_id uuid not null,
  rating int not null check(rating between 1 and 5),
  reviewer_name text not null default '',
  body text not null default '',
  created_at timestamptz not null default now()
);
alter table public.tool_reviews enable row level security;
drop policy if exists tool_reviews_owner_read on public.tool_reviews;
drop policy if exists tool_reviews_public_read on public.tool_reviews;
-- Reviews are public reputation shown on profiles; writes only via
-- submit_tool_review() (security definer, token-checked).
create policy tool_reviews_public_read on public.tool_reviews for select
  to anon, authenticated using (true);
grant select on public.tool_reviews to anon, authenticated;

-- Public read of a shared snag list / review request (token only, no owner id).
create or replace function public.get_shared_tool(p_token uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype; v_owner text;
begin
  select * into r from public.tool_records
   where share_token=p_token and share_enabled=true and kind in('snag','review_request','variation');
  if not found then return null; end if;
  update public.tool_records set view_count=view_count+1 where id=r.id;
  select name into v_owner from public.profiles where id=r.owner_id;
  return jsonb_build_object('kind',r.kind,'title',r.title,'data',r.data,
    'status',r.status,'ownerName',coalesce(v_owner,'A tradesperson'),
    'createdAt',r.created_at);
end $$;
revoke all on function public.get_shared_tool(uuid) from public;
grant execute on function public.get_shared_tool(uuid) to anon, authenticated;

-- Client sign-off on a shared snag list (read-only otherwise).
create or replace function public.signoff_shared_snag(p_token uuid,p_name text)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype;
begin
  if coalesce(trim(p_name),'')='' then return false; end if;
  select * into r from public.tool_records
   where share_token=p_token and share_enabled=true and kind='snag';
  if not found then return false; end if;
  update public.tool_records set status='signed_off', updated_at=now(),
    data=data||jsonb_build_object('signedOffBy',trim(p_name),'signedOffAt',now())
   where id=r.id;
  perform public.notify_user(r.owner_id,'snag_signoff',
    'Snag list signed off: '||r.title,
    trim(p_name)||' signed off your snag list.','tools',r.id,
    'snag-signoff:'||r.id);
  return true;
end $$;
revoke all on function public.signoff_shared_snag(uuid,text) from public;
grant execute on function public.signoff_shared_snag(uuid,text) to anon, authenticated;

-- Client review via share link (one per request link).
create or replace function public.submit_tool_review(p_token uuid,p_rating int,p_name text,p_body text)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype;
begin
  if p_rating<1 or p_rating>5 then return false; end if;
  select * into r from public.tool_records
   where share_token=p_token and share_enabled=true and kind='review_request';
  if not found then return false; end if;
  if exists(select 1 from public.tool_reviews where record_id=r.id) then return false; end if;
  insert into public.tool_reviews(record_id,owner_id,rating,reviewer_name,body)
  values(r.id,r.owner_id,p_rating,left(coalesce(p_name,''),120),left(coalesce(p_body,''),2000));
  update public.tool_records set status='reviewed',updated_at=now() where id=r.id;
  perform public.notify_user(r.owner_id,'review_received',
    'New '||p_rating||'-star review', coalesce(nullif(trim(p_name),''),'A client')||' left you a review.',
    'tools',r.id,'review:'||r.id);
  return true;
end $$;
revoke all on function public.submit_tool_review(uuid,int,text,text) from public;
grant execute on function public.submit_tool_review(uuid,int,text,text) to anon, authenticated;

-- Cert / reminder due notifications, deduped; called from Tools tab load.
create or replace function public.check_my_tool_reminders()
returns integer language plpgsql security definer set search_path=public as $$
declare v_me uuid:=auth.uid(); v_before int; v_after int; r record;
begin
  if v_me is null then return 0; end if;
  select count(*) into v_before from public.notifications where user_id=v_me;
  for r in select id,kind,title,due_date from public.tool_records
           where owner_id=v_me and kind in('cert','reminder') and status='active'
             and due_date is not null and due_date <= current_date+30 loop
    perform public.notify_user(v_me,
      case when r.kind='cert' then 'cert_expiry' else 'tool_reminder' end,
      case when r.due_date<current_date then 'Overdue: ' else 'Due soon: ' end||r.title,
      (case when r.kind='cert' then 'Expires ' else 'Due ' end)||to_char(r.due_date,'DD Mon YYYY')||'.',
      'tools',r.id,'tool-due:'||r.id||':'||r.due_date);
  end loop;
  select count(*) into v_after from public.notifications where user_id=v_me;
  return v_after-v_before;
end $$;
revoke all on function public.check_my_tool_reminders() from public,anon;
grant execute on function public.check_my_tool_reminders() to authenticated;

-- Trackable benefit type for raised tool-record limits.
do $$ begin
  alter table public.benefit_packages drop constraint if exists benefit_packages_credit_type_check;
  alter table public.benefit_packages add constraint benefit_packages_credit_type_check
    check (credit_type in ('job_basic','ad_standard','class_boost','course_unlimited','badge','none','stolen_regional','job_priority','ad_featured','search_priority','extra_photos','profile_views','verified_badge','tools_unlimited'));
  alter table public.plan_benefits drop constraint if exists plan_benefits_benefit_type_check;
  alter table public.plan_benefits add constraint plan_benefits_benefit_type_check
    check (benefit_type in ('job_basic','ad_standard','class_boost','course_unlimited','badge','none','stolen_regional','job_priority','ad_featured','search_priority','extra_photos','profile_views','verified_badge','tools_unlimited'));
exception when undefined_table then null; end $$;

notify pgrst,'reload schema';
