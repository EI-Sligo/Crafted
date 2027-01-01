# Crafted infrastructure (PR #7)

## Architecture
- **Cloudflare Pages**: static Vite build + Pages Functions in `functions/api/`
  (Stripe, push tokens, account deletion, media uploads). No Express server
  or JSON-file database in production; `server.ts` remains for local dev only.
- **Cloudflare R2** bucket `crafted-media` (binding `MEDIA`): user images/video.
  Zero egress fees. Public URL base in `MEDIA_PUBLIC_BASE_URL`
  (custom domain or r2.dev URL). Fallback: Supabase Storage bucket `media`.
- **Supabase**: Auth, Postgres + RLS, entitlements, push tokens. Confirm the
  project is in a named EU region (Ireland/Paris/Frankfurt) for GDPR; move to
  Pro at public launch (backups, no pausing).
- **Stripe**: webhook is the only entitlement source. Point the webhook at
  `https://<your-domain>/api/stripe/webhook` with events
  checkout.session.completed, customer.subscription.updated,
  customer.subscription.deleted, invoice.payment_failed.

## Declan's setup checklist
1. Cloudflare Pages project: build `bun install --frozen-lockfile` + `bun run build`.
2. Create R2 bucket `crafted-media` in the **EU jurisdiction** (`wrangler r2 bucket create crafted-media --jurisdiction=eu`); bind as `MEDIA` with `jurisdiction = "eu"` in wrangler.toml (without it, Pages looks in the default jurisdiction and deploy fails with "R2 bucket 'crafted-media' not found");
   enable public access via custom domain; set `MEDIA_PUBLIC_BASE_URL`.
3. Pages secrets/vars: SUPABASE_URL, SUPABASE_ANON_KEY,
   SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
   APP_ORIGIN, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY,
   VITE_STRIPE_PUBLISHABLE_KEY. Never commit real values.
4. Supabase SQL: run SUPABASE_SCHEMA.md §8 (security), §10 (CV), §11
   (push_tokens, indexes, media bucket), §12 (inclusive trade status).
   Create Storage bucket `media` (public read).
5. Stripe webhook URL updated to the Pages domain (above).
6. Migrate legacy base64 images:
   `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/migrateBase64Images.mjs`
   (dry-run), then re-run with `--apply`; resumable.
7. Budget alerts: Cloudflare billing alerts, Supabase usage alerts,
   Stripe dispute alerts. Review monthly: egress, storage GB, MAU, Workers requests.

## Cost controls in code
- Images compressed client-side (≤1600px + 400px thumbnail), uploads capped
  (image 2MB, video 15MB/30s), no base64 in live database rows.
- All list queries paginated (20/page), explicit columns, DB indexes (§11).
- API rate limits per IP/route (stricter on uploads/checkout); body size caps.
- Immutable cache headers on uploaded media and hashed static assets.
