-- Accountant packs: stored as tool_records kind='accountant_pack' (owner-only RLS).
-- Public read-only share via token, only when share_enabled.
create or replace function public.get_shared_accountant_pack(p_token uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r public.tool_records%rowtype; v_owner text;
begin
  select * into r from public.tool_records
   where share_token = p_token and kind = 'accountant_pack' and share_enabled = true;
  if not found then return null; end if;
  select name into v_owner from public.profiles where id = r.owner_id;
  update public.tool_records set view_count = view_count + 1 where id = r.id;
  return jsonb_build_object('kind', r.kind, 'title', r.title, 'status', r.status,
    'data', r.data, 'ownerName', coalesce(v_owner, ''), 'created_at', r.created_at);
end $$;
revoke all on function public.get_shared_accountant_pack(uuid) from public;
grant execute on function public.get_shared_accountant_pack(uuid) to anon, authenticated;
alter table public.tool_records drop constraint if exists tool_records_kind_check;
alter table public.tool_records add constraint tool_records_kind_check check (kind = any (array[
 'tool','snag','customer','timesheet','mileage','expense','cert','stock','reminder',
 'review_request','rams','price_item','expense_category','variation','job','accountant_pack']));
