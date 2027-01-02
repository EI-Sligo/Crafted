-- Notifications everywhere + read-only shared documents. Idempotent.
-- Bell data: public.notifications (owner-read RLS already). All generation is
-- server-side via triggers/RPCs so clients cannot forge notifications.

alter table public.notifications add column if not exists dedupe_key text;
create unique index if not exists notifications_dedupe_idx
  on public.notifications(user_id, dedupe_key) where dedupe_key is not null;

create or replace function public.notify_user(
  p_user uuid, p_type text, p_title text, p_body text,
  p_link_type text default null, p_link_id uuid default null, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  if not exists (select 1 from public.profiles where id = p_user) then return; end if;
  insert into public.notifications(user_id, type, title, body, link_type, link_id, dedupe_key)
  values (p_user, p_type, p_title, coalesce(p_body,''), p_link_type, p_link_id, p_dedupe)
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
end $$;
revoke all on function public.notify_user(uuid,text,text,text,text,uuid,text) from public, anon, authenticated;

create or replace function public.profile_name(p_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from public.profiles where id = p_id), 'A member')
$$;

-- 1) New message / enquiry (classified, job, course context in title)
create or replace function public.trg_notify_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ctx text; v_title text;
begin
  if new.sender_id = new.recipient_id then return new; end if;
  select context_tag into v_ctx from public.conversations where id = new.conversation_id;
  if v_ctx like 'Sighting:%' then return new; end if; -- sighting has its own notification
  v_title := case
    when new.attached_job_title is not null then 'Job enquiry: ' || new.attached_job_title
    when new.attached_tool_name is not null then 'Classified enquiry: ' || new.attached_tool_name
    when v_ctx is not null and v_ctx not in ('Direct Chat','') then 'Enquiry: ' || v_ctx
    else 'New message from ' || public.profile_name(new.sender_id) end;
  perform public.notify_user(new.recipient_id, 'message', v_title,
    public.profile_name(new.sender_id) || ': ' || left(coalesce(new.text,''), 140),
    'conversation', new.conversation_id);
  return new;
end $$;
drop trigger if exists trg_notify_message on public.messages;
create trigger trg_notify_message after insert on public.messages
  for each row execute function public.trg_notify_message();

