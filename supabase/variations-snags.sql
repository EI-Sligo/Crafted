-- Job Variations/Extras + per-item snag sign-off.
alter table public.tool_records drop constraint if exists tool_records_kind_check;
alter table public.tool_records add constraint tool_records_kind_check
  check(kind in('tool','snag','customer','timesheet','mileage','expense','cert','stock','reminder','review_request','rams','price_item','expense_category','variation'));

create or replace function public.decide_shared_variation(p_token uuid,p_name text,p_approve boolean)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype;
begin
  if coalesce(trim(p_name),'')='' then return false; end if;
  select * into r from public.tool_records where share_token=p_token and share_enabled and kind='variation';
  if not found or r.status<>'pending' then return false; end if;
  update public.tool_records set
    status=case when p_approve then 'approved' else 'rejected' end, updated_at=now(),
    data=data||jsonb_build_object('decidedBy',trim(p_name),'decidedAt',now(),'decision',case when p_approve then 'approved' else 'rejected' end)
   where id=r.id;
  perform public.notify_user(r.owner_id,'variation_decision',
    (case when p_approve then 'Variation approved: ' else 'Variation rejected: ' end)||r.title,
    trim(p_name)||(case when p_approve then ' approved the extra work — you can proceed and add it to the invoice.' else ' rejected the variation.' end),
    'tools',r.id,'variation:'||r.id);
  return true;
end $$;
revoke all on function public.decide_shared_variation(uuid,text,boolean) from public;
grant execute on function public.decide_shared_variation(uuid,text,boolean) to anon, authenticated;

create or replace function public.signoff_shared_snag_item(p_token uuid,p_index int,p_name text)
returns boolean language plpgsql security definer set search_path=public as $$
declare r public.tool_records%rowtype; v_items jsonb; v_all boolean;
begin
  if coalesce(trim(p_name),'')='' then return false; end if;
  select * into r from public.tool_records where share_token=p_token and share_enabled and kind='snag';
  if not found then return false; end if;
  v_items:=coalesce(r.data->'items','[]'::jsonb);
  if jsonb_typeof(v_items)<>'array' or p_index<0 or p_index>=jsonb_array_length(v_items) then return false; end if;
  v_items:=jsonb_set(v_items,array[p_index::text,'status'],'"approved"'::jsonb);
  v_items:=jsonb_set(v_items,array[p_index::text,'approvedBy'],to_jsonb(trim(p_name)));
  select bool_and(coalesce(x->>'status','')='approved') into v_all from jsonb_array_elements(v_items) x;
  update public.tool_records set data=data||jsonb_build_object('items',v_items),
    status=case when v_all then 'signed_off' else status end, updated_at=now() where id=r.id;
  perform public.notify_user(r.owner_id,'snag_item_signoff',
    'Snag item approved: '||r.title,
    trim(p_name)||' approved a snag item'||(case when v_all then ' — list fully signed off.' else '.' end),
    'tools',r.id,'snag-item:'||r.id||':'||p_index);
  return true;
end $$;
revoke all on function public.signoff_shared_snag_item(uuid,int,text) from public;
grant execute on function public.signoff_shared_snag_item(uuid,int,text) to anon, authenticated;
notify pgrst,'reload schema';
