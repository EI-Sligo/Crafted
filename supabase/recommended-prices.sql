-- Declan-approved recommended prices 2027-01-01 (VAT-inclusive).
alter table public.pricing drop constraint if exists pricing_amount_cents_check;
alter table public.pricing add constraint pricing_amount_cents_check check (amount_cents >= 0 and amount_cents <= 1000000);
update public.pricing set amount_cents = case product_id
  when 'apprentice_sponsor' then 999
  when 'master_contractor' then 1999
  when 'bus_tier_2' then 2999
  when 'bus_tier_3' then 4999
  when 'provider_public' then 1999
  when 'provider_private' then 4999
  when 'class_tier_1' then 99
  when 'class_tier_2' then 299
  when 'job_tier_1' then 499
  when 'job_tier_2' then 999
  when 'job_tier_3' then 1999
  when 'stolen_tier_1' then 0
  when 'stolen_tier_2' then 499
  when 'stolen_tier_3' then 999
  when 'ad_tier_1' then 1999
  when 'ad_tier_2' then 4999
  else amount_cents end,
  vat_inclusive = true, active = true, updated_at = now()
where product_id in ('apprentice_sponsor','master_contractor','bus_tier_2','bus_tier_3','provider_public','provider_private','class_tier_1','class_tier_2','job_tier_1','job_tier_2','job_tier_3','stolen_tier_1','stolen_tier_2','stolen_tier_3','ad_tier_1','ad_tier_2');
