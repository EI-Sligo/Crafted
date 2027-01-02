-- Business Tools QA fixes (2027-01-02 deep test, part B).
-- 1) Variation share links were dead: get_shared_tool only served
--    snag/review_request, so PublicToolPage could never load a variation.
create or replace function public.get_shared_tool(p_token uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype; v_owner text;
begin
  select * into r from public.tool_records
   where share_token=p_token and share_enabled=true
     and kind in('snag','review_request','variation');
  if not found then return null; end if;
  update public.tool_records set view_count=view_count+1 where id=r.id;
  select name into v_owner from public.profiles where id=r.owner_id;
  return jsonb_build_object('kind',r.kind,'title',r.title,'data',r.data,
    'status',r.status,'ownerName',coalesce(v_owner,'A tradesperson'),
    'createdAt',r.created_at);
end $$;
revoke all on function public.get_shared_tool(uuid) from public;
grant execute on function public.get_shared_tool(uuid) to anon, authenticated;

-- 2) Received-document actions: only a SENT quotation can be accepted
--    (not cancelled/paid/already-accepted), only a sent/overdue invoice
--    can be claimed paid. Record who/when on acceptance.
create or replace function public.recipient_doc_action(p_id uuid, p_action text)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.business_documents%rowtype; v_email text := lower(coalesce(auth.jwt()->>'email',''));
begin
  select * into r from public.business_documents where id=p_id;
  if not found or lower(coalesce(r.client_email,'')) <> v_email then
    return false;
  end if;
  if p_action='accept' and r.doc_type='quotation' and r.status='sent' then
    update public.business_documents
       set status='accepted', accepted_by=v_email, accepted_at=now(), updated_at=now()
     where id=r.id;
    perform public.notify_user(r.owner_id,'document_accepted',
      'Quotation accepted: '||coalesce(r.doc_number,''),
      v_email||' accepted your quotation.','document',r.id,'doc-accept:'||r.id);
    return true;
  elsif p_action='paid_claim' and r.doc_type='invoice' and r.status in('sent','overdue') then
    perform public.notify_user(r.owner_id,'document_paid_claim',
      'Client says invoice paid: '||coalesce(r.doc_number,''),
      v_email||' says they have paid — check and mark paid.','document',r.id,
      'doc-paid-claim:'||r.id||':'||to_char(now(),'YYYY-MM-DD'));
    return true;
  end if;
  return false;
end $$;
revoke all on function public.recipient_doc_action(uuid,text) from public,anon;
grant execute on function public.recipient_doc_action(uuid,text) to authenticated;

-- 3) Sent-document lock: no regression to draft (which then allowed
--    editing lines on a paid/accepted document), and acceptance/token/
--    numbering/client-email fields are immutable once sent.
create or replace function public.bizdoc_lock_sent() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if old.status in('sent','accepted','paid','overdue')
  and auth.uid() is not null and auth.uid()=old.owner_id then
  if new.status='draft' then
    raise exception 'document_locked: a sent document cannot go back to draft — duplicate it to revise';
  end if;
  if new.line_items is distinct from old.line_items or new.doc_type is distinct from old.doc_type
   or new.reverse_charge is distinct from old.reverse_charge or new.rct_rate is distinct from old.rct_rate
   or new.discount_type is distinct from old.discount_type or new.discount_value is distinct from old.discount_value
   or new.terms is distinct from old.terms
   or new.client_name is distinct from old.client_name or new.business_name is distinct from old.business_name
   or new.client_email is distinct from old.client_email
   or new.doc_number is distinct from old.doc_number
   or new.share_token is distinct from old.share_token
   or new.owner_id is distinct from old.owner_id
   or new.accepted_by is distinct from old.accepted_by
   or new.accepted_at is distinct from old.accepted_at
   or new.acceptance_hash is distinct from old.acceptance_hash then
    raise exception 'document_locked: a sent document cannot be edited — duplicate it to revise';
  end if;
 end if;
 new.updated_at:=now(); return new;
end $$;

-- 4) Homeowner limits server-side: Business Tools records/documents are
--    for tradesperson/business accounts. UI already hides them; RLS now
--    also refuses direct API inserts/updates from homeowner accounts.
--    (Received-document read policy is untouched.)
create or replace function public.is_homeowner_account() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles
                where id=auth.uid() and account_type='homeowner');
$$;
revoke all on function public.is_homeowner_account() from public, anon;
grant execute on function public.is_homeowner_account() to authenticated;
drop policy if exists tool_records_owner_all on public.tool_records;
create policy tool_records_owner_all on public.tool_records for all to authenticated
  using(owner_id=auth.uid())
  with check(owner_id=auth.uid() and not public.is_homeowner_account());
drop policy if exists bizdocs_owner_all on public.business_documents;
create policy bizdocs_owner_all on public.business_documents for all to authenticated
  using(owner_id=auth.uid())
  with check(owner_id=auth.uid() and not public.is_homeowner_account());
notify pgrst,'reload schema';
