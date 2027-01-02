-- Received quotations/invoices/POs: recipient (client_email = auth email)
-- can read, accept a quotation, or notify owner they have paid. Read-only else.
drop policy if exists bizdocs_recipient_read on public.business_documents;
create policy bizdocs_recipient_read on public.business_documents for select to authenticated
  using (lower(coalesce(client_email,'')) = lower(coalesce(auth.jwt()->>'email',''))
         and status <> 'draft');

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
notify pgrst,'reload schema';
