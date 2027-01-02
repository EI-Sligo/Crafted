-- Two-step acceptance record: who agreed, when, to exactly what (hash snapshot).
create extension if not exists pgcrypto;
create table if not exists public.acceptances(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 subject_type text not null check(subject_type in('document','tool_record')),
 subject_id uuid not null,
 action text not null,
 signer_name text not null,
 agreed boolean not null default true,
 terms_snapshot text,
 document_snapshot jsonb not null,
 version_hash text not null,
 user_agent text,
 ip_address text,
 created_at timestamptz not null default now()
);
create index if not exists idx_acceptances_owner on public.acceptances(owner_id,created_at desc);
create index if not exists idx_acceptances_subject on public.acceptances(subject_type,subject_id);
alter table public.acceptances enable row level security;
drop policy if exists acceptances_owner_read on public.acceptances;
create policy acceptances_owner_read on public.acceptances for select to authenticated using(owner_id=auth.uid());
revoke all on public.acceptances from anon;
grant select on public.acceptances to authenticated;

alter table public.business_documents
 add column if not exists accepted_by text,
 add column if not exists accepted_at timestamptz,
 add column if not exists acceptance_hash text;

create or replace function public.acceptance_ip() returns text language plpgsql stable as $$
declare h jsonb;
begin
 begin h:=current_setting('request.headers',true)::jsonb; exception when others then return null; end;
 return coalesce(h->>'cf-connecting-ip', split_part(coalesce(h->>'x-forwarded-for',''),',',1), h->>'x-real-ip');
end $$;

create or replace function public.record_acceptance(p_owner uuid,p_type text,p_id uuid,p_action text,p_name text,p_terms text,p_snapshot jsonb,p_ua text)
returns text language plpgsql security definer set search_path=public as $$
declare v_hash text;
begin
 v_hash:=encode(extensions.digest(coalesce(p_snapshot::text,'')||'|'||coalesce(p_terms,''),'sha256'),'hex');
 insert into public.acceptances(owner_id,subject_type,subject_id,action,signer_name,agreed,terms_snapshot,document_snapshot,version_hash,user_agent,ip_address)
 values(p_owner,p_type,p_id,p_action,trim(p_name),true,p_terms,p_snapshot,v_hash,left(coalesce(p_ua,''),500),nullif(public.acceptance_ip(),''));
 return v_hash;
end $$;
revoke all on function public.record_acceptance(uuid,text,uuid,text,text,text,jsonb,text) from public,anon,authenticated;
revoke all on function public.acceptance_ip() from public,anon,authenticated;

-- Quotation acceptance (two-step enforced: full name + agree)
drop function if exists public.accept_public_document(uuid);
create or replace function public.accept_public_document(p_token uuid,p_name text default '',p_agreed boolean default false,p_user_agent text default '',p_terms text default '')
returns jsonb language plpgsql security definer set search_path=public as $$
declare d public.business_documents; v_hash text;
begin
 if not coalesce(p_agreed,false) or coalesce(array_length(regexp_split_to_array(trim(coalesce(p_name,'')),'\s+'),1),0)<2 then
   return jsonb_build_object('ok',false,'error','Please type your full name and tick the agreement box.'); end if;
 select * into d from public.business_documents where share_token=p_token and doc_type='quotation' and status='sent';
 if d.id is null then return jsonb_build_object('ok',false,'error','Only a sent quotation can be accepted from its shared link.'); end if;
 v_hash:=public.record_acceptance(d.owner_id,'document',d.id,'accept',p_name,coalesce(nullif(p_terms,''),d.terms),to_jsonb(d)-'share_token',p_user_agent);
 update public.business_documents set status='accepted',accepted_by=trim(p_name),accepted_at=now(),acceptance_hash=v_hash,updated_at=now() where id=d.id;
 return jsonb_build_object('ok',true,'status','accepted','doc_number',d.doc_number,'accepted_by',trim(p_name),'version_hash',v_hash);
end $$;
revoke all on function public.accept_public_document(uuid,text,boolean,text,text) from public;
grant execute on function public.accept_public_document(uuid,text,boolean,text,text) to anon,authenticated;

-- Variation decision
drop function if exists public.decide_shared_variation(uuid,text,boolean);
create or replace function public.decide_shared_variation(p_token uuid,p_name text,p_approve boolean,p_agreed boolean default false,p_user_agent text default '',p_terms text default '')
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype; v_hash text;
begin
 if not coalesce(p_agreed,false) or coalesce(array_length(regexp_split_to_array(trim(coalesce(p_name,'')),'\s+'),1),0)<2 then return false; end if;
 select * into r from public.tool_records where share_token=p_token and share_enabled and kind='variation';
 if not found or r.status<>'pending' then return false; end if;
 v_hash:=public.record_acceptance(r.owner_id,'tool_record',r.id,case when p_approve then 'approve' else 'reject' end,p_name,p_terms,to_jsonb(r)-'share_token',p_user_agent);
 update public.tool_records set status=case when p_approve then 'approved' else 'rejected' end,updated_at=now(),
  data=data||jsonb_build_object('decidedBy',trim(p_name),'decidedAt',now(),'decision',case when p_approve then 'approved' else 'rejected' end,'acceptanceHash',v_hash)
  where id=r.id;
 perform public.notify_user(r.owner_id,'variation_decision',
  (case when p_approve then 'Variation approved: ' else 'Variation rejected: ' end)||r.title,
  trim(p_name)||(case when p_approve then ' approved the extra work — you can proceed and add it to the invoice.' else ' rejected the variation.' end),
  'tools',r.id,'variation:'||r.id);
 return true;
