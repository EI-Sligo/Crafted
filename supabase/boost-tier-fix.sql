-- Boost activation fix (idempotent).
-- Root cause: marketplace_items.tier check allows standard/featured/premium
-- only, but the Stripe webhook set tier='boosted', so the whole entitlement
-- PATCH was rejected and paid boosts never activated. Code now maps to
-- 'featured'; this widens the constraint anyway and backfills boosts that
-- were paid for (active class_tier_2/3 entitlements) but never applied.
begin;

alter table public.marketplace_items
  drop constraint if exists marketplace_items_tier_check;
alter table public.marketplace_items
  add constraint marketplace_items_tier_check
  check (tier in ('standard', 'featured', 'boosted', 'premium'));

-- Backfill: apply still-valid paid boosts from recorded entitlements.
update public.marketplace_items m
set status = 'active',
    is_boosted = true,
    tier = case when e.product_id = 'class_tier_3' then 'premium' else 'featured' end,
    boost_expires_at = e.updated_at + case when e.product_id = 'class_tier_3'
      then interval '14 days' else interval '7 days' end
from public.stripe_entitlements e
where e.item_id = m.id::text
  and e.user_id = m.seller_id
  and e.product_id in ('class_tier_2', 'class_tier_3')
  and e.status = 'active'
  and e.updated_at + case when e.product_id = 'class_tier_3'
      then interval '14 days' else interval '7 days' end > now()
  and (m.is_boosted is distinct from true or m.boost_expires_at is null);

notify pgrst, 'reload schema';

commit;
