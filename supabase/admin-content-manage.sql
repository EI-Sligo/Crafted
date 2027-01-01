-- Admin content manage: boost/draft/expiry fields where missing.
alter table public.jobs add column if not exists expires_at timestamptz;
alter table public.marketplace_items add column if not exists expires_at timestamptz;
alter table public.courses add column if not exists expires_at timestamptz;
alter table public.courses add column if not exists status text not null default 'active' check (status in ('draft','active'));
alter table public.courses add column if not exists is_boosted boolean not null default false;
alter table public.posts add column if not exists expires_at timestamptz;
alter table public.posts add column if not exists status text not null default 'active' check (status in ('draft','active'));
alter table public.posts add column if not exists is_boosted boolean not null default false;
alter table public.stolen_gear_alerts add column if not exists expires_at timestamptz;
alter table public.stolen_gear_alerts add column if not exists is_boosted boolean not null default false;
alter table public.stolen_gear_alerts drop constraint if exists stolen_gear_alerts_status_check;
alter table public.stolen_gear_alerts add constraint stolen_gear_alerts_status_check check (status in ('ACTIVE_ALERT','RECOVERED','INVESTIGATING','draft'));
notify pgrst, 'reload schema';
