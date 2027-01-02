// Cloudflare Pages Functions API — production home for /api/*.
// Replaces the Express server in production (server.ts is local-dev only).
// No JSON-file database: content lives in Supabase, media in R2.
// Security invariants (PR #1): JWT-verified user id, server price catalogue,
// webhook-only entitlements, owner checks, fixed APP_ORIGIN redirects.
import { PRICE_CATALOGUE, validateUpload, rateLimit, verifyStripeSignature, formEncode, cataloguePricingRows, validatePricingInput, OFFERING_DEFAULTS, annualAmountCents, type PricingRow } from '../_lib';

type Env = Record<string, any>;
const rl = new Map<string, { count: number; reset: number }>();
const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function authUser(env: Env, req: Request): Promise<{ id: string; email?: string } | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u: any = await r.json();
  return u?.id ? { id: u.id, email: u.email } : null;
}
async function sb(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, 'content-type': 'application/json', prefer: 'return=representation,resolution=merge-duplicates', ...(init.headers || {}) },
  });
}
async function stripeApi(env: Env, path: string, params?: Record<string, string|number|undefined>, method = 'POST'): Promise<any> {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: method === 'GET' ? undefined : formEncode(params || {}),
  });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error?.message || `Stripe ${r.status}`);
  return data;
}
async function readJson(req: Request): Promise<any> {
  const text = await req.text();
  if (text.length > 1_000_000) throw new Error('body_too_large');
  return text ? JSON.parse(text) : {};
}
const CREDIT_GRANTS: Record<string, { type: string; amount: number }> = {
  bus_tier_2: { type: 'job_basic', amount: 4 },
  bus_tier_3: { type: 'ad_standard', amount: 1 },
  master_contractor: { type: 'class_boost', amount: 2 },
};
const CREDIT_PRODUCTS: Record<string, string> = { job_tier_1: 'job_basic', job_tier_2: 'job_priority', ad_tier_1: 'ad_standard', ad_tier_2: 'ad_featured', class_tier_2: 'class_boost', stolen_tier_2: 'stolen_regional' };
async function rpc(env: Env, fn: string, args: any): Promise<any> {
  const r = await sb(env, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
  if (!r.ok) return null;
  return r.json().catch(() => null);
}
export const BENEFIT_TYPES = ['job_basic','ad_standard','class_boost','course_unlimited','course_monthly','badge','none','stolen_regional','job_priority','ad_featured','search_priority','extra_photos','profile_views','verified_badge'];
export function validateTrackedBenefits(input: any): { ok: true; rows: any[] } | { ok: false; error: string } {
  if (input === undefined) return { ok: true, rows: [] };
  if (!Array.isArray(input) || input.length > 6) return { ok: false, error: 'tracked_benefits must be an array of up to 6 rules' };
  const seen = new Set<string>(); const rows: any[] = [];
  for (const [i, r] of input.entries()) {
    const type = String(r?.benefit_type || '');
    if (!BENEFIT_TYPES.includes(type)) return { ok: false, error: `Unknown benefit type: ${type}` };
    if (seen.has(type)) return { ok: false, error: `Duplicate benefit type: ${type}` };
    seen.add(type);
    const quantity = Math.trunc(Number(r?.quantity) || 0);
    if (quantity < 0 || quantity > 1000) return { ok: false, error: 'Benefit quantity must be 0-1000' };
    const period = ['month','year','once'].includes(r?.period) ? r.period : 'month';
    rows.push({ benefit_type: type, quantity, period, sort_order: i });
  }
  return { ok: true, rows };
}
async function fetchPlanBenefits(env: Env): Promise<any[]> {
  return (await sbRows(env, 'plan_benefits?select=product_id,benefit_type,quantity,period,sort_order&order=product_id.asc,sort_order.asc')) || [];
}
async function fetchBenefitPackages(env: Env): Promise<any[]> {
  return (await sbRows(env, 'benefit_packages?select=*&order=created_at.asc')) || [];
}
async function grantSubscriptionCredits(env: Env, userId: string, productId: string, periodEnd?: number, billingInterval?: string) {
  const annual = billingInterval === 'year';
  // Annual subscribers still get credits monthly (drip), not 12 months
  // upfront: each calendar month is its own idempotent grant period,
  // topped up by /api/billing/credits-sync on profile/billing visits.
  const expires = annual
    ? new Date(Math.min(periodEnd ? periodEnd * 1000 : Infinity, Date.now() + 32 * 86400000))
    : periodEnd ? new Date(periodEnd * 1000) : new Date(Date.now() + 32 * 86400000);
  const period = annual ? `${new Date().toISOString().slice(0, 7)}:${productId}` : expires.toISOString().slice(0, 10);
  if (annual) {
    const done = await sbRows(env, `credit_ledger?select=id&user_id=eq.${userId}&reason=eq.grant:subscription&ref_id=eq.${encodeURIComponent(period)}&limit=1`);
    if (done?.length) return; // this month already granted (incl. search priority)
  }
  // Benefit packages: every active package applying to this plan grants; amounts sum per credit type.
  const pkgs = (await fetchBenefitPackages(env)).filter(x => x.active && Array.isArray(x.applies_to) && x.applies_to.includes(productId) && ['job_basic','ad_standard','class_boost','stolen_regional','job_priority','ad_featured','search_priority'].includes(x.credit_type) && x.quantity > 0);
  if (pkgs.length) {
    const sums: Record<string, number> = {};
    for (const x of pkgs) {
      if (x.duration_months > 0) {
        const first = await sbRows(env, `credit_ledger?select=created_at&user_id=eq.${userId}&credit_type=eq.${x.credit_type}&reason=eq.grant:subscription&order=created_at.asc&limit=1`);
        if (first?.[0] && Date.now() - Date.parse(first[0].created_at) > x.duration_months * 30.44 * 86400000) continue;
      }
      sums[x.credit_type] = (sums[x.credit_type] || 0) + x.quantity;
    }
    for (const [type, amount] of Object.entries(sums)) {
      if (type === 'search_priority') { await sb(env, `profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ search_priority_until: new Date(Date.now() + amount * 86400000).toISOString() }) }); continue; }
      await rpc(env, 'grant_credits', { p_user: userId, p_type: type, p_amount: amount, p_period: period, p_expires: expires.toISOString(), p_source: 'subscription' });
    }
    return;
  }
  let rules = (await fetchPlanBenefits(env)).filter(r => r.product_id === productId && ['job_basic','ad_standard','class_boost'].includes(r.benefit_type) && r.quantity > 0);
  if (!rules.length && CREDIT_GRANTS[productId]) rules = [{ benefit_type: CREDIT_GRANTS[productId].type, quantity: CREDIT_GRANTS[productId].amount, period: 'month' }];
  for (const g of rules) await rpc(env, 'grant_credits', { p_user: userId, p_type: g.benefit_type, p_amount: g.quantity, p_period: period, p_expires: expires.toISOString(), p_source: 'subscription' });
}
async function applyEntitlement(env: Env, metadata: Record<string,string>, status: string, refs: { sessionId?: string; subscriptionId?: string; customerId?: string; periodEnd?: number; billingInterval?: string }) {
  const { userId, productId, itemId } = metadata || {};
  const product = PRICE_CATALOGUE[productId];
  if (!userId || !product) return;
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY not configured');
  const active = ['active','paid','trialing'].includes(status);
  const conflict = refs.subscriptionId ? 'stripe_subscription_id' : 'stripe_checkout_session_id';
  const billingInterval = refs.billingInterval || metadata.billingInterval || null;
  const entRow: any = {
    user_id: userId, product_id: productId, item_id: itemId || null, status: active ? 'active' : status,
    stripe_customer_id: refs.customerId || null, stripe_subscription_id: refs.subscriptionId || null,
    stripe_checkout_session_id: refs.sessionId || null, updated_at: new Date().toISOString(),
    billing_interval: billingInterval, current_period_end: refs.periodEnd ? new Date(refs.periodEnd * 1000).toISOString() : null,
  };
  let r = await sb(env, `stripe_entitlements?on_conflict=${conflict}`, { method: 'POST', body: JSON.stringify(entRow) });
  if (!r.ok) { // annual-billing columns not migrated yet
    delete entRow.billing_interval; delete entRow.current_period_end;
    r = await sb(env, `stripe_entitlements?on_conflict=${conflict}`, { method: 'POST', body: JSON.stringify(entRow) });
  }
  if (!r.ok) throw new Error(`Entitlement upsert failed: ${await r.text()}`);
  if (refs.customerId) await sb(env, `profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ stripe_customer_id: refs.customerId }) });
  if (product.type === 'subscription') {
    // Only touch the fields this product controls, so cancelling one
    // subscription (e.g. Employer Pro) never revokes another (e.g. a
    // training-provider plan).
    let update: Record<string, any>;
    if (product.providerPlan) {
      // Training-provider plan: gates course listing/editing. Expiry from
      // Stripe's current_period_end when known; checkout completion has no
      // period end, so default to ~1 month and let subscription.updated
      // correct it. Cancel/past-due revokes immediately.
      const expires = refs.periodEnd
        ? new Date(refs.periodEnd * 1000).toISOString()
        : new Date(Date.now() + (billingInterval === 'year' ? 366 : 32) * 86400000).toISOString();
      let pStatus = 'pending_verification';
      if (active) { const cur = await sb(env, `profiles?id=eq.${userId}&select=provider_status`); const rows:any = cur.ok ? await cur.json().catch(()=>[]) : []; if (rows?.[0]?.provider_status==='verified') pStatus='verified'; }
      update = active
        ? { provider_plan: product.providerPlan, provider_status: pStatus, provider_expires_at: expires }
        : { provider_plan: 'none', provider_status: 'none', provider_expires_at: null };
    } else if (active) {
      update = { ...(product.premiumTier && product.premiumTier !== 'none' ? { premium_tier: product.premiumTier } : {}), ...(product.businessTier ? { business_tier: product.businessTier } : {}) };
    } else {
      update = { ...(product.premiumTier && product.premiumTier !== 'none' ? { premium_tier: 'none' } : {}), ...(product.businessTier ? { business_tier: 'standard' } : {}) };
    }
    const pr = await sb(env, `profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify(update) });
    if (!pr.ok) throw new Error(`Profile entitlement update failed: ${await pr.text()}`);
    if (active) await grantSubscriptionCredits(env, userId, productId, refs.periodEnd, billingInterval || undefined);
  }
  // Draft-until-paid: jobs/classifieds are created as drafts and only
  // become public here, when the verified webhook confirms payment.
  if (active && product.type === 'boost' && itemId) {
    const expires = new Date(Date.now() + (product.boostDays || 7) * 86400000).toISOString();
    const isStandard = productId === 'class_tier_1';
    // DB tier check constraint allows standard/featured/premium only;
    // 'boosted' was rejected, silently dropping the whole PATCH.
    const dbTier = isStandard ? 'standard' : product.boostTier === 'premium' ? 'premium' : 'featured';
    const br = await sb(env, `marketplace_items?id=eq.${encodeURIComponent(itemId)}&seller_id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', is_boosted: !isStandard, tier: dbTier, boost_expires_at: isStandard ? null : expires }) });
    if (!br.ok) throw new Error(`Marketplace entitlement update failed: ${await br.text()}`);
  }
  if (active && productId.startsWith('ad_') && itemId) {
    const days = productId === 'ad_tier_2' ? 30 : 7;
    await sb(env, `posts?id=eq.${encodeURIComponent(itemId)}&user_id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', is_boosted: productId === 'ad_tier_2', expires_at: new Date(Date.now() + days * 86400000).toISOString() }) });
  }
  // Stolen paid tiers are draft-until-paid (DB trigger); the verified
  // webhook activates + broadcasts. Local alerts are free and never here.
  if (active && product.type === 'stolen' && itemId && productId.startsWith('stolen_')) {
    const tier = productId === 'stolen_tier_3' ? 'nationwide' : 'county';
    const sr = await sb(env, `stolen_gear_alerts?id=eq.${encodeURIComponent(itemId)}&reporter_id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ status: 'ACTIVE_ALERT', tier, is_boosted: true, expires_at: new Date(Date.now() + (productId === 'stolen_tier_3' ? 14 : 5) * 86400000).toISOString() }) });
    if (!sr.ok) throw new Error(`Stolen entitlement update failed: ${await sr.text()}`);
    await rpc(env, 'broadcast_stolen_alert', { p_alert_id: itemId });
  }
  if (active && product.type === 'job' && itemId && productId.startsWith('job_')) {
    const jr = await sb(env, `jobs?id=eq.${encodeURIComponent(itemId)}&employer_id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', is_featured: productId !== 'job_tier_1' }) });
    if (!jr.ok) throw new Error(`Job entitlement update failed: ${await jr.text()}`);
  }
}

// ---------------------------------------------------------------------------
// Admin dashboard (/api/admin/*) + public settings. Service-role only: every
// query below bypasses RLS, so the is_admin check in onRequest is the gate.
// All helpers tolerate the §19 schema not having been run yet (missing
// tables/columns degrade to catalogue/defaults/empty rather than 500s),
// except writes to those tables, which report that the SQL must be run.
// ---------------------------------------------------------------------------
async function sbRows(env: Env, path: string, init: RequestInit = {}): Promise<any[] | null> {
  try {
    const r = await sb(env, path, init);
    if (!r.ok) return null;
    const data: any = await r.json().catch(() => null);
    return Array.isArray(data) ? data : null;
  } catch { return null; }
}
async function sbCount(env: Env, table: string, filter = ''): Promise<number> {
  try {
    const r = await sb(env, `${table}?select=id${filter ? `&${filter}` : ''}`, { headers: { prefer: 'count=exact', range: '0-0', 'range-unit': 'items' } });
    const total = Number((r.headers.get('content-range') || '').split('/')[1]);
    return Number.isFinite(total) ? total : 0;
  } catch { return 0; }
}
async function sbDeleteCount(env: Env, path: string): Promise<{ count: number; ok: boolean }> {
  const rows = await sbRows(env, path, { method: 'DELETE' });
  return rows === null ? { count: 0, ok: false } : { count: rows.length, ok: true };
}
async function audit(env: Env, adminId: string, action: string, detail: any = {}): Promise<void> {
  try { await sb(env, 'admin_audit_log', { method: 'POST', body: JSON.stringify({ admin_id: adminId, action, detail }) }); } catch { /* audit table may not exist yet */ }
}
async function profileFlags(env: Env, id: string): Promise<{ is_admin: boolean; is_suspended: boolean } | null> {
  const rows = await sbRows(env, `profiles?id=eq.${id}&select=is_admin,is_suspended`);
  if (!rows?.length) return null;
  return { is_admin: rows[0].is_admin === true, is_suspended: rows[0].is_suspended === true };
}
async function fetchPricing(env: Env): Promise<PricingRow[]> {
  const rows = await sbRows(env, 'pricing?select=product_id,label,amount_cents,currency,interval,active,vat_inclusive,updated_at,tagline,description,duration_text,benefits,annual_months_free,annual_enabled,sort_order&order=product_id.asc')
    || await sbRows(env, 'pricing?select=product_id,label,amount_cents,currency,interval,active,vat_inclusive,updated_at,tagline,duration_text,benefits,annual_months_free,annual_enabled&order=product_id.asc')
    || await sbRows(env, 'pricing?select=product_id,label,amount_cents,currency,interval,active,vat_inclusive,updated_at,tagline,duration_text,benefits&order=product_id.asc')
    || await sbRows(env, 'pricing?select=product_id,label,amount_cents,currency,interval,active,vat_inclusive,updated_at&order=product_id.asc');
  const fallback = cataloguePricingRows();
  if (!rows?.length) return fallback;
  for (const r of rows) { const d = OFFERING_DEFAULTS[r.product_id]; if (!d) continue;
    if (r.description === undefined) r.description = d.description;
    if (r.tagline === undefined) r.tagline = d.tagline;
    if (r.benefits === undefined) r.benefits = d.benefits; }
  const seen = new Set(rows.map(r => r.product_id));
  // Surface catalogue products the table does not have yet (e.g. provider
  // plans seeded after the table was created) so they stay editable.
  return [...rows, ...fallback.filter(r => !seen.has(r.product_id))];
}
const SETTING_DEFAULTS: Record<string, any> = { registration_open: true, maintenance_banner: '', founding_enabled: true, founding_percent: 50, founding_months: 12, founding_places: 100, free_boost_enabled: false };
async function fetchSettings(env: Env): Promise<Record<string, any>> {
  const rows = await sbRows(env, 'app_settings?select=key,value');
  const settings = { ...SETTING_DEFAULTS };
  for (const r of rows || []) if (typeof r?.key === 'string') settings[r.key] = r.value;
  return settings;
}

const FOUNDING_PRODUCTS = ['bus_tier_2','bus_tier_3','provider_public','provider_private'];
export const OFFER_PRODUCTS = [...FOUNDING_PRODUCTS, 'apprentice_sponsor', 'master_contractor'];
const clampPct = (v: any, d = 50) => Math.min(90, Math.max(1, Number(v) || d));
const clampMonths = (v: any, d = 12) => Math.min(36, Math.max(1, Number(v) || d));
// Legacy founding settings, used until supabase/offer-plans.sql is run.
async function foundingState(env: Env) {
  const s = await fetchSettings(env);
  const places = Math.max(0, Number(s.founding_places) || 100);
  const claimed = env.SUPABASE_SERVICE_ROLE_KEY ? await sbCount(env, 'profiles', 'is_founding=eq.true') : 0;
  return { slug: 'founding', name: typeof s.founding_name === 'string' ? s.founding_name : 'Founding Members',
    bannerText: typeof s.founding_banner === 'string' ? s.founding_banner : '',
    appliesTo: FOUNDING_PRODUCTS, autoApply: true, isFounding: true,
    enabled: s.founding_enabled !== false, percent: clampPct(s.founding_percent),
    months: clampMonths(s.founding_months), places, claimed, left: Math.max(0, places - claimed),
    freeBoost: s.free_boost_enabled === true };
}
function normalizePlan(r: any, claimed: number, freeBoost: boolean) {
  const places = Math.max(0, Number(r.places) || 0);
  return { id: r.id ?? null, slug: r.slug, name: r.name || 'Offer', bannerText: r.banner_text || '',
    percent: clampPct(r.percent), months: clampMonths(r.months), places, claimed,
    left: Math.max(0, places - claimed),
    appliesTo: Array.isArray(r.applies_to) && r.applies_to.length ? r.applies_to.filter((x: string) => OFFER_PRODUCTS.includes(x)) : FOUNDING_PRODUCTS,
    enabled: r.enabled !== false, autoApply: r.auto_apply === true, isFounding: r.is_founding === true, freeBoost };
}
/** All named offer plans; founding first. Falls back to legacy settings. */
async function offerPlans(env: Env) {
  const s = await fetchSettings(env);
  const freeBoost = s.free_boost_enabled === true;
  const rows = env.SUPABASE_SERVICE_ROLE_KEY ? await sbRows(env, 'offer_plans?select=*&order=is_founding.desc,created_at.asc') : null;
  if (!rows?.length) return { plans: [await foundingState(env)], freeBoost, tableReady: false };
  const plans = [];
  for (const r of rows) {
    const claimed = r.is_founding
      ? await sbCount(env, 'profiles', 'is_founding=eq.true')
      : await sbCount(env, 'offer_claims', `plan_slug=eq.${encodeURIComponent(r.slug)}`);
    plans.push(normalizePlan(r, claimed, freeBoost));
  }
  return { plans, freeBoost, tableReady: true };
}
/** The one subscription offer that auto-applies at checkout (founding default). */
async function activeOffer(env: Env) {
  const { plans } = await offerPlans(env);
  return plans.find((x: any) => x.enabled && x.autoApply) || null;
}
async function ensureCoupon(env: Env, id: string, params: Record<string,string|number>) {
  try { return await stripeApi(env, `coupons/${id}`, undefined, 'GET'); }
  catch (e: any) { if (!/No such coupon/i.test(e?.message || '')) throw e; return stripeApi(env, 'coupons', { id, ...params }); }
}
const ADMIN_USER_COLS = 'id,name,email,trade,town,county,trade_status,premium_tier,business_tier,is_admin,is_suspended,provider_plan,provider_status,provider_expires_at,training_provider_category,provider_org_name,provider_email_domain,provider_verification_details,provider_billing_method,is_founding,supplier_type,supplier_status,company_name,website,created_at';
const ADMIN_USER_COLS_FALLBACK = 'id,name,email,trade,town,county,trade_status,premium_tier,business_tier,created_at';
function normalizeUser(r: any): any {
  return {
    id: r.id, name: r.name ?? null, email: r.email ?? null, trade: r.trade ?? null,
    town: r.town ?? null, county: r.county ?? null, trade_status: r.trade_status ?? null,
    premium_tier: r.premium_tier ?? null, business_tier: r.business_tier ?? null,
    is_admin: r.is_admin === true, is_suspended: r.is_suspended === true,
    provider_plan: r.provider_plan ?? null, provider_status: r.provider_status ?? null,
    provider_expires_at: r.provider_expires_at ?? null, training_provider_category: r.training_provider_category ?? null, provider_org_name: r.provider_org_name ?? null, provider_email_domain: r.provider_email_domain ?? null, provider_verification_details: r.provider_verification_details ?? null, provider_billing_method: r.provider_billing_method ?? null, is_founding: r.is_founding === true, supplier_type: r.supplier_type ?? null, supplier_status: r.supplier_status ?? null, company_name: r.company_name ?? null, website: r.website ?? null, created_at: r.created_at ?? null,
  };
}
async function adminUserRows(env: Env, query: string): Promise<any[]> {
  const rows = await sbRows(env, `profiles?select=${ADMIN_USER_COLS}${query}`);
  if (rows) return rows.map(normalizeUser);
  const fallback = await sbRows(env, `profiles?select=${ADMIN_USER_COLS_FALLBACK}${query}`);
  return (fallback || []).map(normalizeUser);
}
async function patchProfile(env: Env, id: string, body: any): Promise<{ ok: boolean; row: any; error?: string }> {
  try {
    const r = await sb(env, `profiles?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
    if (!r.ok) return { ok: false, row: null, error: (await r.text().catch(() => '')).slice(0, 300) };
    const rows: any = await r.json().catch(() => []);
    return { ok: true, row: Array.isArray(rows) ? rows[0] ?? null : null };
  } catch (e: any) { return { ok: false, row: null, error: e?.message || 'patch failed' }; }
}
const CONTENT_TABLES: Record<string, string> = {
  posts: 'posts', jobs: 'jobs', classifieds: 'marketplace_items', courses: 'courses', stolen: 'stolen_gear_alerts',
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


// ---------------------------------------------------------------------------
// Billing: Stripe customer + VAT invoice details, invoices/receipts,
// annual-credit drip. Customer/invoice data lives in Stripe; profiles hold
// only the editable billing identity + stripe_customer_id.
// ---------------------------------------------------------------------------
const BILLING_COLS = 'id,name,email,company_name,stripe_customer_id,billing_name,billing_email,billing_address_line1,billing_address_line2,billing_city,billing_postcode,billing_country,billing_vat_number';
async function billingProfile(env: Env, userId: string): Promise<any | null> {
  const rows = await sbRows(env, `profiles?id=eq.${userId}&select=${BILLING_COLS}`)
    || await sbRows(env, `profiles?id=eq.${userId}&select=id,name,email,company_name,stripe_customer_id`);
  return rows?.[0] || null;
}
function billingDetailsOf(p: any, fallbackEmail?: string) {
  return {
    name: p?.billing_name || p?.company_name || p?.name || '',
    email: p?.billing_email || p?.email || fallbackEmail || '',
    addressLine1: p?.billing_address_line1 || '', addressLine2: p?.billing_address_line2 || '',
    city: p?.billing_city || '', postcode: p?.billing_postcode || '',
    country: (p?.billing_country || 'IE').toUpperCase(), vatNumber: p?.billing_vat_number || '',
  };
}
async function syncStripeCustomer(env: Env, user: { id: string; email?: string }, profile?: any): Promise<string> {
  const p = profile || await billingProfile(env, user.id);
  const d = billingDetailsOf(p, user.email);
  const params: Record<string,string|undefined> = {
    name: d.name || undefined, email: d.email || undefined,
    'address[line1]': d.addressLine1 || undefined, 'address[line2]': d.addressLine2 || undefined,
    'address[city]': d.city || undefined, 'address[postal_code]': d.postcode || undefined,
    'address[country]': /^[A-Z]{2}$/.test(d.country) ? d.country : 'IE',
    'invoice_settings[custom_fields][0][name]': d.vatNumber ? 'VAT number' : undefined,
    'invoice_settings[custom_fields][0][value]': d.vatNumber || undefined,
    'metadata[userId]': user.id,
  };
  let customerId: string = p?.stripe_customer_id || '';
  if (customerId) {
    try { await stripeApi(env, `customers/${customerId}`, params); }
    catch { customerId = ''; } // stale/deleted customer: recreate below
  }
  if (!customerId) {
    const c = await stripeApi(env, 'customers', params);
    customerId = c.id;
    await sb(env, `profiles?id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ stripe_customer_id: customerId }) });
  }
  if (d.vatNumber) {
    // Register as a real Stripe tax ID so it prints on VAT invoices.
    try {
      const existing = await stripeApi(env, `customers/${customerId}/tax_ids?limit=10`, undefined, 'GET');
      const vat = String(d.vatNumber).replace(/[\s-]/g, '').toUpperCase();
      const have = (existing.data || []).find((t: any) => t.type === 'eu_vat' && String(t.value).replace(/[\s-]/g, '').toUpperCase() === vat);
      if (!have) {
        for (const t of existing.data || []) if (t.type === 'eu_vat') await stripeApi(env, `customers/${customerId}/tax_ids/${t.id}`, undefined, 'DELETE').catch(() => {});
        await stripeApi(env, `customers/${customerId}/tax_ids`, { type: 'eu_vat', value: vat });
      }
    } catch { /* invalid VAT format: custom field above still shows it */ }
  }
  return customerId;
}
function normalizeInvoice(inv: any) {
  return { id: inv.id, number: inv.number || null, date: inv.created ? new Date(inv.created * 1000).toISOString() : null,
    amountCents: inv.amount_paid ?? inv.amount_due ?? inv.total ?? 0, currency: (inv.currency || 'eur').toUpperCase(),
    status: inv.status || 'paid', description: inv.description || inv.lines?.data?.[0]?.description || 'Crafted payment',
    pdfUrl: inv.invoice_pdf || null, hostedUrl: inv.hosted_invoice_url || null, receiptUrl: null };
}
async function listInvoices(env: Env, customerId: string) {
  const [invs, charges] = await Promise.all([
    stripeApi(env, `invoices?customer=${encodeURIComponent(customerId)}&limit=50`, undefined, 'GET'),
    stripeApi(env, `charges?customer=${encodeURIComponent(customerId)}&limit=50`, undefined, 'GET').catch(() => ({ data: [] })),
  ]);
  const invoices = (invs.data || []).filter((i: any) => i.status !== 'draft' && i.status !== 'void').map(normalizeInvoice);
  const invoicedCharges = new Set((invs.data || []).map((i: any) => i.charge).filter(Boolean));
  // Older one-off payments predate invoice_creation: surface their receipts.
  for (const ch of charges.data || []) {
    if (!ch.paid || ch.refunded || invoicedCharges.has(ch.id)) continue;
    invoices.push({ id: ch.id, number: null, date: ch.created ? new Date(ch.created * 1000).toISOString() : null,
      amountCents: ch.amount, currency: (ch.currency || 'eur').toUpperCase(), status: 'paid',
      description: ch.description || 'Crafted payment', pdfUrl: null, hostedUrl: null, receiptUrl: ch.receipt_url || null });
  }
  return invoices.sort((a: any, b: any) => String(b.date).localeCompare(String(a.date)));
}
async function emailInvoice(env: Env, customerId: string, invoiceId: string, email: string) {
  if (invoiceId.startsWith('ch_')) {
    const ch = await stripeApi(env, `charges/${invoiceId}`, undefined, 'GET');
    if (ch.customer !== customerId) return null;
    await stripeApi(env, `charges/${invoiceId}`, { receipt_email: email });
    return { method: 'receipt' };
  }
  const inv = await stripeApi(env, `invoices/${invoiceId}`, undefined, 'GET');
  if (inv.customer !== customerId) return null;
  try { await stripeApi(env, `invoices/${invoiceId}/send`, {}); return { method: 'invoice' }; }
  catch {
    // Paid invoices cannot be re-sent as invoices; re-issue the receipt.
    const chargeId = typeof inv.charge === 'string' ? inv.charge : null;
    if (chargeId) { await stripeApi(env, `charges/${chargeId}`, { receipt_email: email }); return { method: 'receipt' }; }
    await stripeApi(env, `customers/${customerId}`, { email });
    return { method: 'customer_email_updated' };
  }
}
/** Monthly credit drip for annual subscribers (idempotent per month). */
async function syncAnnualCredits(env: Env, userId: string) {
  const rows = await sbRows(env, `stripe_entitlements?select=product_id,current_period_end&user_id=eq.${userId}&status=eq.active&billing_interval=eq.year`);
  for (const r of rows || []) {
    const end = r.current_period_end ? Date.parse(r.current_period_end) : NaN;
    if (Number.isFinite(end) && end < Date.now()) continue;
    await grantSubscriptionCredits(env, userId, r.product_id, Number.isFinite(end) ? Math.floor(end / 1000) : undefined, 'year');
  }
  return (rows || []).length;
}

async function handleAdmin(env: Env, req: Request, url: URL, path: string, user: { id: string; email?: string }): Promise<Response> {
  const sub = path.replace(/^admin\/?/, '');
  const method = req.method;

  if (sub === 'overview' && method === 'GET') {
    const since = (days: number) => `created_at=gte.${new Date(Date.now() - days * 86400000).toISOString()}`;
    const [users, users7d, users30d, posts, jobs, classifieds, courses, messages, stolenAlerts, conversations, profiles, entitlements, pricing] = await Promise.all([
      sbCount(env, 'profiles'), sbCount(env, 'profiles', since(7)), sbCount(env, 'profiles', since(30)),
      sbCount(env, 'posts'), sbCount(env, 'jobs'), sbCount(env, 'marketplace_items'), sbCount(env, 'courses'),
      sbCount(env, 'messages'), sbCount(env, 'stolen_gear_alerts'), sbCount(env, 'conversations'),
      sbRows(env, 'profiles?select=id,name,trade,trade_status,county,created_at,premium_tier,business_tier,provider_plan,provider_status,supplier_type,supplier_status,is_suspended,is_founding&order=created_at.desc&limit=5000') || sbRows(env, 'profiles?select=id,name,trade,trade_status,county,created_at&order=created_at.desc&limit=5000'),
      sbRows(env, 'stripe_entitlements?select=id,user_id,product_id,item_id,status,created_at,updated_at&order=created_at.desc&limit=5000'),
      fetchPricing(env),
    ]);
    const bucket = (rows: any[], key: string) => {
      const m = new Map<string, number>();
      for (const r of rows) { const label = String(r?.[key] ?? 'unknown') || 'unknown'; m.set(label, (m.get(label) || 0) + 1); }
      return [...m.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
    };
    const profileRows = profiles || [];
    const signupsByDay: { date: string; count: number }[] = [];
    const dayCounts = new Map<string, number>();
    for (const r of profileRows) { const d = String(r?.created_at || '').slice(0, 10); if (d) dayCounts.set(d, (dayCounts.get(d) || 0) + 1); }
    for (let i = 29; i >= 0; i--) {
      const date = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      signupsByDay.push({ date, count: dayCounts.get(date) || 0 });
    }
    // Approximate revenue: active/paid entitlements x current price. There is
    // no payments ledger, so historical price changes/renewals are not exact.
    const priceById = new Map(pricing.map(p => [p.product_id, p]));
    // Legacy/alias product ids from earlier builds map to current pricing ids.
    const ALIASES: Record<string, string> = { premium_mfg: 'bus_tier_3', manufacturer: 'bus_tier_3', employer: 'bus_tier_2', premium_employer: 'bus_tier_2' };
    const revenue = new Map<string, { productId: string; label: string; count: number; amountCents: number }>();
    for (const e of entitlements || []) {
      // Count anything that was paid, including subscriptions since cancelled.
      if (!['active', 'paid', 'trialing', 'cancelled', 'canceled', 'past_due'].includes(e.status)) continue;
      const productId = ALIASES[e.product_id] || e.product_id;
      const price = priceById.get(productId);
      const catalogue = PRICE_CATALOGUE[productId];
      const entry = revenue.get(productId) || { productId, label: price?.label || catalogue?.name || productId.replace(/_/g, ' '), count: 0, amountCents: 0 };
      entry.count++; entry.amountCents += Number(price?.amount_cents ?? catalogue?.amountCents ?? 0) || 0;
      revenue.set(productId, entry);
    }
    // Active plans / MRR estimate from profile plan fields x current prices.
    const planPrice: Record<string,string> = { apprentice_sponsor:'apprentice_sponsor', master_contractor:'master_contractor', employer_pro:'bus_tier_2', manufacturer_showcase:'bus_tier_3', provider_public:'provider_public', provider_private:'provider_private' };
    const activePlans = new Map<string, number>(); let mrrCents = 0; let payingUsers = 0;
    for (const r of profileRows) {
      const plans = [r.premium_tier, r.business_tier, r.provider_plan].filter((x: any) => x && !['none','standard'].includes(x));
      if (plans.length) payingUsers++;
      for (const pl of plans) { activePlans.set(pl, (activePlans.get(pl)||0)+1); const pid = planPrice[pl]; const pr = pid ? priceById.get(pid) : null; if (pr) mrrCents += Number(pr.amount_cents)||0; }
    }
    const cutoff30 = Date.now() - 30*86400000;
    let revenue30Cents = 0; const revenueByDay = new Map<string, number>();
    for (const e of entitlements || []) {
      if (!['active','paid','trialing','cancelled','canceled','past_due'].includes(e.status)) continue;
      const pid = ALIASES[e.product_id] || e.product_id; const amt = Number(priceById.get(pid)?.amount_cents ?? PRICE_CATALOGUE[pid]?.amountCents ?? 0)||0;
      const t = Date.parse(e.created_at||''); if (t >= cutoff30) revenue30Cents += amt;
      const d = String(e.created_at||'').slice(0,10); if (d) revenueByDay.set(d, (revenueByDay.get(d)||0)+amt);
    }
    const revenueSeries = signupsByDay.map(x => ({ date: x.date, amountCents: revenueByDay.get(x.date)||0 }));
    const pendingVerifications = profileRows.filter((r:any)=>r.provider_status==='pending_verification'||r.supplier_status==='pending_verification').length;
    const foundingClaimed = profileRows.filter((r:any)=>r.is_founding).length;
    const suspended = profileRows.filter((r:any)=>r.is_suspended).length;
    const nameById = new Map(profileRows.map((r:any)=>[r.id, r.name]));
    const recentActivity = [
      ...profileRows.slice(0,8).map((r:any)=>({ kind:'signup', label:`${r.name||'New user'} joined`, detail:[r.trade,r.county].filter(Boolean).join(' · '), at:r.created_at })),
      ...(entitlements||[]).slice(0,8).map((e:any)=>({ kind:'payment', label:`${nameById.get(e.user_id)||'User'} — ${priceById.get(ALIASES[e.product_id]||e.product_id)?.label || e.product_id}`, detail:e.status, at:e.created_at })),
    ].sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,12);
    const { plans: offerPlanRows } = await offerPlans(env).catch(()=>({plans:[] as any[]}));
    const founding = offerPlanRows.find((x:any)=>x.isFounding) || null;
    return json({
      counts: { users, users7d, users30d, posts, jobs, classifieds, courses, messages, stolenAlerts, conversations, pendingVerifications, suspended, payingUsers },
      kpis: { mrrCents, arrCents: mrrCents*12, revenue30Cents, revenueTotalCents: [...revenue.values()].reduce((a,r)=>a+r.amountCents,0),
        activePlans: [...activePlans.entries()].map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count),
        founding: founding ? { claimed: founding.claimed, places: founding.places, left: founding.left, percent: founding.percent, months: founding.months, enabled: founding.enabled } : { claimed: foundingClaimed, places: 100, left: Math.max(0,100-foundingClaimed) },
        stripeMode: String(env.STRIPE_SECRET_KEY||'').startsWith('sk_live') ? 'live' : env.STRIPE_SECRET_KEY ? 'test' : 'not configured' },
      byTrade: bucket(profileRows, 'trade'), byStatus: bucket(profileRows, 'trade_status'), byCounty: bucket(profileRows, 'county'),
      signupsByDay, revenueByDay: revenueSeries, revenueByProduct: [...revenue.values()].sort((a, b) => b.amountCents - a.amountCents),
      recentActivity, recentEntitlements: (entitlements || []).slice(0, 20),
    });
  }

  if (sub === 'pricing' && method === 'GET') {
    const [pricing, benefits] = await Promise.all([fetchPricing(env), fetchPlanBenefits(env)]);
    for (const row of pricing as any[]) row.tracked_benefits = benefits.filter(b => b.product_id === row.product_id);
    return json({ pricing });
  }
  if (sub === 'pricing' && method === 'PUT') {
    const body = await readJson(req);
    const check = validatePricingInput(body);
    if (!check.ok) return json({ error: check.error }, 400);
    const tracked = validateTrackedBenefits(body.tracked_benefits);
    if (!tracked.ok) return json({ error: tracked.error }, 400);
    const product = PRICE_CATALOGUE[check.product_id];
    const row = {
      product_id: check.product_id, label: check.label, amount_cents: check.amount_cents,
      currency: 'eur', interval: product.mode === 'subscription' ? 'month' : 'one_time',
      active: check.active, vat_inclusive: true, updated_at: new Date().toISOString(),
      tagline: check.tagline, description: check.description, duration_text: check.duration_text, benefits: check.benefits,
      annual_months_free: check.annual_months_free, annual_enabled: check.annual_enabled, sort_order: check.sort_order,
    };
    let rows = await sbRows(env, 'pricing?on_conflict=product_id', { method: 'POST', body: JSON.stringify(row) });
    if (!rows) { const { annual_months_free, annual_enabled, description, sort_order, ...legacy } = row as any; rows = await sbRows(env, 'pricing?on_conflict=product_id', { method: 'POST', body: JSON.stringify(legacy) }); }
    if (!rows) return json({ error: 'Could not save pricing. Has supabase/admin-dashboard.sql (§19) been run?' }, 500);
    if (body.tracked_benefits !== undefined) {
      await sb(env, `plan_benefits?product_id=eq.${encodeURIComponent(row.product_id)}`, { method: 'DELETE' });
      if (tracked.rows.length) {
        const ins = await sbRows(env, 'plan_benefits', { method: 'POST', body: JSON.stringify(tracked.rows.map(r => ({ ...r, product_id: row.product_id }))) });
        if (!ins) return json({ error: 'Price saved but benefit rules failed. Has supabase/plan-benefits.sql been run?' }, 500);
      }
    }
    await audit(env, user.id, 'pricing.update', { product_id: row.product_id, label: row.label, amount_cents: row.amount_cents, active: row.active, tracked_benefits: tracked.rows });
    return json({ success: true, pricing: { ...(rows[0] || row), tracked_benefits: tracked.rows } });
  }

  if (sub === 'users' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').replace(/[,()*%\\]/g, ' ').trim().slice(0, 100);
    const filter = q ? `&or=${encodeURIComponent(`(name.ilike.*${q}*,email.ilike.*${q}*,handle.ilike.*${q}*,town.ilike.*${q}*,county.ilike.*${q}*)`)}` : '';
    const users = await adminUserRows(env, `${filter}&order=created_at.desc&limit=200`);
    const creditRows = (await sbRows(env, `user_credits?select=user_id,credit_type,remaining,expires_at&remaining=gt.0&limit=1000`)) || [];
    for (const u of users) {
      u.credits = { job_basic: 0, ad_standard: 0, class_boost: 0, stolen_regional: 0, job_priority: 0, ad_featured: 0 };
      for (const c of creditRows) if (c.user_id === u.id && (!c.expires_at || Date.parse(c.expires_at) > Date.now())) u.credits[c.credit_type] = (u.credits[c.credit_type] || 0) + (c.remaining || 0);
    }
    return json({ users, plan_benefits: await fetchPlanBenefits(env) });
  }

  const userInvoices = sub.match(/^users\/([^/]+)\/invoices$/);
  if (userInvoices && method === 'GET') {
    if (!env.STRIPE_SECRET_KEY) return json({ error: 'Stripe is not configured' }, 503);
    const targetId = decodeURIComponent(userInvoices[1]);
    if (!UUID_RE.test(targetId)) return json({ error: 'Invalid user id' }, 400);
    const p = await billingProfile(env, targetId);
    if (!p) return json({ error: 'User not found' }, 404);
    if (!p.stripe_customer_id) return json({ invoices: [], billing: billingDetailsOf(p) });
    return json({ invoices: await listInvoices(env, p.stripe_customer_id), billing: billingDetailsOf(p) });
  }
  const resendInvoice = sub.match(/^users\/([^/]+)\/invoices\/([^/]+)\/resend$/);
  if (resendInvoice && method === 'POST') {
    if (!env.STRIPE_SECRET_KEY) return json({ error: 'Stripe is not configured' }, 503);
    const targetId = decodeURIComponent(resendInvoice[1]);
    const invoiceId = decodeURIComponent(resendInvoice[2]);
    if (!UUID_RE.test(targetId) || !/^(in_|ch_)[A-Za-z0-9_]+$/.test(invoiceId)) return json({ error: 'Invalid user or invoice id' }, 400);
    const body = await readJson(req).catch(() => ({}));
    const p = await billingProfile(env, targetId);
    if (!p?.stripe_customer_id) return json({ error: 'No Stripe billing account for this user' }, 404);
    const email = String(body.email || billingDetailsOf(p).email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'A valid email is required' }, 400);
    const sent = await emailInvoice(env, p.stripe_customer_id, invoiceId, email);
    if (!sent) return json({ error: 'Invoice does not belong to this user' }, 403);
    await audit(env, user.id, 'invoice.resend', { target_id: targetId, invoice_id: invoiceId, email, method: sent.method });
    return json({ success: true, email, method: sent.method });
  }
  const userAction = sub.match(/^users\/([^/]+)\/action$/);
  if (userAction && method === 'POST') {
    const targetId = decodeURIComponent(userAction[1]);
    if (!UUID_RE.test(targetId)) return json({ error: 'Invalid user id' }, 400);
    const body = await readJson(req);
    const action = typeof body.action === 'string' ? body.action : '';
    const targets = await adminUserRows(env, `&id=eq.${targetId}&limit=1`);
    const target = targets[0];
    if (!target) return json({ error: 'User not found' }, 404);
    const warnings: string[] = [];
    let row: any = null;
    const mustPatch = async (patch: any) => {
      const r = await patchProfile(env, targetId, patch);
      if (!r.ok) throw new Error(`Update failed. Has supabase/admin-dashboard.sql (§19) been run? ${r.error || ''}`.trim());
      row = r.row;
    };
    // Best-effort patch: provider columns / widened business_tier check may
    // not exist until §19 runs; report instead of failing the whole action.
    const softPatch = async (patch: any, what: string) => {
      const r = await patchProfile(env, targetId, patch);
      if (r.ok) row = r.row; else warnings.push(`${what} not applied (run supabase/admin-dashboard.sql §19): ${r.error || 'patch failed'}`);
      return r.ok;
    };
    if (action === 'suspend' || action === 'delete') {
      if (targetId === user.id) return json({ error: `You cannot ${action} your own account` }, 403);
      if (target.is_admin) return json({ error: `Admin accounts cannot be ${action === 'delete' ? 'deleted' : 'suspended'}` }, 403);
    }
    if (action === 'adjust_credits') {
      const type = ['job_basic','ad_standard','class_boost','stolen_regional','job_priority','ad_featured'].includes(body.credit_type) ? body.credit_type : null;
      const delta = Math.max(-50, Math.min(50, Math.trunc(Number(body.delta) || 0)));
      if (!type || !delta) return json({ error: 'credit_type and non-zero delta required' }, 400);
      const left = await rpc(env, 'adjust_credits', { p_user: targetId, p_type: type, p_delta: delta, p_reason: 'admin' });
      if (left === null) return json({ error: 'Credits not applied. Has supabase/credits.sql been run?' }, 500);
      await audit(env, user.id, 'user.credits.adjust', { target_id: targetId, credit_type: type, delta, left });
      return json({ success: true, action, id: targetId, credit_type: type, left });
    }
    if (action === 'set_plans') {
      const premium = ['none','apprentice_sponsor','master_contractor'].includes(body.premium_tier) ? body.premium_tier : target.premium_tier;
      const business = ['standard','employer_pro','manufacturer_showcase'].includes(body.business_tier) ? body.business_tier : target.business_tier;
      const provider = ['none','provider_public','provider_private'].includes(body.provider_plan) ? body.provider_plan : target.provider_plan;
      const verified = body.provider_verified === true;
      const supplierType = ['supplier','manufacturer','wholesaler'].includes(body.supplier_type) ? body.supplier_type : (body.supplier_type === 'none' ? null : target.supplier_type);
      const supplierVerified = body.supplier_verified === true;
      await mustPatch({ premium_tier: premium, business_tier: business });
      const ok = await softPatch({ provider_plan: provider, provider_status: provider === 'none' ? 'none' : verified ? 'verified' : 'pending_verification', is_verified: provider !== 'none' && verified, provider_expires_at: provider === 'none' ? null : new Date(Date.now() + 30 * 86400000).toISOString() }, 'provider_plan');
      if (!ok) return json({ error: 'Provider plan not applied', warnings }, 500);
      await softPatch({ supplier_type: supplierType, supplier_status: supplierType ? (supplierVerified ? 'verified' : 'pending_verification') : 'none' }, 'supplier');
      await audit(env, user.id, 'user.set_plans', { target_id: targetId, premium, business, provider, verified, supplierType, supplierVerified });
      return json({ success: true, action, id: targetId, warnings });
    }
    switch (action) {
      case 'suspend': await mustPatch({ is_suspended: true }); break;
      case 'unsuspend': await mustPatch({ is_suspended: false }); break;
      case 'grant_premium': {
        const plan = body.plan === 'apprentice_sponsor' ? 'apprentice_sponsor' : 'master_contractor';
        await mustPatch({ premium_tier: plan });
        break;
      }
      case 'revoke_premium': await mustPatch({ premium_tier: 'none' }); break;
      case 'grant_business': {
        const plan = body.plan === 'manufacturer_showcase' ? 'manufacturer_showcase' : 'employer_pro';
        await mustPatch({ business_tier: plan });
        break;
      }
      case 'revoke_business': await mustPatch({ business_tier: 'standard' }); break;
      case 'grant_provider': {
        const plan = body.plan === 'provider_public' || body.plan === 'provider_private' ? body.plan : 'provider_private';
        const providerOk = await softPatch({
          provider_plan: plan,
          provider_status: target.provider_status === 'verified' ? 'verified' : 'pending_verification',
          provider_expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
        }, 'provider_plan');
        const tierOk = await softPatch({ business_tier: plan }, 'business_tier');
        if (!providerOk && !tierOk) return json({ error: 'Could not grant provider plan. Has supabase/admin-dashboard.sql (§19) been run?', warnings }, 500);
        break;
      }
      case 'revoke_provider': {
        await softPatch({ provider_plan: 'none', provider_status: 'none', provider_expires_at: null }, 'provider_plan');
        if (String(target.business_tier || '').startsWith('provider_')) await softPatch({ business_tier: 'standard' }, 'business_tier');
        break;
      }
      case 'set_founding': {
        const on = body.founding === true;
        await mustPatch({ is_founding: on, founding_claimed_at: on ? new Date().toISOString() : null });
        break;
      }
      case 'verify_supplier': await mustPatch({ supplier_status: 'verified', is_verified: true }); break;
      case 'reject_supplier': await mustPatch({ supplier_status: 'rejected', is_verified: false }); break;
      case 'revoke_supplier_verification': await mustPatch({ supplier_status: 'pending_verification', is_verified: false }); break;
      case 'verify_provider':
        await mustPatch({ provider_status: 'verified', is_verified: true });
        break;
      case 'revoke_verification':
        await mustPatch({ provider_status: 'pending_verification', is_verified: false });
        break;
      case 'invoice_paid_provider': {
        const months = Math.min(24, Math.max(1, Math.trunc(Number(body.months) || 12)));
        const verified = target.provider_status === 'verified';
        const plan = verified ? 'provider_public' : 'provider_private';
        const expiry = new Date(); expiry.setMonth(expiry.getMonth() + months);
        await mustPatch({ provider_plan: plan, provider_billing_method: 'invoice', provider_expires_at: expiry.toISOString(), ...(verified ? { is_verified: true } : {}) });
        break;
      }
      case 'reject_provider': {
        await softPatch({ provider_status: 'rejected', provider_plan: 'none', provider_expires_at: null }, 'provider_status');
        if (String(target.business_tier || '').startsWith('provider_')) await softPatch({ business_tier: 'standard' }, 'business_tier');
        break;
      }
      case 'delete': {
        await sbRows(env, `conversations?participant_ids=cs.{${targetId}}`, { method: 'DELETE' });
        await sbRows(env, `push_tokens?user_id=eq.${targetId}`, { method: 'DELETE' });
        const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${targetId}`, { method: 'DELETE', headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } });
        if (!r.ok) return json({ error: 'Auth user deletion failed' }, 500);
        // Profile + owned content cascade from auth.users; delete explicitly
        // too in case the auth row was already gone.
        await sbRows(env, `profiles?id=eq.${targetId}`, { method: 'DELETE' });
        break;
      }
      default: return json({ error: 'Unknown action' }, 400);
    }
    await audit(env, user.id, `user.${action}`, { target_id: targetId, target_name: target.name, plan: body.plan ?? null, warnings });
    return json({ success: true, action, id: targetId, user: row ? normalizeUser({ ...target, ...row }) : null, warnings });
  }

  if (sub === 'content' && method === 'GET') {
    const table = CONTENT_TABLES[url.searchParams.get('type') || ''];
    if (!table) return json({ error: 'type must be posts|jobs|classifieds|courses|stolen' }, 400);
    const items = (await sbRows(env, `${table}?select=*&order=created_at.desc&limit=100`)) || [];
    const ownerIds = [...new Set(items.map((i: any) => i.user_id || i.seller_id || i.employer_id || i.provider_id || i.reporter_id).filter((v: any) => typeof v === 'string' && UUID_RE.test(v)))];
    if (ownerIds.length) {
      const owners = await sbRows(env, `profiles?select=id,name&id=in.(${ownerIds.join(',')})`);
      const nameById = new Map((owners || []).map((o: any) => [o.id, o.name]));
      for (const i of items) i.owner_name = nameById.get(i.user_id || i.seller_id || i.employer_id || i.provider_id || i.reporter_id) || null;
    }
    return json({ items });
  }
  if (sub === 'content/action' && method === 'POST') {
    const body = await readJson(req);
    const type = typeof body.type === 'string' ? body.type : '';
    const table = CONTENT_TABLES[type];
    const id = typeof body.id === 'string' ? body.id : '';
    if (!table || !UUID_RE.test(id)) return json({ error: 'Valid type and id are required' }, 400);
    const action = body.action;
    const patch = async (fields: any) => {
      const rows = await sbRows(env, `${table}?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(fields) });
      if (!rows) return json({ error: 'Update failed. Has supabase/admin-content-manage.sql been run?' }, 500);
      if (!rows.length) return json({ error: 'Item not found' }, 404);
      return null;
    };
    let err: Response | null = null;
    if (action === 'remove') {
      const { count, ok } = await sbDeleteCount(env, `${table}?id=eq.${id}`);
      if (!ok) return json({ error: 'Remove failed' }, 500);
      if (!count) return json({ error: 'Item not found' }, 404);
    } else if (action === 'boost' || action === 'unboost') {
      const on = action === 'boost';
      const until = new Date(Date.now() + 7 * 86400000).toISOString();
      if (type === 'classifieds') err = await patch(on ? { is_boosted: true, tier: 'featured', boost_expires_at: until, status: 'active' } : { is_boosted: false, tier: 'standard', boost_expires_at: null });
      else if (type === 'jobs') err = await patch(on ? { is_featured: true, expires_at: until, status: 'active' } : { is_featured: false });
      else err = await patch(on ? { is_boosted: true, expires_at: until, ...(type === 'stolen' ? { status: 'ACTIVE_ALERT' } : { status: 'active' }) } : { is_boosted: false });
    } else if (action === 'activate' || action === 'draft') {
      const status = type === 'stolen' ? (action === 'activate' ? 'ACTIVE_ALERT' : 'draft') : (action === 'activate' ? 'active' : 'draft');
      err = await patch({ status });
    } else if (action === 'extend') {
      const days = body.days === 30 ? 30 : 7;
      const cur = await sbRows(env, `${table}?id=eq.${id}&select=*`);
      if (!cur?.length) return json({ error: 'Item not found' }, 404);
      const base = Math.max(Date.now(), Date.parse(cur[0].expires_at || cur[0].boost_expires_at || '') || 0);
      const until = new Date(base + days * 86400000).toISOString();
      err = await patch(type === 'classifieds' ? { expires_at: until, boost_expires_at: until } : { expires_at: until });
    } else if (action === 'edit') {
      const fields: any = {};
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
      if (title) fields[type === 'stolen' ? 'item_title' : type === 'posts' ? 'content' : 'title'] = title;
      if (typeof body.price === 'number' && Number.isFinite(body.price) && body.price >= 0) {
        if (type === 'classifieds') fields.price_euros = body.price;
        else if (type === 'courses') { fields.cost_amount = body.price; fields.cost_text = `€${body.price}`; }
        else if (type === 'jobs') fields.rate_amount = body.price;
      }
      if (!Object.keys(fields).length) return json({ error: 'Nothing to edit' }, 400);
      err = await patch(fields);
    } else return json({ error: 'Unknown action' }, 400);
    if (err) return err;
    await audit(env, user.id, `content.${action}`, { type, id, days: body.days ?? null, title: body.title ?? null, price: body.price ?? null });
    return json({ success: true, type, id, action });
  }

  if (sub === 'verifications' && method === 'GET') {
    // Tolerates provider columns not existing yet: sbRows null -> [].
    const filter = `&or=${encodeURIComponent('(provider_status.eq.pending_verification,provider_plan.neq.none,supplier_status.eq.pending_verification,supplier_type.not.is.null)')}&order=created_at.desc&limit=200`;
    const rows = await sbRows(env, `profiles?select=${ADMIN_USER_COLS}${filter}`);
    return json({ providers: (rows || []).map(normalizeUser) });
  }

  if (sub === 'settings' && method === 'GET') return json({ settings: await fetchSettings(env) });
  if (sub === 'settings' && method === 'PUT') {
    const body = await readJson(req);
    const key = typeof body.key === 'string' ? body.key : '';
    if (!/^[a-z0-9_]{1,64}$/.test(key) || !('value' in body)) return json({ error: 'key (slug) and value are required' }, 400);
    const rows = await sbRows(env, 'app_settings?on_conflict=key', {
      method: 'POST', body: JSON.stringify({ key, value: body.value, updated_at: new Date().toISOString() }),
    });
    if (!rows) return json({ error: 'Could not save setting. Has supabase/admin-dashboard.sql (§19) been run?' }, 500);
    await audit(env, user.id, 'settings.update', { key, value: body.value });
    return json({ success: true, settings: await fetchSettings(env) });
  }


  if (sub === 'offers' && method === 'GET') {
    const promos = (await sbRows(env, 'promo_codes?select=*&order=created_at.desc&limit=100')) || [];
    const { plans, freeBoost } = await offerPlans(env);
    const founding = plans.find((x: any) => x.isFounding) || plans[0];
    return json({ founding, plans, freeBoost, promos, benefitPackages: await fetchBenefitPackages(env) });
  }
  if (sub === 'offers' && method === 'PUT') {
    // Back-compat: founding fields + free-boost toggle, saved separately in UI.
    const body = await readJson(req);
    const entries: [string, any][] = [];
    if ('free_boost_enabled' in body) entries.push(['free_boost_enabled', body.free_boost_enabled === true]);
    const foundingKeys: [string, any][] = [
      ['founding_enabled', body.founding_enabled === true],
      ['founding_percent', clampPct(body.founding_percent)],
      ['founding_months', clampMonths(body.founding_months)],
      ['founding_places', Math.min(100000, Math.max(0, Number(body.founding_places) || 100))],
    ];
    if (typeof body.founding_name === 'string') foundingKeys.push(['founding_name', body.founding_name.trim().slice(0, 80) || 'Founding Members']);
    if (typeof body.founding_banner === 'string') foundingKeys.push(['founding_banner', body.founding_banner.trim().slice(0, 280)]);
    if ('founding_percent' in body || 'founding_enabled' in body) entries.push(...foundingKeys);
    for (const [key, value] of entries) {
      const rows = await sbRows(env, 'app_settings?on_conflict=key', { method: 'POST', body: JSON.stringify({ key, value, updated_at: new Date().toISOString() }) });
      if (!rows) return json({ error: 'Could not save offers. Has supabase/founding-offers.sql been run?' }, 500);
    }
    // Keep the founding offer_plans row in sync when the table exists.
    if ('founding_percent' in body || 'founding_enabled' in body) {
      await sbRows(env, 'offer_plans?slug=eq.founding', { method: 'PATCH', body: JSON.stringify({
        name: typeof body.founding_name === 'string' && body.founding_name.trim() ? body.founding_name.trim().slice(0, 80) : undefined,
        banner_text: typeof body.founding_banner === 'string' ? body.founding_banner.trim().slice(0, 280) : undefined,
        percent: clampPct(body.founding_percent), months: clampMonths(body.founding_months),
        places: Math.min(100000, Math.max(0, Number(body.founding_places) || 100)),
        enabled: body.founding_enabled === true, updated_at: new Date().toISOString() }) });
    }
    await audit(env, user.id, 'offers.update', Object.fromEntries(entries));
    const { plans, freeBoost } = await offerPlans(env);
    return json({ success: true, founding: plans.find((x: any) => x.isFounding) || plans[0], plans, freeBoost });
  }
  if (sub === 'offer-plans' && (method === 'POST' || method === 'PUT')) {
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return json({ error: 'Give the offer plan a name' }, 400);
    const slug = String(body.slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    if (!slug) return json({ error: 'Offer plan name needs letters or numbers' }, 400);
    const appliesTo = Array.isArray(body.applies_to) ? body.applies_to.filter((x: string) => OFFER_PRODUCTS.includes(x)) : FOUNDING_PRODUCTS;
    if (!appliesTo.length) return json({ error: 'Pick at least one plan this offer applies to' }, 400);
    const row: any = { slug, name, banner_text: String(body.banner_text || '').trim().slice(0, 280),
      percent: clampPct(body.percent), months: clampMonths(body.months),
      places: Math.min(100000, Math.max(0, Number(body.places) || 0)), applies_to: appliesTo,
      enabled: body.enabled !== false, auto_apply: body.auto_apply === true, updated_at: new Date().toISOString() };
    if (slug === 'founding') row.is_founding = true;
    const rows = await sbRows(env, 'offer_plans?on_conflict=slug', { method: 'POST', body: JSON.stringify(row) });
    if (!rows) return json({ error: 'Could not save offer plan. Has supabase/offer-plans.sql been run?' }, 500);
    // Only one auto-apply subscription offer at checkout.
    if (row.auto_apply) await sbRows(env, `offer_plans?slug=neq.${encodeURIComponent(slug)}&auto_apply=eq.true`, { method: 'PATCH', body: JSON.stringify({ auto_apply: false }) });
    await audit(env, user.id, 'offer_plan.save', row);
    const { plans, freeBoost } = await offerPlans(env);
    return json({ success: true, plans, freeBoost });
  }
  if (sub === 'offer-plans' && method === 'DELETE') {
    const slug = String(url.searchParams.get('slug') || '');
    if (slug === 'founding') return json({ error: 'Founding plan cannot be deleted — switch it off instead' }, 400);
    const rows = await sbRows(env, `offer_plans?slug=eq.${encodeURIComponent(slug)}`, { method: 'PATCH', body: JSON.stringify({ enabled: false, auto_apply: false }) });
    if (!rows?.length) return json({ error: 'Offer plan not found' }, 404);
    await audit(env, user.id, 'offer_plan.deactivate', { slug });
    const { plans, freeBoost } = await offerPlans(env);
    return json({ success: true, plans, freeBoost });
  }
  if (sub === 'benefit-packages' && method === 'GET') return json({ packages: await fetchBenefitPackages(env) });
  if (sub === 'benefit-packages' && (method === 'POST' || method === 'PUT')) {
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return json({ error: 'Give the benefit package a name' }, 400);
    const slug = String(body.slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    const creditType = BENEFIT_TYPES.includes(body.credit_type) ? body.credit_type : 'none';
    const appliesTo = Array.isArray(body.applies_to) ? body.applies_to.filter((x: string) => OFFER_PRODUCTS.includes(x)) : [];
    if (!appliesTo.length) return json({ error: 'Pick at least one plan/user type who gets this package' }, 400);
    const row = { slug, name, description: String(body.description || '').trim().slice(0, 280), credit_type: creditType,
      quantity: Math.min(1000, Math.max(0, Math.trunc(Number(body.quantity) || 0))),
      period: body.period === 'once' ? 'once' : 'month',
      duration_months: Math.min(120, Math.max(0, Math.trunc(Number(body.duration_months) || 0))),
      applies_to: appliesTo, active: body.active !== false, updated_at: new Date().toISOString() };
    const rows = await sbRows(env, 'benefit_packages?on_conflict=slug', { method: 'POST', body: JSON.stringify(row) });
    if (!rows) return json({ error: 'Could not save benefit package. Has supabase/benefit-packages.sql been run?' }, 500);
    await audit(env, user.id, 'benefit_package.save', row);
    return json({ success: true, packages: await fetchBenefitPackages(env) });
  }
  if (sub === 'benefit-packages' && method === 'DELETE') {
    const slug = String(url.searchParams.get('slug') || '');
    const rows = await sbRows(env, `benefit_packages?slug=eq.${encodeURIComponent(slug)}`, { method: 'DELETE' });
    if (!rows?.length) return json({ error: 'Benefit package not found' }, 404);
    await audit(env, user.id, 'benefit_package.delete', { slug });
    return json({ success: true, packages: await fetchBenefitPackages(env) });
  }
  if (sub === 'promos' && method === 'POST') {
    const body = await readJson(req);
    const code = String(body.code || '').trim().toUpperCase().slice(0, 40);
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) return json({ error: 'Code must be 3-40 letters/numbers' }, 400);
    const freeMonth = body.free_month === true;
    const percent = freeMonth ? 100 : Math.min(100, Math.max(1, Number(body.percent_off) || 0));
    if (!percent) return json({ error: 'percent_off or free_month required' }, 400);
    const row = { code, percent_off: percent, free_month: freeMonth,
      max_uses: Number(body.max_uses) > 0 ? Number(body.max_uses) : null,
      expires_at: body.expires_at ? new Date(body.expires_at).toISOString() : null, active: true };
    const rows = await sbRows(env, 'promo_codes?on_conflict=code', { method: 'POST', body: JSON.stringify(row) });
    if (!rows) return json({ error: 'Could not save promo. Has supabase/founding-offers.sql been run?' }, 500);
    await audit(env, user.id, 'promo.create', row);
    return json({ success: true, promo: rows[0] || row });
  }
  if (sub === 'promos' && method === 'DELETE') {
    const code = String(url.searchParams.get('code') || '').toUpperCase();
    const rows = await sbRows(env, `promo_codes?code=eq.${encodeURIComponent(code)}`, { method: 'PATCH', body: JSON.stringify({ active: false }) });
    if (!rows?.length) return json({ error: 'Promo not found' }, 404);
    await audit(env, user.id, 'promo.deactivate', { code });
    return json({ success: true });
  }

  if (sub === 'audit' && method === 'GET') {
    const q=(url.searchParams.get('q')||'').replace(/[,()*%\\]/g,' ').trim().slice(0,100);
    const filter=q?`&action=ilike.*${encodeURIComponent(q)}*`:'';
    const entries=(await sbRows(env, `admin_audit_log?select=id,admin_id,action,detail,created_at${filter}&order=created_at.desc&limit=200`))||[];
    const filtered=q?entries.filter((e:any)=>JSON.stringify(e).toLowerCase().includes(q.toLowerCase())):entries;
    return json({ entries: filtered });
  }

  if (sub === 'health' && method === 'GET') {
    const t0 = Date.now();
    const [dbUsers, settingsRows] = await Promise.all([sbCount(env,'profiles'), sbRows(env,'app_settings?select=key&limit=1')]);
    return json({ api:'ok', database: settingsRows===null?'error':'ok', users: dbUsers,
      stripeMode: String(env.STRIPE_SECRET_KEY||'').startsWith('sk_live')?'live':env.STRIPE_SECRET_KEY?'test':'not configured',
      stripeWebhook: env.STRIPE_WEBHOOK_SECRET?'configured':'missing', media: env.MEDIA_PUBLIC_BASE_URL?'r2-public':'supabase-storage-fallback',
      registrationOpen: (await fetchSettings(env)).registration_open !== false, checkedAt: new Date().toISOString(), ms: Date.now()-t0 });
  }
  if (sub === 'users/bulk' && method === 'POST') {
    const body = await readJson(req);
    const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x:any)=>UUID_RE.test(x)).slice(0,100) : [];
    const action = String(body.action||'');
    if (!ids.length) return json({ error:'Select at least one user' },400);
    if (!['suspend','unsuspend','grant_premium','grant_business','revoke_premium','revoke_business'].includes(action)) return json({ error:'Unsupported bulk action' },400);
    let done=0; const skipped: string[]=[];
    for (const id of ids) {
      if (id===user.id) { skipped.push(id); continue; }
      const targets = await adminUserRows(env, `&id=eq.${id}&limit=1`); const t=targets[0];
      if (!t || (action==='suspend' && t.is_admin)) { skipped.push(id); continue; }
      const patch:any = action==='suspend'?{is_suspended:true}:action==='unsuspend'?{is_suspended:false}
        :action==='grant_premium'?{premium_tier: body.plan==='apprentice_sponsor'?'apprentice_sponsor':'master_contractor'}
        :action==='grant_business'?{business_tier: body.plan==='manufacturer_showcase'?'manufacturer_showcase':'employer_pro'}
        :action==='revoke_premium'?{premium_tier:'none'}:{business_tier:'standard'};
      const r = await patchProfile(env,id,patch); if (r.ok) done++; else skipped.push(id);
    }
    await audit(env,user.id,`users.bulk.${action}`,{ids,done,skipped:skipped.length,plan:body.plan??null});
    return json({ success:true, done, skipped: skipped.length });
  }
  if (sub === 'content/bulk' && method === 'POST') {
    const body = await readJson(req);
    const type=String(body.type||''); const table=CONTENT_TABLES[type];
    const ids: string[] = Array.isArray(body.ids)?body.ids.filter((x:any)=>UUID_RE.test(x)).slice(0,100):[];
    const action=String(body.action||'');
    if (!table||!ids.length) return json({error:'Valid type and items required'},400);
    if (!['remove','boost','unboost','activate','draft'].includes(action)) return json({error:'Unsupported bulk action'},400);
    let done=0;
    for (const id of ids) {
      if (action==='remove') { const {count,ok}=await sbDeleteCount(env,`${table}?id=eq.${id}`); if(ok&&count)done++; continue; }
      const until=new Date(Date.now()+7*86400000).toISOString();
      const fields:any = action==='boost' ? (type==='classifieds'?{is_boosted:true,tier:'featured',boost_expires_at:until,status:'active'}:type==='jobs'?{is_featured:true,expires_at:until,status:'active'}:{is_boosted:true,expires_at:until,status:type==='stolen'?'ACTIVE_ALERT':'active'})
        : action==='unboost' ? (type==='classifieds'?{is_boosted:false,tier:'standard',boost_expires_at:null}:type==='jobs'?{is_featured:false}:{is_boosted:false})
        : { status: type==='stolen'?(action==='activate'?'ACTIVE_ALERT':'draft'):(action==='activate'?'active':'draft') };
      const rows=await sbRows(env,`${table}?id=eq.${id}`,{method:'PATCH',body:JSON.stringify(fields)}); if(rows?.length)done++;
    }
    await audit(env,user.id,`content.bulk.${action}`,{type,ids,done});
    return json({success:true,done,total:ids.length});
  }

  if (sub === 'wipe' && method === 'POST') {
    const body = await readJson(req);
    if (body.confirm !== 'WIPE') return json({ error: "confirm must be 'WIPE'" }, 400);
    await audit(env, user.id, 'wipe.start', {});
    const warnings: string[] = [];
    const deleted: Record<string, number> = { users: 0, profiles: 0, posts: 0, jobs: 0, classifieds: 0, courses: 0, stolenAlerts: 0, messages: 0, conversations: 0, entitlements: 0 };
    const add = async (key: string, path: string) => {
      const { count, ok } = await sbDeleteCount(env, path);
      deleted[key] += count;
      if (!ok) warnings.push(`delete failed: ${path.split('?')[0]}`);
    };
    // Test-titled content, whoever posted it (admins' content included;
    // admin accounts themselves are never deleted below).
    const titled = (col: string) => `or=${encodeURIComponent(`(${col}.ilike.*please ignore*,${col}.ilike.TEST:*)`)}`;
    await add('jobs', `jobs?${titled('title')}`);
    await add('classifieds', `marketplace_items?${titled('title')}`);
    await add('courses', `courses?${titled('title')}`);
    await add('stolenAlerts', `stolen_gear_alerts?${titled('item_title')}`);
    await add('posts', `posts?${titled('content')}`);
    // Test accounts: auth email pattern + known test profile names.
    const candidateIds = new Set<string>();
    for (let page = 1; page <= 20; page++) {
      const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users?per_page=1000&page=${page}`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } });
      if (!r.ok) { warnings.push('could not list auth users'); break; }
      const data: any = await r.json().catch(() => ({}));
      const authUsers: any[] = Array.isArray(data?.users) ? data.users : [];
      for (const u of authUsers) if (/^declan-muse-.*@muse\.ai$/i.test(u?.email || '')) candidateIds.add(u.id);
      if (authUsers.length < 1000) break;
    }
    const named = await sbRows(env, `profiles?select=id&name=in.${encodeURIComponent('("Test Profile","Second Tester")')}`);
    for (const r of named || []) candidateIds.add(r.id);
    candidateIds.delete(user.id);
    // Never delete admins, even if a test-named profile was promoted.
    let ids = [...candidateIds].filter(id => UUID_RE.test(id));
    if (ids.length) {
      const flags = await sbRows(env, `profiles?select=id,is_admin&id=in.(${ids.join(',')})`);
      const adminIds = new Set((flags || []).filter(r => r.is_admin === true).map(r => r.id));
      if (flags === null) warnings.push('is_admin check unavailable; refusing to delete users without it');
      ids = flags === null ? [] : ids.filter(id => !adminIds.has(id));
    }
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const inList = `in.(${chunk.join(',')})`;
      await add('posts', `posts?user_id=${inList}`);
      await add('jobs', `jobs?employer_id=${inList}`);
      await add('classifieds', `marketplace_items?seller_id=${inList}`);
      await add('courses', `courses?provider_id=${inList}`);
      await add('stolenAlerts', `stolen_gear_alerts?reporter_id=${inList}`);
      await add('messages', `messages?sender_id=${inList}`);
      await add('messages', `messages?recipient_id=${inList}`);
      await add('entitlements', `stripe_entitlements?user_id=${inList}`);
      await sbRows(env, `push_tokens?user_id=${inList}`, { method: 'DELETE' });
      for (const id of chunk) await add('conversations', `conversations?participant_ids=cs.{${id}}`);
      await add('profiles', `profiles?id=${inList}`);
      for (const id of chunk) {
        const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } });
        if (r.ok) deleted.users++; else warnings.push(`auth delete failed for ${id}`);
      }
    }
    await audit(env, user.id, 'wipe.complete', { deleted, warnings });
    return json({ success: true, deleted, warnings });
  }

  return json({ error: 'Not found' }, 404);
}