end $$;
revoke all on function public.decide_shared_variation(uuid,text,boolean,boolean,text,text) from public;
grant execute on function public.decide_shared_variation(uuid,text,boolean,boolean,text,text) to anon,authenticated;

-- Snag item + whole list sign-off
drop function if exists public.signoff_shared_snag_item(uuid,int,text);
create or replace function public.signoff_shared_snag_item(p_token uuid,p_index int,p_name text,p_agreed boolean default false,p_user_agent text default '',p_terms text default '')
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype; v_items jsonb; v_all boolean; v_hash text;
begin
 if not coalesce(p_agreed,false) or coalesce(array_length(regexp_split_to_array(trim(coalesce(p_name,'')),'\s+'),1),0)<2 then return false; end if;
 select * into r from public.tool_records where share_token=p_token and share_enabled and kind='snag';
 if not found then return false; end if;
 v_items:=coalesce(r.data->'items','[]'::jsonb);
 if jsonb_typeof(v_items)<>'array' or p_index<0 or p_index>=jsonb_array_length(v_items) then return false; end if;
 v_hash:=public.record_acceptance(r.owner_id,'tool_record',r.id,'snag_item_approve',p_name,p_terms,jsonb_build_object('record',to_jsonb(r)-'share_token','item_index',p_index,'item',v_items->p_index),p_user_agent);
 v_items:=jsonb_set(v_items,array[p_index::text,'status'],'"approved"'::jsonb);
 v_items:=jsonb_set(v_items,array[p_index::text,'approvedBy'],to_jsonb(trim(p_name)));
 v_items:=jsonb_set(v_items,array[p_index::text,'approvedAt'],to_jsonb(now()));
 v_items:=jsonb_set(v_items,array[p_index::text,'acceptanceHash'],to_jsonb(v_hash));
 select bool_and(coalesce(x->>'status','')='approved') into v_all from jsonb_array_elements(v_items) x;
 update public.tool_records set data=data||jsonb_build_object('items',v_items),
  status=case when v_all then 'signed_off' else status end,updated_at=now() where id=r.id;
 perform public.notify_user(r.owner_id,'snag_item_signoff','Snag item approved: '||r.title,
  trim(p_name)||' approved a snag item'||(case when v_all then ' — list fully signed off.' else '.' end),
  'tools',r.id,'snag-item:'||r.id||':'||p_index);
 return true;
end $$;
revoke all on function public.signoff_shared_snag_item(uuid,int,text,boolean,text,text) from public;
grant execute on function public.signoff_shared_snag_item(uuid,int,text,boolean,text,text) to anon,authenticated;

-- Whole snag sign-off: find existing signature first (may vary); create agreed version
drop function if exists public.signoff_shared_snag(uuid,text);
create or replace function public.signoff_shared_snag(p_token uuid,p_name text,p_agreed boolean default false,p_user_agent text default '',p_terms text default '')
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype; v_hash text; v_items jsonb;
begin
 if not coalesce(p_agreed,false) or coalesce(array_length(regexp_split_to_array(trim(coalesce(p_name,'')),'\s+'),1),0)<2 then return false; end if;
 select * into r from public.tool_records where share_token=p_token and share_enabled and kind='snag';
 if not found or r.status='signed_off' then return false; end if;
 v_hash:=public.record_acceptance(r.owner_id,'tool_record',r.id,'signoff',p_name,p_terms,to_jsonb(r)-'share_token',p_user_agent);
 v_items:=coalesce(r.data->'items','[]'::jsonb);
 if jsonb_typeof(v_items)='array' then
  select coalesce(jsonb_agg(x||jsonb_build_object('status','approved','approvedBy',trim(p_name),'approvedAt',now())),'[]'::jsonb)
   into v_items from jsonb_array_elements(v_items) x;
 end if;
 update public.tool_records set status='signed_off',updated_at=now(),
  data=data||jsonb_build_object('items',v_items,'signedOffBy',trim(p_name),'signedOffAt',now(),'acceptanceHash',v_hash)
  where id=r.id;
 perform public.notify_user(r.owner_id,'snag_signoff','Snag list signed off: '||r.title,
  trim(p_name)||' signed off the snag list.','tools',r.id,'snag-signoff:'||r.id);
 return true;
end $$;
revoke all on function public.signoff_shared_snag(uuid,text,boolean,text,text) from public;
grant execute on function public.signoff_shared_snag(uuid,text,boolean,text,text) to anon,authenticated;

-- Lock discount + terms on sent documents too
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
notify pgrst,'reload schema';
