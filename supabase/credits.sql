-- Included credits ledger (2027-01-01).
-- Employer Pro: 4 Basic job credits/mo. Manufacturer: 1 Standard ad/mo.
-- Master Contractor: 2 classified boost credits/mo.
create table if not exists public.user_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null, credit_type text not null check (credit_type in ('job_basic','ad_standard','class_boost')),
  remaining int not null default 0 check (remaining >= 0),
  granted int not null default 0,
  source text not null default 'subscription',
  period_key text not null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, credit_type, period_key, source)
);
create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null, credit_type text not null,
  delta int not null, reason text not null, ref_id text,
  created_at timestamptz not null default now()
);
alter table public.user_credits enable row level security;
alter table public.credit_ledger enable row level security;
revoke all on public.user_credits, public.credit_ledger from anon, authenticated;
grant select, insert, update, delete on public.user_credits, public.credit_ledger to service_role;

create or replace function public.grant_credits(p_user uuid, p_type text, p_amount int, p_period text, p_expires timestamptz, p_source text default 'subscription')
returns int language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.user_credits (user_id, credit_type, remaining, granted, source, period_key, expires_at)
  values (p_user, p_type, p_amount, p_amount, p_source, p_period, p_expires)
  on conflict (user_id, credit_type, period_key, source) do nothing
  returning id into v_id;
  if v_id is not null then
    insert into public.credit_ledger (user_id, credit_type, delta, reason, ref_id)
    values (p_user, p_type, p_amount, 'grant:' || p_source, p_period);
  end if;
  return (select coalesce(sum(remaining),0) from public.user_credits
          where user_id = p_user and credit_type = p_type and (expires_at is null or expires_at > now()));
end $$;

-- Atomic consume: returns remaining balance, or -1 when no credit available.
create or replace function public.consume_credit(p_user uuid, p_type text, p_ref text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from public.user_credits
   where user_id = p_user and credit_type = p_type and remaining > 0
     and (expires_at is null or expires_at > now())
   order by expires_at asc nulls last, created_at asc
   limit 1 for update;
  if v_id is null then return -1; end if;
  update public.user_credits set remaining = remaining - 1 where id = v_id;
  insert into public.credit_ledger (user_id, credit_type, delta, reason, ref_id)
  values (p_user, p_type, -1, 'consume', p_ref);
  return (select coalesce(sum(remaining),0) from public.user_credits
          where user_id = p_user and credit_type = p_type and (expires_at is null or expires_at > now()));
end $$;

create or replace function public.adjust_credits(p_user uuid, p_type text, p_delta int, p_reason text default 'admin')
returns int language plpgsql security definer set search_path = '' as $$
declare v_left int := abs(p_delta); r record;
begin
  if p_delta > 0 then
    return public.grant_credits(p_user, p_type, p_delta,
      'admin-' || to_char(now(), 'YYYYMMDDHH24MISS'), now() + interval '32 days', 'admin');
  end if;
  for r in select id, remaining from public.user_credits
            where user_id = p_user and credit_type = p_type and remaining > 0
              and (expires_at is null or expires_at > now())
            order by expires_at asc nulls last for update loop
    exit when v_left <= 0;
    update public.user_credits set remaining = remaining - least(remaining, v_left) where id = r.id;
    v_left := v_left - least(r.remaining, v_left);
  end loop;
  insert into public.credit_ledger (user_id, credit_type, delta, reason)
  values (p_user, p_type, p_delta, p_reason);
  return (select coalesce(sum(remaining),0) from public.user_credits
          where user_id = p_user and credit_type = p_type and (expires_at is null or expires_at > now()));
end $$;
revoke all on function public.grant_credits(uuid,text,int,text,timestamptz,text),
  public.consume_credit(uuid,text,text), public.adjust_credits(uuid,text,int,text) from anon, authenticated;
grant execute on function public.grant_credits(uuid,text,int,text,timestamptz,text),
  public.consume_credit(uuid,text,text), public.adjust_credits(uuid,text,int,text) to service_role;
notify pgrst, 'reload schema';
