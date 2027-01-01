// Cloudflare Pages Functions API — production home for /api/*.
// Replaces the Express server in production (server.ts is local-dev only).
// No JSON-file database: content lives in Supabase, media in R2.
// Security invariants (PR #1): JWT-verified user id, server price catalogue,
// webhook-only entitlements, owner checks, fixed APP_ORIGIN redirects.
import { PRICE_CATALOGUE, validateUpload, rateLimit, verifyStripeSignature, formEncode } from '../_lib';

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
async function applyEntitlement(env: Env, metadata: Record<string,string>, status: string, refs: { sessionId?: string; subscriptionId?: string; customerId?: string; periodEnd?: number }) {
  const { userId, productId, itemId } = metadata || {};
  const product = PRICE_CATALOGUE[productId];
  if (!userId || !product) return;
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY not configured');
  const active = ['active','paid','trialing'].includes(status);
  const conflict = refs.subscriptionId ? 'stripe_subscription_id' : 'stripe_checkout_session_id';
  const r = await sb(env, `stripe_entitlements?on_conflict=${conflict}`, { method: 'POST', body: JSON.stringify({
    user_id: userId, product_id: productId, item_id: itemId || null, status: active ? 'active' : status,
    stripe_customer_id: refs.customerId || null, stripe_subscription_id: refs.subscriptionId || null,
    stripe_checkout_session_id: refs.sessionId || null, updated_at: new Date().toISOString(),
  })});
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
        : new Date(Date.now() + 32 * 86400000).toISOString();
      update = active
        ? { provider_plan: product.providerPlan, provider_expires_at: expires }
        : { provider_plan: 'none', provider_expires_at: null };
    } else if (active) {
      update = { premium_tier: product.premiumTier || 'none', ...(product.businessTier ? { business_tier: product.businessTier } : {}) };
    } else {
      update = { premium_tier: 'none', business_tier: 'standard' };
    }
    const pr = await sb(env, `profiles?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify(update) });
    if (!pr.ok) throw new Error(`Profile entitlement update failed: ${await pr.text()}`);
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
  if (active && product.type === 'job' && itemId && productId.startsWith('job_')) {
    const jr = await sb(env, `jobs?id=eq.${encodeURIComponent(itemId)}&employer_id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ status: 'active', is_featured: productId !== 'job_tier_1' }) });
    if (!jr.ok) throw new Error(`Job entitlement update failed: ${await jr.text()}`);
  }
}

export async function onRequest(context: { request: Request; env: Env; params: any }): Promise<Response> {
  const { request: req, env } = context;
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, '');
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const strict = path === 'uploads' || path.startsWith('stripe/create');
  if (!rateLimit(rl, `${ip}:${path}`, strict ? 20 : 120, 60_000)) return json({ error: 'Rate limit exceeded. Please try again in a minute.' }, 429);
  const origin = String(env.APP_ORIGIN || '').replace(/\/$/, '');

  try {
    if (path === 'health' && req.method === 'GET') return json({ status: 'ok', runtime: 'cloudflare-pages-functions', timestamp: new Date().toISOString() });
    if (path === 'stripe/config' && req.method === 'GET') return json({ configured: Boolean(env.STRIPE_SECRET_KEY), publishableKey: env.VITE_STRIPE_PUBLISHABLE_KEY || '', currency: 'eur' });

    if (path === 'stripe/webhook' && req.method === 'POST') {
      if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) return json({ error: 'Stripe webhook is not configured' }, 503);
      const raw = await req.text();
      const ok = await verifyStripeSignature(raw, req.headers.get('stripe-signature') || '', env.STRIPE_WEBHOOK_SECRET);
      if (!ok) return json({ error: 'Invalid webhook signature' }, 400);
      const event = JSON.parse(raw);
      const obj = event.data?.object || {};
      if (event.type === 'checkout.session.completed' && obj.payment_status === 'paid') {
        await applyEntitlement(env, obj.metadata || {}, 'paid', { sessionId: obj.id, subscriptionId: typeof obj.subscription === 'string' ? obj.subscription : undefined, customerId: typeof obj.customer === 'string' ? obj.customer : undefined });
      } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
        await applyEntitlement(env, obj.metadata || {}, event.type.endsWith('deleted') ? 'cancelled' : obj.status, { subscriptionId: obj.id, customerId: typeof obj.customer === 'string' ? obj.customer : undefined, periodEnd: typeof obj.current_period_end === 'number' ? obj.current_period_end : undefined });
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

    if (path === 'stripe/create-checkout-session' && req.method === 'POST') {
      if (!env.STRIPE_SECRET_KEY) return json({ error: 'Stripe is not configured' }, 503);
      if (!origin) return json({ error: 'APP_ORIGIN is not configured' }, 503);
      const body = await readJson(req);
      const productId = typeof body.productId === 'string' ? body.productId : '';
      const product = PRICE_CATALOGUE[productId];
      if (!product) return json({ error: 'Unknown productId' }, 400);
      const itemId = typeof body.itemId === 'string' ? body.itemId.slice(0, 200) : '';
      const priceOverride = env[`STRIPE_PRICE_${productId.toUpperCase()}`];
      const params: Record<string,string|number|undefined> = {
        mode: product.mode, customer_email: user.email, client_reference_id: user.id,
        'metadata[userId]': user.id, 'metadata[productId]': productId, 'metadata[type]': product.type, 'metadata[itemId]': itemId,
        success_url: `${origin}/?stripe_success=true&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?stripe_cancelled=true`,
        'line_items[0][quantity]': 1,
      };
      if (product.mode === 'subscription') { params['subscription_data[metadata][userId]'] = user.id; params['subscription_data[metadata][productId]'] = productId; params['subscription_data[metadata][type]'] = product.type; params['subscription_data[metadata][itemId]'] = itemId; }
      if (priceOverride) params['line_items[0][price]'] = priceOverride;
      else {
        params['line_items[0][price_data][currency]'] = 'eur';
        params['line_items[0][price_data][unit_amount]'] = product.amountCents;
        params['line_items[0][price_data][tax_behavior]'] = 'inclusive'; // advertised price includes VAT
        params['line_items[0][price_data][product_data][name]'] = product.name;
        params['line_items[0][price_data][product_data][description]'] = 'Crafted TradeNet';
        params['line_items[0][price_data][product_data][tax_code]'] = 'txcd_10000000'; // General electronically supplied services — required by Stripe Managed Payments
        if (product.mode === 'subscription') params['line_items[0][price_data][recurring][interval]'] = 'month';
      }
      const session = await stripeApi(env, 'checkout/sessions', params);
      return json({ sessionId: session.id, url: session.url });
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
