-- Job Tracker: jobs are private tool_records (kind='job', status=stage).
-- Stages: enquiry, quoted, accepted, scheduled, in_progress,
-- snags_variations, finished, invoiced, paid, review_requested,
-- sent_to_accountant. Schedule/links live in data jsonb
-- (startAt/endAt/reminderAt/customerId/quoteId/invoiceId/linked/photos).
alter table public.tool_records drop constraint if exists tool_records_kind_check;
alter table public.tool_records add constraint tool_records_kind_check
  check (kind in ('tool','snag','customer','timesheet','mileage','expense','cert',
    'stock','reminder','review_request','rams','price_item','expense_category',
    'variation','job'));

-- Extend reminder checks: certs/reminders (existing) + job reminders,
-- starting soon, and overdue jobs. Deduped via notify_user dedupe keys.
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
  -- Job reminder time reached
  for r in select id,title,data from public.tool_records
           where owner_id=v_me and kind='job'
             and status not in ('paid','review_requested','sent_to_accountant')
             and coalesce(data->>'reminderAt','') <> ''
             and (data->>'reminderAt')::timestamptz <= now() loop
    perform public.notify_user(v_me,'job_reminder','Job reminder: '||r.title,
      coalesce(nullif(r.data->>'customerName',''),'Customer')||
      case when coalesce(r.data->>'startAt','')<>'' then ' · starts '||to_char((r.data->>'startAt')::timestamptz,'DD Mon HH24:MI') else '' end,
      'tools',r.id,'job-reminder:'||r.id||':'||(r.data->>'reminderAt'));
  end loop;
  -- Job starting within 24 hours
  for r in select id,title,data from public.tool_records
           where owner_id=v_me and kind='job'
             and status in ('accepted','scheduled','in_progress')
             and coalesce(data->>'startAt','') <> ''
             and (data->>'startAt')::timestamptz between now() and now()+interval '24 hours' loop
    perform public.notify_user(v_me,'job_starting','Job starting soon: '||r.title,
      'Starts '||to_char((r.data->>'startAt')::timestamptz,'DD Mon HH24:MI')||
      case when coalesce(r.data->>'address','')<>'' then ' · '||(r.data->>'address') else '' end,
      'tools',r.id,'job-starting:'||r.id||':'||(r.data->>'startAt'));
  end loop;
  -- Overdue jobs: scheduled/in-progress past end, enquiry/quoted/accepted
  -- past due date, invoiced past due date (chase payment).
  for r in select id,title,status,due_date,data from public.tool_records
           where owner_id=v_me and kind='job' and (
             (status in ('scheduled','in_progress','snags_variations')
               and coalesce(data->>'endAt','') <> ''
               and (data->>'endAt')::timestamptz < now())
             or (status in ('enquiry','quoted','accepted','invoiced')
               and due_date is not null and due_date < current_date)
           ) loop
    perform public.notify_user(v_me,'job_overdue',
      case when r.status='invoiced' then 'Invoice overdue: ' else 'Job overdue: ' end||r.title,
      'Stage: '||replace(r.status,'_',' ')||
      case when r.due_date is not null then ' · due '||to_char(r.due_date,'DD Mon YYYY') else '' end,
      'tools',r.id,'job-overdue:'||r.id||':'||r.status||':'||coalesce(r.due_date::text,left(r.data->>'endAt',10)));
  end loop;
  select count(*) into v_after from public.notifications where user_id=v_me;
  return v_after-v_before;
end $$;
revoke all on function public.check_my_tool_reminders() from public,anon;
grant execute on function public.check_my_tool_reminders() to authenticated;
notify pgrst,'reload schema';