export async function onRequest(context: { request: Request; env: Env; params: any }): Promise<Response> {
  const { request: req, env } = context;
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, '');
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const strict = path === 'uploads' || path.startsWith('stripe/create');
  const isAdminPath = path === 'admin' || path.startsWith('admin/');
  if (!rateLimit(rl, isAdminPath ? `${ip}:admin` : `${ip}:${path}`, isAdminPath ? 60 : strict ? 20 : 120, 60_000)) return json({ error: 'Rate limit exceeded. Please try again in a minute.' }, 429);
  const origin = String(env.APP_ORIGIN || '').replace(/\/$/, '');

  try {
    if (path === 'health' && req.method === 'GET') return json({ status: 'ok', runtime: 'cloudflare-pages-functions', timestamp: new Date().toISOString() });
    // Public pricing (admin-editable table, catalogue fallback): labels in
    // the app must match what checkout will actually charge.
    if ((path === 'pricing' || path === 'pricing/') && req.method === 'GET') {
      let pricing = cataloguePricingRows();
      try { if (env.SUPABASE_SERVICE_ROLE_KEY) pricing = await fetchPricing(env); } catch { /* catalogue */ }
      return json({ pricing: pricing.filter(p => p.active !== false).map(p => ({ product_id: p.product_id, label: p.label, amount_cents: p.amount_cents, currency: p.currency, interval: p.interval, tagline: p.tagline || '', description: p.description || '', duration_text: p.duration_text || '', benefits: p.benefits || [], annual_months_free: p.annual_months_free ?? 2, annual_enabled: p.annual_enabled !== false, annual_amount_cents: annualAmountCents(p.amount_cents, p.annual_months_free ?? 2), sort_order: p.sort_order ?? 0 })) });
    }
    if (path === 'profile-view' && req.method === 'POST') {
      const viewer = await authUser(env, req); const body = await readJson(req).catch(() => ({}));
      const profileId = String(body.profileId || '');
      if (!/^[0-9a-f-]{36}$/i.test(profileId)) return json({ error: 'profileId required' }, 400);
      if (viewer?.id !== profileId) await sb(env, 'profile_views', { method: 'POST', body: JSON.stringify({ profile_id: profileId, viewer_id: viewer?.id || null }) });
      return json({ success: true });
    }
    if (path === 'my-profile-views' && req.method === 'GET') {
      const viewer = await authUser(env, req); if (!viewer) return json({ error: 'Sign in required' }, 401);
      const rows = await sbRows(env, `profile_views?select=id,created_at&profile_id=eq.${viewer.id}&order=created_at.desc&limit=1000`);
      const since = Date.now() - 30 * 86400000;
      return json({ total: rows?.length || 0, last30d: (rows || []).filter((r: any) => Date.parse(r.created_at) > since).length });
    }
    if (path === 'stripe/config' && req.method === 'GET') return json({ configured: Boolean(env.STRIPE_SECRET_KEY), publishableKey: env.VITE_STRIPE_PUBLISHABLE_KEY || '', currency: 'eur' });
    // Public app settings (registration gate + maintenance banner). No auth:
    // the app must honour these before/without a session. Defaults apply
    // until supabase/admin-dashboard.sql (§19) has been run.
    if ((path === 'offers' || path === 'offers/') && req.method === 'GET') {
      let founding: any = { slug: 'founding', name: 'Founding Members', bannerText: '', appliesTo: FOUNDING_PRODUCTS, enabled: true, percent: 50, months: 12, places: 100, claimed: 0, left: 100, freeBoost: false };
      try { if (env.SUPABASE_SERVICE_ROLE_KEY) founding = (await activeOffer(env)) || { ...founding, enabled: false }; } catch { /* defaults */ }
      const benefitPackages = env.SUPABASE_SERVICE_ROLE_KEY ? (await fetchBenefitPackages(env)).filter((x:any)=>x.active) : []; return json({ founding, activeOffer: founding, benefitPackages });
    }
    if ((path === 'settings' || path === 'settings/') && req.method === 'GET') {
      // Whitelist only the safe public flags; never return the raw
      // app_settings dict, so future internal keys cannot leak. Fail open
      // to defaults if settings storage is unavailable.
      let settings: Record<string, any> = { ...SETTING_DEFAULTS };
      try { if (env.SUPABASE_SERVICE_ROLE_KEY) settings = await fetchSettings(env); } catch { /* defaults */ }
      const publicSettings = {
        registration_open: settings.registration_open !== false,
        maintenance_banner: typeof settings.maintenance_banner === 'string' ? settings.maintenance_banner : '',
      };
      return json({ ...publicSettings, settings: publicSettings });
    }

    if (path === 'stripe/webhook' && req.method === 'POST') {
      if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) return json({ error: 'Stripe webhook is not configured' }, 503);
      const raw = await req.text();
      const ok = await verifyStripeSignature(raw, req.headers.get('stripe-signature') || '', env.STRIPE_WEBHOOK_SECRET);
      if (!ok) return json({ error: 'Invalid webhook signature' }, 400);
      const event = JSON.parse(raw);
      const obj = event.data?.object || {};
      if (event.type === 'checkout.session.completed' && obj.payment_status === 'paid') {
        await applyEntitlement(env, obj.metadata || {}, 'paid', { sessionId: obj.id, subscriptionId: typeof obj.subscription === 'string' ? obj.subscription : undefined, customerId: typeof obj.customer === 'string' ? obj.customer : undefined });
        // Founding place claimed only on paid webhook, idempotent per user.
        if (obj.metadata?.founding === '1' && obj.metadata?.userId) {
          await sb(env, `profiles?id=eq.${obj.metadata.userId}&is_founding=eq.false`, { method: 'PATCH', body: JSON.stringify({ is_founding: true, founding_claimed_at: new Date().toISOString() }) });
          await audit(env, obj.metadata.userId, 'founding.claim', { product_id: obj.metadata.productId });
        }
        if (obj.metadata?.offerPlan && obj.metadata?.userId) {
          await sb(env, 'offer_claims?on_conflict=session_id', { method: 'POST', headers: { prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify({ plan_slug: obj.metadata.offerPlan, user_id: obj.metadata.userId, session_id: obj.id }) });
          await audit(env, obj.metadata.userId, 'offer_plan.claim', { plan: obj.metadata.offerPlan, product_id: obj.metadata.productId });
        }
        if (obj.metadata?.promo && obj.metadata?.userId) {
          const ins = await sb(env, 'promo_redemptions?on_conflict=session_id', { method: 'POST', headers: { prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify({ code: obj.metadata.promo, user_id: obj.metadata.userId, session_id: obj.id }) });
          const rows: any = ins.ok ? await ins.json().catch(() => []) : [];
          if (Array.isArray(rows) && rows.length) {
            const cur = await sbRows(env, `promo_codes?code=eq.${encodeURIComponent(obj.metadata.promo)}&select=uses`);
            if (cur?.length) await sb(env, `promo_codes?code=eq.${encodeURIComponent(obj.metadata.promo)}`, { method: 'PATCH', body: JSON.stringify({ uses: (cur[0].uses || 0) + 1 }) });
          }
        }
      } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
        const item0 = obj.items?.data?.[0];
        await applyEntitlement(env, obj.metadata || {}, event.type.endsWith('deleted') ? 'cancelled' : obj.status, { subscriptionId: obj.id, customerId: typeof obj.customer === 'string' ? obj.customer : undefined, periodEnd: typeof obj.current_period_end === 'number' ? obj.current_period_end : typeof item0?.current_period_end === 'number' ? item0.current_period_end : undefined, billingInterval: item0?.price?.recurring?.interval || obj.metadata?.billingInterval });
      } else if (event.type === 'invoice.paid' && typeof obj.subscription === 'string') {
        const sub = await stripeApi(env, `subscriptions/${obj.subscription}`, undefined, 'GET');
        if (sub.metadata?.userId && sub.metadata?.productId) {
          const item0 = sub.items?.data?.[0];
          await grantSubscriptionCredits(env, sub.metadata.userId, sub.metadata.productId, typeof sub.current_period_end === 'number' ? sub.current_period_end : typeof item0?.current_period_end === 'number' ? item0.current_period_end : undefined, item0?.price?.recurring?.interval || sub.metadata?.billingInterval);
        }
      } else if (event.type === 'invoice.payment_failed' && typeof obj.subscription === 'string') {
        const sub = await stripeApi(env, `subscriptions/${obj.subscription}`, undefined, 'GET');
        await applyEntitlement(env, sub.metadata || {}, 'past_due', { subscriptionId: sub.id, customerId: typeof sub.customer === 'string' ? sub.customer : undefined, periodEnd: typeof sub.current_period_end === 'number' ? sub.current_period_end : undefined });
      }
      return json({ received: true });
    }

    // Legacy JSON-file content API is retired in production.
    if (['posts','jobs','marketplace','stolen-alerts'].some(p => path === p || path.startsWith(p + '/'))) {
      return json({ error: 'This endpoint is retired. Content is served from Supabase.', code: 'gone' }, 410);
    }

    const user = await authUser(env, req);
    if (!user) return json({ error: 'Your session expired — sign in again.', code: 'session_expired' }, 401);

    if (isAdminPath) {
      if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'Admin is not configured' }, 503);
      const flags = await profileFlags(env, user.id);
      if (!flags?.is_admin) return json({ error: 'Admin access required' }, 403);
      return handleAdmin(env, req, url, path, user);
    }

    // Suspended accounts cannot mutate/checkout/upload. Checked cheaply only
    // on those paths (one indexed profile read); reads, billing portal and
    // account deletion stay available. Missing §19 columns -> not suspended.
    const mutating = req.method !== 'GET' && path !== 'account' && !path.startsWith('billing/');
    if (mutating && env.SUPABASE_SERVICE_ROLE_KEY) {
      const flags = await profileFlags(env, user.id);
      if (flags?.is_suspended && !flags.is_admin) return json({ error: 'Account suspended', code: 'suspended' }, 403);
    }

    if (path === 'provider/verification' && req.method === 'POST') {
      const body = await readJson(req);
      const orgType = ['government_nonprofit','etb','technological_university','private_provider'].includes(body.orgType) ? body.orgType : null;
      const orgName = typeof body.orgName === 'string' ? body.orgName.trim().slice(0,200) : '';
      const domain = typeof body.emailDomain === 'string' ? body.emailDomain.trim().toLowerCase().replace(/^@/, '').slice(0,200) : '';
      const details = typeof body.details === 'string' ? body.details.trim().slice(0,2000) : '';
      if (!orgType || !orgName || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return json({ error: 'Organisation type, organisation name and a valid official email domain are required' }, 400);
      const me = await sbRows(env, `profiles?id=eq.${user.id}&select=provider_status,email`);
      if (me?.[0]?.provider_status === 'verified') return json({ success: true, status: 'verified', message: 'Already verified — reduced rate unlocked.' });
      const rows = await sbRows(env, `profiles?id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ account_type: 'training_provider', training_provider_category: orgType, provider_org_name: orgName, provider_email_domain: domain, provider_verification_details: details, provider_submitted_at: new Date().toISOString(), provider_status: 'pending_verification' }) });
      if (!rows) return json({ error: 'Could not submit verification. Has supabase/provider-verification.sql been run?' }, 500);
      await audit(env, user.id, 'provider.verification_submit', { org_type: orgType, org_name: orgName, email_domain: domain });
      return json({ success: true, status: 'pending_verification', message: 'Verification submitted. You can draft courses now; publishing unlocks after admin approval and an active provider plan.' });
    }
    if (path === 'supplier/claim' && req.method === 'POST') {
      const rows = await sbRows(env, `profiles?id=eq.${user.id}&select=supplier_type,supplier_status`);
      if (!rows?.length || !rows[0].supplier_type) return json({ error: 'Supplier profile required' }, 400);
      const left = await rpc(env, 'grant_credits', { p_user: user.id, p_type: 'ad_standard', p_amount: 1, p_period: 'supplier-welcome', p_expires: new Date(Date.now()+90*86400000).toISOString(), p_source: 'supplier_welcome' });
      await audit(env, user.id, 'supplier.claim', { supplier_type: rows[0].supplier_type, ad_credits_left: left });
      return json({ success: true, freeAdCredits: left, message: 'Free supplier profile active — 1 free Standard feed ad credit added.' });
    }
    if (path === 'uploads' && req.method === 'POST') {
      if (!env.MEDIA || !env.MEDIA_PUBLIC_BASE_URL) return json({ error: 'Media storage is not configured yet.', code: 'storage_not_configured' }, 501);
      const form = await req.formData();
      const file: any = form.get('file');
      if (!file || typeof file.arrayBuffer !== 'function') return json({ error: 'file is required' }, 400);
      const check = validateUpload(file.type || '', file.size || 0);
      if (!check.ok) return json({ error: check.error }, 400);
      const key = `uploads/${user.id}/${crypto.randomUUID()}.${check.ext}`;
      await env.MEDIA.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type, cacheControl: 'public, max-age=31536000, immutable' } });
      return json({ url: `${String(env.MEDIA_PUBLIC_BASE_URL).replace(/\/$/,'')}/${key}`, key, kind: check.kind });
    }

    if (path === 'push/register' && (req.method === 'POST' || req.method === 'DELETE')) {
      if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'Push registration is not configured' }, 503);
      const body = await readJson(req);
      const token = typeof body.token === 'string' ? body.token.slice(0, 512) : '';
      if (!token) return json({ error: 'token is required' }, 400);
      if (req.method === 'DELETE') {
        await sb(env, `push_tokens?token=eq.${encodeURIComponent(token)}&user_id=eq.${user.id}`, { method: 'DELETE' });
      } else {
        const platform = ['ios','android','web'].includes(body.platform) ? body.platform : 'web';
        const r = await sb(env, 'push_tokens?on_conflict=token', { method: 'POST', body: JSON.stringify({ token, platform, user_id: user.id, updated_at: new Date().toISOString() }) });
        if (!r.ok) return json({ error: 'Could not register push token. Has schema §11 been run?' }, 500);
      }
      return json({ success: true });
    }

    if (path === 'account' && req.method === 'DELETE') {
      if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'Account deletion is not configured' }, 503);
      await sb(env, `conversations?participant_ids=cs.{${user.id}}`, { method: 'DELETE' });
      await sb(env, `push_tokens?user_id=eq.${user.id}`, { method: 'DELETE' });
      const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } });
      if (!r.ok) return json({ error: 'Account deletion failed. Please contact support.' }, 500);
      return json({ success: true });
    }


    if (path === 'billing/details' && req.method === 'GET') {
      const p = await billingProfile(env, user.id);
      return json({ billing: billingDetailsOf(p, user.email), hasBillingAccount: Boolean(p?.stripe_customer_id) });
    }
    if (path === 'billing/details' && req.method === 'PUT') {
      const body = await readJson(req);
      const clean = (v: any, n: number) => typeof v === 'string' ? v.trim().slice(0, n) : '';
      const email = clean(body.email, 200);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Billing email is not valid' }, 400);
      const country = (clean(body.country, 2) || 'IE').toUpperCase();
      if (!/^[A-Z]{2}$/.test(country)) return json({ error: 'Country must be a 2-letter code (e.g. IE)' }, 400);
      const patch = { billing_name: clean(body.name, 200) || null, billing_email: email || null,
        billing_address_line1: clean(body.addressLine1, 200) || null, billing_address_line2: clean(body.addressLine2, 200) || null,
        billing_city: clean(body.city, 100) || null, billing_postcode: clean(body.postcode, 20) || null,
        billing_country: country, billing_vat_number: clean(body.vatNumber, 30).toUpperCase() || null };
      const rows = await sbRows(env, `profiles?id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      if (!rows) return json({ error: 'Could not save billing details. Has supabase/annual-billing-invoices.sql been run?' }, 500);
      let synced = false;
      if (env.STRIPE_SECRET_KEY) { try { await syncStripeCustomer(env, user); synced = true; } catch { /* saved locally; syncs at checkout */ } }
      await audit(env, user.id, 'billing.details_update', { synced });
      const p = await billingProfile(env, user.id);
      return json({ success: true, billing: billingDetailsOf(p, user.email), syncedToStripe: synced });
    }
    if (path === 'billing/credits-sync' && req.method === 'POST') {
      const annualPlans = env.SUPABASE_SERVICE_ROLE_KEY ? await syncAnnualCredits(env, user.id).catch(() => 0) : 0;
      return json({ success: true, annualPlans });
    }
    if (path === 'billing/invoices' && req.method === 'GET') {
      if (env.SUPABASE_SERVICE_ROLE_KEY) await syncAnnualCredits(env, user.id).catch(() => 0);
      const p = await billingProfile(env, user.id);
      if (!env.STRIPE_SECRET_KEY || !p?.stripe_customer_id) return json({ invoices: [], billing: billingDetailsOf(p, user.email) });
      return json({ invoices: await listInvoices(env, p.stripe_customer_id), billing: billingDetailsOf(p, user.email) });
    }
    const emailInv = path.match(/^billing\/invoices\/([^/]+)\/email$/);
    if (emailInv && req.method === 'POST') {
      if (!env.STRIPE_SECRET_KEY) return json({ error: 'Stripe is not configured' }, 503);
      const invoiceId = decodeURIComponent(emailInv[1]);
      if (!/^(in_|ch_)[A-Za-z0-9_]+$/.test(invoiceId)) return json({ error: 'Invalid invoice id' }, 400);
      const body = await readJson(req).catch(() => ({}));
      const p = await billingProfile(env, user.id);
      if (!p?.stripe_customer_id) return json({ error: 'No billing account yet — invoices appear after your first payment' }, 404);
      const email = String(body.email || billingDetailsOf(p, user.email).email || '').trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'A valid email is required' }, 400);
      const sent = await emailInvoice(env, p.stripe_customer_id, invoiceId, email);
      if (!sent) return json({ error: 'Invoice does not belong to you' }, 403);
      await audit(env, user.id, 'invoice.email', { invoice_id: invoiceId, email, method: sent.method });
      return json({ success: true, email, method: sent.method, message: `Sent to ${email}` });
    }

    if (path === 'stripe/create-checkout-session' && req.method === 'POST') {
      if (!env.STRIPE_SECRET_KEY) return json({ error: 'Stripe is not configured' }, 503);
      if (!origin) return json({ error: 'APP_ORIGIN is not configured' }, 503);
      const body = await readJson(req);
      const productId = typeof body.productId === 'string' ? body.productId : '';
      const product = PRICE_CATALOGUE[productId];
      if (!product) return json({ error: 'Unknown productId' }, 400);
      if (productId === 'homeowner_free') return json({ error: 'Homeowner Free is free — no checkout or upgrade is required.', code: 'free_plan' }, 400);
      if (productId === 'provider_public') {
        const me = await sbRows(env, `profiles?id=eq.${user.id}&select=provider_status`);
        if (me?.[0]?.provider_status !== 'verified') return json({ error: 'Reduced provider rate is locked until admin verification is approved. Submit verification first — no payment is taken before approval.', code: 'provider_verification_required' }, 403);
      }
      const itemId = typeof body.itemId === 'string' ? body.itemId.slice(0, 200) : '';
      // Admin-editable pricing wins: amount/label/active come from the
      // pricing table (service role) when a row exists. No row / table not
      // created yet / read error -> hardcoded catalogue fallback. The client
      // never supplies an amount either way.
      let amountCents = product.amountCents;
      let label = product.name;
      let currency = 'eur';
      let vatInclusive = true;
      let interval = 'month';
      let pricingRow: any = null;
      if (env.SUPABASE_SERVICE_ROLE_KEY) {
        const rows = await sbRows(env, `pricing?select=product_id,label,amount_cents,currency,interval,active,vat_inclusive,annual_months_free,annual_enabled&product_id=eq.${encodeURIComponent(productId)}&limit=1`)
          || await sbRows(env, `pricing?select=product_id,label,amount_cents,currency,interval,active,vat_inclusive&product_id=eq.${encodeURIComponent(productId)}&limit=1`);
        pricingRow = rows?.[0] || null;
      }
      if (pricingRow) {
        if (pricingRow.active === false) return json({ error: 'Product unavailable' }, 400);
        if (Number.isInteger(pricingRow.amount_cents) && pricingRow.amount_cents > 0) amountCents = pricingRow.amount_cents;
        if (typeof pricingRow.label === 'string' && pricingRow.label.trim()) label = pricingRow.label.trim().slice(0, 120);
        if (typeof pricingRow.currency === 'string' && /^[a-z]{3}$/i.test(pricingRow.currency)) currency = pricingRow.currency.toLowerCase();
        vatInclusive = pricingRow.vat_inclusive !== false;
        if (['day', 'week', 'month', 'year'].includes(pricingRow.interval)) interval = pricingRow.interval;
      }
      // A fixed Stripe Price id would silently ignore admin price edits, so
      // it only applies when there is no pricing-table row for the product.
      if (!amountCents || amountCents <= 0) return json({ error: 'This product is free — no checkout needed' }, 400);
      const priceOverride = pricingRow ? undefined : env[`STRIPE_PRICE_${productId.toUpperCase()}`];
      // Annual billing: 2 months free by default (10x monthly), admin-editable
      // per plan in Prices. Server computes the amount; client only picks.
      const billingInterval = product.mode === 'subscription' && body.billingInterval === 'year' ? 'year' : 'month';
      const annualMonthsFree = pricingRow?.annual_months_free ?? 2;
      if (billingInterval === 'year') {
        if (pricingRow?.annual_enabled === false) return json({ error: 'Annual billing is not available for this plan' }, 400);
        amountCents = annualAmountCents(amountCents, annualMonthsFree);
        interval = 'year';
        label = `${label} — Annual${annualMonthsFree > 0 ? ` (${annualMonthsFree} month${annualMonthsFree === 1 ? '' : 's'} free)` : ''}`;
      }
      // Real Stripe customer carrying business/VAT details, so every
      // payment produces a proper invoice/receipt for the business.
      let customerId = '';
      try { customerId = await syncStripeCustomer(env, user); } catch { /* fall back to email below */ }
      const billProfile = await billingProfile(env, user.id).catch(() => null);
      const receiptEmail = billingDetailsOf(billProfile, user.email).email || user.email;
      const params: Record<string,string|number|undefined> = {
        mode: product.mode, customer: customerId || undefined, customer_email: customerId ? undefined : user.email, client_reference_id: user.id,
        'metadata[userId]': user.id, 'metadata[productId]': productId, 'metadata[type]': product.type, 'metadata[itemId]': itemId, 'metadata[billingInterval]': billingInterval,
        success_url: `${origin}/?stripe_success=true&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?stripe_cancelled=true`,
        'line_items[0][quantity]': 1,
      };
      if (product.mode === 'subscription') { params['subscription_data[metadata][userId]'] = user.id; params['subscription_data[metadata][productId]'] = productId; params['subscription_data[metadata][type]'] = product.type; params['subscription_data[metadata][itemId]'] = itemId; params['subscription_data[metadata][billingInterval]'] = billingInterval; }
      else {
        // One-off purchases get a Stripe invoice (PDF) + emailed receipt.
        params['invoice_creation[enabled]'] = 'true';
        // No receipt_email: Managed Payments always receipts the customer
        // email (synced from billing details above) and rejects the param.
        params['payment_intent_data[description]'] = label;
      }
      if (priceOverride && billingInterval === 'month') params['line_items[0][price]'] = priceOverride;
      else {
        params['line_items[0][price_data][currency]'] = currency;
        params['line_items[0][price_data][unit_amount]'] = amountCents;
        params['line_items[0][price_data][tax_behavior]'] = vatInclusive ? 'inclusive' : 'exclusive'; // advertised price includes VAT unless admin turned it off
        params['line_items[0][price_data][product_data][name]'] = label;
        params['line_items[0][price_data][product_data][description]'] = 'Crafted TradeNet';
        params['line_items[0][price_data][product_data][tax_code]'] = 'txcd_10000000'; // General electronically supplied services — required by Stripe Managed Payments
        if (product.mode === 'subscription') params['line_items[0][price_data][recurring][interval]'] = interval;
      }
      // Offers: promo code (server-validated) takes precedence; otherwise
      // founding discount auto-applies to business/provider subscriptions.
      let offerNote = '';
      try {
      const creditType = CREDIT_PRODUCTS[productId];
      if (creditType && itemId && !body.promoCode) {
        const left = await rpc(env, 'consume_credit', { p_user: user.id, p_type: creditType, p_ref: itemId });
        if (typeof left === 'number' && left >= 0) {
          if (productId === 'job_tier_1') await sb(env, `jobs?id=eq.${encodeURIComponent(itemId)}&employer_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) });
          if (productId === 'ad_tier_1') await sb(env, `posts?id=eq.${encodeURIComponent(itemId)}&user_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', expires_at: new Date(Date.now() + 7 * 86400000).toISOString() }) });
          if (productId === 'class_tier_2') await sb(env, `marketplace_items?id=eq.${encodeURIComponent(itemId)}&seller_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', is_boosted: true, tier: 'featured', boost_expires_at: new Date(Date.now() + 7 * 86400000).toISOString() }) });
          if (productId === 'stolen_tier_2') { await sb(env, `stolen_gear_alerts?id=eq.${encodeURIComponent(itemId)}&reporter_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'ACTIVE_ALERT', tier: 'county', is_boosted: true, expires_at: new Date(Date.now() + 5 * 86400000).toISOString() }) }); await rpc(env, 'broadcast_stolen_alert', { p_alert_id: itemId }); }
          await audit(env, user.id, 'credit.consume', { product_id: productId, item_id: itemId, left });
          return json({ free: true, offerNote: `1 included credit used — ${left} left this period` });
        }
      }
      const promoCode = typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase().slice(0, 40) : '';
      if (promoCode) {
        const rows = await sbRows(env, `promo_codes?code=eq.${encodeURIComponent(promoCode)}&select=*&limit=1`);
        const promo = rows?.[0];
        if (!promo || promo.active === false) return json({ error: 'Promo code not recognised' }, 400);
        if (promo.expires_at && Date.parse(promo.expires_at) < Date.now()) return json({ error: 'Promo code has expired' }, 400);
        if (promo.max_uses && (promo.uses || 0) >= promo.max_uses) return json({ error: 'Promo code fully used' }, 400);
        const pct = promo.free_month ? 100 : Number(promo.percent_off);
        // A promo is worth one month: on an annual invoice scale it so a
        // "free month" does not become a free year.
        const effectivePct = billingInterval === 'year' ? Math.round((pct / 12) * 100) / 100 : pct;
        const coupon = await ensureCoupon(env, `crafted-promo-${promoCode.toLowerCase()}-${effectivePct}`, {
          percent_off: effectivePct, duration: 'once', name: `Crafted promo ${promoCode}` });
        params['discounts[0][coupon]'] = coupon.id;
        params['metadata[promo]'] = promoCode;
        if (product.mode === 'subscription') params['subscription_data[metadata][promo]'] = promoCode;
        offerNote = promo.free_month ? 'Promo applied — first month free' : `Promo applied — ${pct}% off${billingInterval === 'year' ? ' one month of the annual price' : ''}`;
      } else if (product.mode === 'subscription') {
        const f: any = await activeOffer(env);
        if (f && f.appliesTo.includes(productId)) {
          let already = false;
          if (f.isFounding) { const me = await sbRows(env, `profiles?id=eq.${user.id}&select=is_founding`); already = me?.[0]?.is_founding === true; }
          else { const c = await sbRows(env, `offer_claims?plan_slug=eq.${encodeURIComponent(f.slug)}&user_id=eq.${user.id}&select=id`); already = Boolean(c?.length); }
          if (already || f.left > 0) {
            const coupon = await ensureCoupon(env, `crafted-offer-${f.slug}-${f.percent}-${f.months}`, {
              percent_off: f.percent, duration: 'repeating', duration_in_months: f.months, name: `${f.name} ${f.percent}% off ${f.months}mo` });
            params['discounts[0][coupon]'] = coupon.id;
            params['metadata[offerPlan]'] = f.slug;
            params['subscription_data[metadata][offerPlan]'] = f.slug;
            if (f.isFounding) { params['metadata[founding]'] = '1'; params['subscription_data[metadata][founding]'] = '1'; }
            offerNote = `${f.name} — ${f.percent}% off for ${f.months} months`;
          }
        }
      }
      // Free first boost offer: no Stripe session, apply directly once.
      if (productId === 'class_tier_2' && itemId && !promoCode) {
        const f = await foundingState(env);
        if (f.freeBoost) {
          const me = await sbRows(env, `profiles?id=eq.${user.id}&select=free_boost_used_at`);
          if (me?.length && !me[0].free_boost_used_at) {
            const until = new Date(Date.now() + 7 * 86400000).toISOString();
            const rows = await sbRows(env, `marketplace_items?id=eq.${encodeURIComponent(itemId)}&seller_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', is_boosted: true, tier: 'featured', boost_expires_at: until }) });
            if (rows?.length) {
              await sb(env, `profiles?id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ free_boost_used_at: new Date().toISOString() }) });
              await audit(env, user.id, 'offer.free_boost', { item_id: itemId });
              return json({ free: true, offerNote: 'Free first boost applied — pinned for 7 days' });
            }
          }
        }
      }
      } catch (e: any) { return json({ error: `Offer failed: ${e?.message || 'unknown'}` }, 502); }
      let session: any;
      try { session = await stripeApi(env, 'checkout/sessions', params); }
      catch (e: any) { return json({ error: `Stripe checkout failed: ${e?.message || 'unknown'}` }, 502); }
      return json({ sessionId: session.id, url: session.url, billingInterval, amountCents, offerNote: [offerNote, billingInterval === 'year' ? `Annual billing — ${annualMonthsFree} month${annualMonthsFree === 1 ? '' : 's'} free, credits still granted monthly` : ''].filter(Boolean).join('. ') });
    }

    if (path === 'stripe/create-portal-session' && req.method === 'POST') {
      if (!env.STRIPE_SECRET_KEY || !origin || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'Billing portal is not configured' }, 503);
      const r = await sb(env, `profiles?id=eq.${user.id}&select=stripe_customer_id`);
      const rows: any = await r.json().catch(() => []);
      const customer = rows?.[0]?.stripe_customer_id;
      if (!customer) return json({ error: 'No billing account found for your profile yet' }, 404);
      const portal = await stripeApi(env, 'billing_portal/sessions', { customer, return_url: origin });
      return json({ url: portal.url });
    }

    if (path === 'stripe/verify-session' && req.method === 'GET') {
      if (!env.STRIPE_SECRET_KEY) return json({ error: 'Stripe is not configured' }, 503);
      const sessionId = url.searchParams.get('sessionId') || '';
      if (!sessionId) return json({ error: 'sessionId parameter is required' }, 400);
      const session = await stripeApi(env, `checkout/sessions/${encodeURIComponent(sessionId)}`, undefined, 'GET');
      if (session.metadata?.userId !== user.id) return json({ error: 'This checkout session does not belong to you' }, 403);
      return json({ paid: session.payment_status === 'paid', status: session.status, productId: session.metadata?.productId || null });
    }

    return json({ error: 'Not found' }, 404);
  } catch (err: any) {
    console.error('[api]', path, err?.message);
    return json({ error: err?.message === 'body_too_large' ? 'Request body too large' : 'Request failed' }, err?.message === 'body_too_large' ? 413 : 500);
  }
}
