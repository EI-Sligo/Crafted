# Crafted pricing

Prices include VAT where applicable (Stripe `tax_behavior: inclusive`).
The server catalogue in `functions/_lib.ts` is the source of truth; the
client only sends a product id.

## Training providers (Courses Hub)

No provider type is free (approved 2027-01-01):

| Provider type | Plan | Price |
| --- | --- | --- |
| SOLAS / state agency | `provider_public` (reduced rate) | €19.99/month |
| ETB | `provider_public` (reduced rate) | €19.99/month |
| Technological university / college | `provider_public` (reduced rate) | €19.99/month |
| Private training provider | `provider_private` | €49.99/month |

- Listing or editing a course requires an active provider subscription
  (enforced in the UI and by RLS, schema §18). Existing courses stay
  visible if a subscription lapses; owners can always delete.
- Course enrolment fees are the provider's own business: courses may be
  free, part-funded or paid for learners, and Crafted does not take
  course payments.
- **Verification:** self-declared state/ETB/TU providers are
  `pending_verification`. They must not be shown with a verified badge.
  An admin verifies identity manually (official email domain, institution
  listing, etc.) and sets `provider_status = 'verified'` via direct SQL /
  service role. Users cannot set their own plan, expiry or verified
  status (database trigger, schema §18).

## Other subscriptions

| Plan | Product | Price |
| --- | --- | --- |
| Employer Pro | `bus_tier_2` | €29.99/month |
| Apprentice Sponsor | `apprentice_sponsor` | €9.99/month |
| Manufacturer Showcase | `bus_tier_3` | €49.99/month |
| Master Contractor | `master_contractor` | €19.99/month |

Cancelling one subscription revokes only that plan's entitlement; it does
not clear other plans (e.g. cancelling Employer Pro keeps a provider plan).

## Pay-as-you-go (approved 2027-01-01)

| Product | Price |
| --- | --- |
| Classified standard 30 days (`class_tier_1`) | €0.99 |
| Classified boost 7 days (`class_tier_2`) | €2.99 |
| Classified premium showcase 14 days (`class_tier_3`) | €4.99 |
| Job basic 14 days (`job_tier_1`) | €4.99 |
| Job Priority 30 days (`job_tier_2`) | €9.99 |
| Job Pro Blast 60 days (`job_tier_3`) | €19.99 |
| Stolen local (`stolen_tier_1`) | Free |
| Stolen regional (`stolen_tier_2`) | €4.99 |
| Stolen national (`stolen_tier_3`) | €9.99 |
| Feed ad 7 days (`ad_tier_1`) | €19.99 |
| Feed ad featured 30 days (`ad_tier_2`) | €49.99 |

Admin Prices (public.pricing) override the catalogue at checkout.
