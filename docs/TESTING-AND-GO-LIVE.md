# Crafted — Full App Testing Plan & Go-Live Checklist

Owner: Declan. Environment: production test build `crafted-3k9.pages.dev`,
Supabase **Crafted IE** (eu-west-1), Stripe **TEST mode only** until sign-off.
Rule: no real-money switch, no real-user data deletion, no outreach without
Declan's explicit decision. Test data is labelled TEST and wiped before launch.

## 1. Test phases
| Phase | What | Exit criteria |
|---|---|---|
| 0 Smoke (every deploy) | Health endpoint, app loads logged-out/in, bundle is new build, no error boundary | All pass on Declan's phone after hard-refresh |
| 1 Functional (API/DB + UI) | Matrix in §4 | P0/P1 cases pass; failures logged with steps |
| 2 Roles & permissions | §3 role matrix, RLS negative tests | No cross-user data leak |
| 3 Payments (Stripe test) | §5 | Paid flows grant exactly once; refunds/cancel handled |
| 4 Devices/responsive | §2 | No overflow/clipping; 44px targets |
| 5 Beta (closed) | Phase 2 apprentices, then Sligo/north-west all trades | §8 sign-off metrics |
| 6 Go-live | §7 checklist | Every box ticked or risk accepted in writing |

## 2. Devices & browsers
Android Chrome (Declan's phone, primary), iPhone Safari, desktop Chrome/Edge,
tablet. Widths 320 / 360 / 390 / 768 / 1024 / 1440. Light + dark theme.
Check: header (location, bell, profile, radar badge), bottom nav (6 tabs),
profile sub-tabs (CV & Portfolio, Status & Tickets, Site Groups,
Business Tools, Plan & Account), modals, tables scroll inside cards,
camera capture + upload, PWA install/offline page, safe areas.

## 3. Roles
Guest · Apprentice · Qualified · Experienced tradesperson · Self-taught/handyman ·
Labourer/general operative · Retired · Employer/business · Supplier/manufacturer/
wholesaler (unverified → verified) · Training provider public-body (draft-only
until verified) · Training provider private (pay upfront) · Admin.
Status labels positive only; no status gates core features; credentials optional.

## 4. Functional test matrix (P0 = launch-blocking)
| Area | Cases |
|---|---|
| Auth | Register (each user type, duplicate name/handle, weak password), login, logout, session refresh/expiry message, forgot/reset password end-to-end via email, account deletion, suspended user blocked |
| Profile/CV | Edit profile, CV/portfolio, secondary trades, qualifications/tickets, availability, people search/filters, profile views (paid), location GPS vs manual town, distance correctness |
| Feed | Post text/photo (camera+upload), edit/delete own, like/comment, follow, groups routing, ads display, pagination, empty states |
| Jobs | Create draft-until-paid, edit, filters, apply/message, demand radar uses real listings only, expiry |
| Classifieds | Create **with and without photo** (category placeholder, no generic stock), multi-photo cover/reorder, free 3 / paid 10 photo limit (DB-enforced), edit, boost, sold, message seller, draft not public |
| Courses | Provider types, funding free/part/paid, draft-only until verified+plan, publish, filters, enrol link, edit/delete own, capped vs unlimited listings |
| Messages | Send/edit/delete own, delete chat for self, quick replies don't auto-send, enquiry context (classified/job/course), notifications |
| Groups | Create/join/post, member counts, header |
| Stolen radar | Create alert (free local / paid regional/national — **no broadcast before payment**), radius notify counts, sighting report → owner notification + DM, remove alert |
| Suppliers/providers | Self-serve signup, free profile + tracked free ad credit, verification queue approve/reject/revoke, public profile, directory filter, provider-public checkout locked until verified, invoice/PO-paid 12 months |
| Business Tools | Price Book CRUD + starter packs + quote picker qty (m/m²/each), pricing calculator → quote, materials estimator, tool register → stolen/sell, snags multi-item + client approval, variations approve/reject → invoice, customers, timesheets/mileage/expenses → invoice/CSV, receipts categories+custom, camera, timeframe filter, accountant PDF/CSV export, van stock → PO, cert expiry reminders, RAMS print, reminders, reviews |
| Documents | Quote/invoice/PO create/edit draft, locked when sent, duplicate to revise, **discount % and fixed € before VAT**, mixed VAT rates, reverse charge, RCT 0/20/35 + help text, share link read-only (no token/owner leak), accept/paid-claim, received Created/Received/All, view tracking, convert to invoice, print/PDF |
| Notifications | Bell badge/poll/mark read, message, document viewed/accepted/paid/overdue, stolen/sighting, classified sold, expiry, job application, comment/like/follow, verification, credits, payment receipt; private per user |
| Admin | Overview KPIs, users filter/bulk/CSV, content bulk, prices/offers/promo codes, benefit packages, verifications, system health, audit log; every control actually editable/trackable on phone |
| Tiers/offers/benefits | Prices VAT-inclusive, annual = 2 months free (editable), founding 50%/12mo first 100 claimed once on paid webhook, promo precedence/no stacking, credits grant/consume/expire/adjust, unlimited never shows 0, search priority, extra photos |
| Theme/icons | Light/dark contrast ≥ WCAG AA, Lucide icons consistent size/colour (no emoji icons), Business Tools icon matches Site Groups, no dark-card/black-text |
| Performance | Feed/classifieds pagination, image compression, media via storage (not DB rows), rate limits |

## 5. Payments (Stripe TEST, card 4242…)
Subscription monthly + annual, founding discount, promo % and free-month
(scaled on annual), one-off classified/job/boost/ad/stolen, webhook-only
entitlements (no URL-param grants), idempotent founding claim, credit grant on
paid + renewal invoice, billing history PDF/receipt email, VAT details sync,
portal cancel, failed payment handling, refund path. Then repeat §7 live smoke
with one real €0.99 purchase + refund after Declan approves live switch.

## 6. Security / RLS
Owner-only: documents, tool records, receipts, customers, messages.
Public only via token RPCs (document/snag/review), payload strips owner/token.
Recipient read by matching email, drafts hidden. Privileged columns
(plan/verified/boost/expiry/status) not client-writable. Storage scoped to user
folders. Admin endpoints 401/403 unauthenticated/non-admin. Rate limits on
uploads/checkout. No secrets in repo/bundle; rotate any leaked keys.
`npm audit` clean or accepted. Privacy: precise GPS never stored server-side.

## 7. Go-live checklist
- [ ] Custom SMTP configured; Supabase email confirmation back **on**; reset flow verified
- [ ] R2 public access/custom domain; `MEDIA_PUBLIC_BASE_URL` set; upload+display verified
- [ ] Rotate/revoke leaked keys in git history; migrate legacy Supabase keys to publishable/secret
- [ ] Budget alerts: Cloudflare, Supabase, Stripe; consider Supabase Pro (backups/no pause)
- [ ] Legal review: privacy, terms, refund/cancellation, VAT/RCT wording (not tax advice)
- [ ] Wipe ALL generated TEST profiles/listings/posts/courses/messages/documents/credits (Declan confirms scope)
- [ ] Decide old London + `crafted_old` Supabase projects (do not delete without approval)
- [ ] Final icons/splash, Firebase/APNs push, store accounts/listings, TestFlight/Play internal
- [ ] Stripe live keys + webhook + prices recreated live; one real purchase + refund smoke test
- [ ] Domain + SSL, support email, status/health monitoring, backup restore drill
- [ ] Admin account secured (strong password, 2FA where available)

## 8. Beta rollout & sign-off
Closed beta: Declan's Phase 2 apprentices → fix P0/P1 → Sligo/north-west
all-trades wave → county-by-county (density first, not global launch) → UK pack
only when GBP/legal/credentials ready.
Sign-off criteria: matrix P0 100%, P1 ≥95% with workarounds, zero known data
leaks, paid test checkout end-to-end, Declan phone check of every tab passed,
go-live checklist complete, rollback = previous Cloudflare deployment + Stripe
test-mode revert documented.