-- 2) Comments and likes on your post
create or replace function public.trg_notify_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  select user_id into v_owner from public.posts where id = new.post_id;
  if v_owner is not null and v_owner <> new.user_id then
    perform public.notify_user(v_owner, 'comment',
      public.profile_name(new.user_id) || ' commented on your post',
      left(coalesce(new.content,''), 140), 'post', new.post_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_comment on public.post_comments;
create trigger trg_notify_comment after insert on public.post_comments
  for each row execute function public.trg_notify_comment();

create or replace function public.trg_notify_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  select user_id into v_owner from public.posts where id = new.post_id;
  if v_owner is not null and v_owner <> new.user_id then
    perform public.notify_user(v_owner, 'like',
      public.profile_name(new.user_id) || ' liked your post', '', 'post', new.post_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_like on public.post_likes;
create trigger trg_notify_like after insert on public.post_likes
  for each row execute function public.trg_notify_like();

-- 3) New follower (following_user_ids lives on the follower's profile)
create or replace function public.trg_notify_follow() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_target text;
begin
  if new.following_user_ids is distinct from old.following_user_ids then
    foreach v_target in array coalesce(new.following_user_ids, '{}') loop
      if not (coalesce(old.following_user_ids,'{}') @> array[v_target])
         and v_target ~ '^[0-9a-f-]{36}$' and v_target::uuid <> new.id then
        perform public.notify_user(v_target::uuid, 'follow',
          public.profile_name(new.id) || ' started following you', '', 'profile', new.id);
      end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_follow on public.profiles;
create trigger trg_notify_follow after update of following_user_ids on public.profiles
  for each row execute function public.trg_notify_follow();

-- 4) Verification approved (provider / supplier / general)
create or replace function public.trg_notify_verification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(old.provider_status,'') <> 'verified' and new.provider_status = 'verified' then
    perform public.notify_user(new.id, 'verification', 'Training provider verified 🎉',
      'You can now publish courses at the reduced public rate.', 'profile', new.id);
  end if;
  if coalesce(old.supplier_status,'') <> 'verified' and new.supplier_status = 'verified' then
    perform public.notify_user(new.id, 'verification', 'Supplier verified 🎉',
      'Your verified badge is now live on your supplier profile.', 'profile', new.id);
  end if;
  if coalesce(old.is_verified,false) = false and coalesce(new.is_verified,false) = true
     and coalesce(new.provider_status,'') <> 'verified'
     and coalesce(new.supplier_status,'') <> 'verified' then
    perform public.notify_user(new.id, 'verification', 'Profile verified 🎉',
      'Your verified badge is now live.', 'profile', new.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_verification on public.profiles;
create trigger trg_notify_verification after update of provider_status, supplier_status, is_verified
  on public.profiles for each row execute function public.trg_notify_verification();

-- 5) Credits granted
create or replace function public.trg_notify_credits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.delta > 0 then
    perform public.notify_user(new.user_id, 'credits',
      new.delta || ' credit' || case when new.delta = 1 then '' else 's' end || ' added: '
        || replace(new.credit_type, '_', ' '),
      coalesce(new.reason,''), 'profile', new.user_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_credits on public.credit_ledger;
create trigger trg_notify_credits after insert on public.credit_ledger
  for each row execute function public.trg_notify_credits();

-- 6) Stripe purchase active -> receipt/plan notification
create or replace function public.trg_notify_entitlement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('active','paid','complete','completed')
     and (tg_op = 'INSERT' or coalesce(old.status,'') not in ('active','paid','complete','completed')) then
    perform public.notify_user(new.user_id, 'receipt',
      'Payment received — ' || replace(coalesce(new.product_id,'Crafted purchase'), '_', ' '),
      'Your invoice/receipt is in Profile → Billing History.', 'billing', new.user_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_entitlement on public.stripe_entitlements;
create trigger trg_notify_entitlement after insert or update of status on public.stripe_entitlements
  for each row execute function public.trg_notify_entitlement();

-- 7) Classified sold / job applications count change
create or replace function public.trg_notify_sold() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(old.is_sold,false) = false and coalesce(new.is_sold,false) = true then
    perform public.notify_user(new.seller_id, 'classified_sold',
      'Marked sold: ' || new.title, 'Nice one — your listing is now marked sold.',
      'classified', new.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_sold on public.marketplace_items;
create trigger trg_notify_sold after update of is_sold on public.marketplace_items
  for each row execute function public.trg_notify_sold();

create or replace function public.trg_notify_application() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.applications_count,0) > coalesce(old.applications_count,0) then
    perform public.notify_user(new.employer_id, 'job_application',
      'New application: ' || new.title,
      'Applications so far: ' || new.applications_count, 'job', new.id);
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_application on public.jobs;
create trigger trg_notify_application after update of applications_count on public.jobs
  for each row execute function public.trg_notify_application();

-- 8) Business documents: recipient (if a Crafted member) on sent/paid,
--    owner on accepted/paid. Viewed is handled in get_public_document.
create or replace function public.trg_notify_document() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_client uuid; v_label text;
begin
  v_label := case new.doc_type when 'quotation' then 'Quotation'
             when 'invoice' then 'Invoice' else 'Purchase order' end;
  select id into v_client from public.profiles
   where lower(email) = lower(coalesce(new.client_email,''))
     and coalesce(new.client_email,'') <> '' and id <> new.owner_id limit 1;
  if old.status = 'draft' and new.status = 'sent' and v_client is not null then
    perform public.notify_user(v_client, 'document_received',
      v_label || ' ' || coalesce(new.doc_number,'') || ' received',
      coalesce(new.business_name,'A business') || ' sent you a ' || lower(v_label)
        || '. Open your email/share link to view or print it (read-only).',
      'document', new.id);
  end if;
  if old.status <> 'accepted' and new.status = 'accepted' then
    perform public.notify_user(new.owner_id, 'document_accepted',
      v_label || ' ' || coalesce(new.doc_number,'') || ' accepted 🎉',
      coalesce(new.client_name,'Your client') || ' accepted it.', 'document', new.id);
  end if;
  if old.status <> 'paid' and new.status = 'paid' then
    perform public.notify_user(new.owner_id, 'document_paid',
      v_label || ' ' || coalesce(new.doc_number,'') || ' marked paid',
      '', 'document', new.id);
    if v_client is not null then
      perform public.notify_user(v_client, 'document_paid',
        v_label || ' ' || coalesce(new.doc_number,'') || ' marked paid',
        coalesce(new.business_name,'The business') || ' marked it paid. Thank you.',
        'document', new.id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_notify_document on public.business_documents;
create trigger trg_notify_document after update of status on public.business_documents
  for each row execute function public.trg_notify_document();

-- 9) Shared document link: READ-ONLY. Strip owner + share token from the
--    payload, notify owner on first view only.
create or replace function public.get_public_document(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.business_documents; v_first boolean;
begin
  select * into d from public.business_documents
   where share_token = p_token and share_enabled = true and status <> 'draft';
  if d.id is null then return null; end if;
  v_first := coalesce(d.view_count,0) = 0;
  update public.business_documents
     set view_count = view_count + 1, last_viewed_at = now() where id = d.id;
  if v_first then
    perform public.notify_user(d.owner_id, 'document_viewed',
      (case d.doc_type when 'quotation' then 'Quotation' when 'invoice' then 'Invoice'
        else 'Purchase order' end) || ' ' || coalesce(d.doc_number,'') || ' viewed 👀',
      coalesce(d.client_name,'Your client') || ' opened the shared link.',
      'document', d.id);
  end if;
  return to_jsonb(d) - 'owner_id' - 'share_token';
end $$;
revoke all on function public.get_public_document(uuid) from public;
grant execute on function public.get_public_document(uuid) to anon, authenticated;

-- Recipient's only write action: accept a quotation. Cannot alter amounts.
create or replace function public.accept_public_document(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.business_documents;
begin
  update public.business_documents set status = 'accepted', updated_at = now()
   where share_token = p_token and share_enabled = true
     and doc_type = 'quotation' and status = 'sent'
  returning * into d;
  if d.id is null then
    return jsonb_build_object('ok', false,
      'error', 'Only a sent quotation can be accepted from its shared link.');
  end if;
  return jsonb_build_object('ok', true, 'status', d.status, 'doc_number', d.doc_number);
end $$;
revoke all on function public.accept_public_document(uuid) from public;
grant execute on function public.accept_public_document(uuid) to anon, authenticated;

-- Once sent, financial content is locked even for the owner (duplicate to revise).
create or replace function public.bizdoc_lock_sent() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status in ('sent','accepted','paid','overdue')
     and auth.uid() is not null and auth.uid() = old.owner_id
     and (new.line_items is distinct from old.line_items
       or new.doc_type is distinct from old.doc_type
       or new.reverse_charge is distinct from old.reverse_charge
       or new.rct_rate is distinct from old.rct_rate
       or new.client_name is distinct from old.client_name
       or new.business_name is distinct from old.business_name) then
    raise exception 'document_locked: a sent document cannot be edited — duplicate it to revise';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_bizdoc_lock_sent on public.business_documents;
create trigger trg_bizdoc_lock_sent before update on public.business_documents
  for each row execute function public.bizdoc_lock_sent();

-- 10) Expiry checks, run when the bell loads (deduped, no cron needed):
--     boost expiring/expired, classified/job/course expiring, invoice overdue.
create or replace function public.check_my_expiries()
returns integer language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_before integer; v_after integer; r record;
begin
  if v_me is null then return 0; end if;
  select count(*) into v_before from public.notifications where user_id = v_me;
  for r in select id, title, boost_expires_at from public.marketplace_items
           where seller_id = v_me and is_boosted = true and boost_expires_at is not null
             and boost_expires_at < now() + interval '24 hours' loop
    perform public.notify_user(v_me, 'boost_expiry',
      case when r.boost_expires_at < now() then 'Boost expired: ' else 'Boost ending soon: ' end || r.title,
      'Boost ' || case when r.boost_expires_at < now() then 'ended ' else 'ends ' end
        || to_char(r.boost_expires_at, 'DD Mon HH24:MI') || '.',
      'classified', r.id, 'boost:' || r.id || ':' || to_char(r.boost_expires_at,'YYYY-MM-DD'));
  end loop;
  for r in select id, title, expires_at from public.marketplace_items
           where seller_id = v_me and coalesce(is_sold,false) = false
             and expires_at is not null and expires_at < now() + interval '48 hours' loop
    perform public.notify_user(v_me, 'classified_expiry',
      'Listing expiring: ' || r.title,
      'Expires ' || to_char(r.expires_at, 'DD Mon') || ' — renew or mark sold.',
      'classified', r.id, 'listing:' || r.id || ':' || to_char(r.expires_at,'YYYY-MM-DD'));
  end loop;
  for r in select id, title, expires_at from public.jobs
           where employer_id = v_me and expires_at is not null
             and expires_at < now() + interval '48 hours' loop
    perform public.notify_user(v_me, 'job_expiry', 'Job expiring: ' || r.title,
      'Expires ' || to_char(r.expires_at, 'DD Mon') || '.', 'job', r.id,
      'job:' || r.id || ':' || to_char(r.expires_at,'YYYY-MM-DD'));
  end loop;
  for r in select id, doc_number, due_date from public.business_documents
           where owner_id = v_me and doc_type = 'invoice' and status = 'sent'
             and due_date is not null and due_date < current_date loop
    perform public.notify_user(v_me, 'document_overdue',
      'Invoice overdue: ' || coalesce(r.doc_number,''),
      'Due ' || r.due_date || ' and still unpaid.', 'document', r.id,
      'overdue:' || r.id || ':' || r.due_date);
  end loop;
  select count(*) into v_after from public.notifications where user_id = v_me;
  return v_after - v_before;
end $$;
revoke all on function public.check_my_expiries() from public, anon;
grant execute on function public.check_my_expiries() to authenticated;

notify pgrst, 'reload schema';
