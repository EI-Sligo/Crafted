-- Business documents: quotations, invoices, purchase orders. Owner-only; public via token RPC.
create extension if not exists pgcrypto;
create table if not exists public.business_documents(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 doc_type text not null check(doc_type in('quotation','invoice','purchase_order')),
 doc_number text,
 status text not null default 'draft' check(status in('draft','sent','accepted','paid','overdue','cancelled')),
 issue_date date not null default current_date,
 due_date date,
 business_name text, business_address text, business_email text, business_phone text, business_vat_number text,
 client_name text, client_address text, client_email text, client_phone text, client_vat_number text,
 line_items jsonb not null default '[]'::jsonb,
 currency text not null default 'EUR',
 reverse_charge boolean not null default false,
 rct_rate numeric not null default 0 check(rct_rate>=0 and rct_rate<=100),
 discount_type text not null default 'none' check(discount_type in('none','percent','fixed')),
 discount_value numeric not null default 0 check(discount_value>=0 and (discount_type<>'percent' or discount_value<=100)),
 rct_note text, notes text, terms text, reference text,
 share_token uuid not null default gen_random_uuid(),
 share_enabled boolean not null default true,
 view_count int not null default 0, last_viewed_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(owner_id,doc_number)
);
create index if not exists idx_bizdocs_owner on public.business_documents(owner_id,created_at desc);
create unique index if not exists idx_bizdocs_token on public.business_documents(share_token);
alter table public.business_documents enable row level security;
drop policy if exists bizdocs_owner_all on public.business_documents;
create policy bizdocs_owner_all on public.business_documents for all to authenticated
 using(owner_id=auth.uid()) with check(owner_id=auth.uid());
revoke all on public.business_documents from anon;
grant select,insert,update,delete on public.business_documents to authenticated;
create or replace function public.bizdoc_before_insert() returns trigger language plpgsql as $$
declare n int; p text;
begin
 p:=case new.doc_type when 'quotation' then 'QUO' when 'invoice' then 'INV' else 'PO' end;
 if new.doc_number is null or btrim(new.doc_number)='' then
   select count(*)+1 into n from public.business_documents where owner_id=new.owner_id and doc_type=new.doc_type;
   new.doc_number:=p||'-'||to_char(now(),'YYYY')||'-'||lpad(n::text,4,'0');
   while exists(select 1 from public.business_documents where owner_id=new.owner_id and doc_number=new.doc_number) loop
     n:=n+1; new.doc_number:=p||'-'||to_char(now(),'YYYY')||'-'||lpad(n::text,4,'0');
   end loop;
 end if;
 new.updated_at:=now(); return new;
end $$;
drop trigger if exists trg_bizdoc_insert on public.business_documents;
create trigger trg_bizdoc_insert before insert on public.business_documents for each row execute function public.bizdoc_before_insert();
create or replace function public.get_public_document(p_token uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare d public.business_documents;
begin
 update public.business_documents set view_count=view_count+1,last_viewed_at=now()
  where share_token=p_token and share_enabled=true and status<>'draft' returning * into d;
 if d.id is null then return null; end if;
 return to_jsonb(d)-'owner_id';
end $$;
revoke all on function public.get_public_document(uuid) from public;
grant execute on function public.get_public_document(uuid) to anon,authenticated;
