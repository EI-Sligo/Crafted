-- Annual billing + invoices/receipts (2027-01-02, idempotent).
-- Annual = monthly x (12 - annual_months_free); default 2 months free (10x).
-- Admin edits annual_months_free / annual_enabled per plan in Prices.
alter table public.pricing add column if not exists annual_months_free int not null default 2
  check (annual_months_free between 0 and 11);
alter table public.pricing add column if not exists annual_enabled boolean not null default true;

-- Editable VAT-invoice identity, synced to the Stripe customer so it
-- prints on Stripe invoices/receipts. Owner-editable via /api/billing/details.
alter table public.profiles add column if not exists billing_name text;
alter table public.profiles add column if not exists billing_email text;
alter table public.profiles add column if not exists billing_address_line1 text;
alter table public.profiles add column if not exists billing_address_line2 text;
alter table public.profiles add column if not exists billing_city text;
alter table public.profiles add column if not exists billing_postcode text;
alter table public.profiles add column if not exists billing_country text default 'IE';
alter table public.profiles add column if not exists billing_vat_number text;

-- Track subscription interval + period end for the monthly credit drip
-- (annual subscribers receive included credits month by month).
alter table public.stripe_entitlements add column if not exists billing_interval text;
alter table public.stripe_entitlements add column if not exists current_period_end timestamptz;

notify pgrst, 'reload schema';
