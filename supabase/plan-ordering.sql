-- Plan display ordering: plans render grouped by type (Homeowner,
-- Tradesperson, Employer, Supplier/Manufacturer, Training Provider),
-- cheapest first within each group. sort_order is the admin-editable
-- tie-break for equal-priced plans, seeded in price order.
alter table public.pricing add column if not exists sort_order int not null default 0;
update public.pricing set sort_order = case product_id
  when 'homeowner_free' then 10
  when 'apprentice_sponsor' then 20
  when 'master_contractor' then 30
  when 'bus_tier_2' then 40
  when 'bus_tier_3' then 50
  when 'provider_public' then 60
  when 'provider_private' then 70
  else sort_order end
where product_id in ('homeowner_free','apprentice_sponsor','master_contractor','bus_tier_2','bus_tier_3','provider_public','provider_private');
