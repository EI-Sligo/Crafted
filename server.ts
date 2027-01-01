import 'dotenv/config';
import express from 'express';
import Stripe from 'stripe';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE = path.join(__dirname, 'server_data.json');
const IS_PROD = process.env.NODE_ENV === 'production';

// Fixed origin for Stripe redirects. Never trust the request Origin/Referer:
// an attacker-controlled success_url is an open-redirect / phishing vector.
const APP_ORIGIN = (process.env.APP_ORIGIN || (IS_PROD ? '' : 'http://localhost:3000')).replace(/\/$/, '');

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const supabaseAuth: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_ANON_KEY ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
// Service-role client: server-only, bypasses RLS. Used by the Stripe webhook
// and billing-portal lookup. Never expose this key to the client.
const supabaseAdmin: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) : null;

const initialServerData = {
  posts: [] as any[],
  jobs: [] as any[],
  marketplace: [] as any[],
  users: [] as any[],
  stolenAlerts: [] as any[],
  conversations: [] as any[],
  messages: [] as any[],
  comments: {} as Record<string, any[]>,
  pushTokens: [] as any[],
};

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return { ...initialServerData, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8')) };
    }
  } catch (e) {
    console.error('Error loading server data:', e);
  }
  return initialServerData;
}

function saveData(data: any) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.error('Error saving server data:', e);
  }
}

let db = loadData();

// ---------------------------------------------------------------------------
// Server-side price catalogue. The client sends only a productId; amounts,
// titles and billing mode are decided here, never from the request body.
// A pre-created Stripe Price can be substituted per product via
// STRIPE_PRICE_<PRODUCT_ID_UPPERCASE> (e.g. STRIPE_PRICE_MASTER_CONTRACTOR).
// ---------------------------------------------------------------------------
interface CatalogueProduct {
  name: string;
  amountCents: number;
  mode: 'payment' | 'subscription';
  type: 'boost' | 'subscription' | 'job' | 'stolen';
  premiumTier?: 'apprentice_sponsor' | 'master_contractor';
  businessTier?: 'employer_pro' | 'manufacturer_showcase';
  boostTier?: 'boosted' | 'premium';
  boostDays?: number;
}

const PRICE_CATALOGUE: Record<string, CatalogueProduct> = {
  stolen_tier_1: { name: 'Stolen Gear — Local Radar (50km)', amountCents: 199, mode: 'payment', type: 'stolen' },
  stolen_tier_2: { name: 'Stolen Gear — Regional Alert (150km)', amountCents: 499, mode: 'payment', type: 'stolen' },
  stolen_tier_3: { name: 'Stolen Gear — National Red Alert', amountCents: 999, mode: 'payment', type: 'stolen' },
  job_tier_1: { name: 'Job Listing — Basic Site Listing', amountCents: 99, mode: 'payment', type: 'job' },
  job_tier_2: { name: 'Job Listing — Priority Trade Hiring', amountCents: 299, mode: 'payment', type: 'job' },
  job_tier_3: { name: 'Job Listing — Contractor Pro Blast', amountCents: 599, mode: 'payment', type: 'job' },
  class_tier_1: { name: 'Classified — Standard', amountCents: 99, mode: 'payment', type: 'boost', boostTier: 'boosted', boostDays: 30 },
  class_tier_2: { name: 'Classified — Boosted Listing', amountCents: 299, mode: 'payment', type: 'boost', boostTier: 'boosted', boostDays: 7 },
  class_tier_3: { name: 'Classified — Premium Showcase', amountCents: 499, mode: 'payment', type: 'boost', boostTier: 'premium', boostDays: 14 },
  ad_tier_1: { name: 'Single Feed Ad Campaign', amountCents: 2999, mode: 'payment', type: 'job' },
  ad_tier_2: { name: 'National Contractor / Tool Blast', amountCents: 7999, mode: 'payment', type: 'job' },
  bus_tier_2: {
    name: 'Employer Pro Subscription',
    amountCents: 1999,
    mode: 'subscription',
    type: 'subscription',
    premiumTier: 'master_contractor',
    businessTier: 'employer_pro',
  },
  bus_tier_3: {
    name: 'Tool & Material Manufacturer Showcase',
    amountCents: 4999,
    mode: 'subscription',
    type: 'subscription',
    premiumTier: 'master_contractor',
    businessTier: 'manufacturer_showcase',
  },
  apprentice_sponsor: {
    name: 'Apprentice Sponsor Tier Subscription',
    amountCents: 2900,
    mode: 'subscription',
    type: 'subscription',
    premiumTier: 'apprentice_sponsor',
  },
  master_contractor: {
    name: 'Master Contractor Tier Subscription',
    amountCents: 7900,
    mode: 'subscription',
    type: 'subscription',
    premiumTier: 'master_contractor',
    businessTier: 'employer_pro',
  },
};

interface AuthedRequest extends express.Request {
  user?: { id: string; email?: string };
}

// Verify the Supabase JWT on every mutating / Stripe route. The userId used
// anywhere server-side comes from the token, never from the request body.
async function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  if (!supabaseAuth) {
    return res.status(503).json({ error: 'Authentication is not configured on the server' });
  }
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization: Bearer <supabase access token>' });
  }
  const { data, error } = await supabaseAuth.auth.getUser(token);
  if (error || !data.user) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
  req.user = { id: data.user.id, email: data.user.email || undefined };
  next();
}

// Allow-list client fields instead of spreading req.body over server defaults
// (which let callers override id / likesCount / createdAt / owner ids).
function pickFields(body: any, allowed: string[]): Record<string, any> {
  const out: Record<string, any> = {};
  if (!body || typeof body !== 'object') return out;
  for (const key of allowed) {
    const value = body[key];
    if (value === undefined) continue;
    if (typeof value === 'string') out[key] = value.slice(0, 5000);
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.slice(0, 20).map((v) => (typeof v === 'string' ? v.slice(0, 2000) : v));
    else if (value && typeof value === 'object') out[key] = value;
  }
  return out;
}

const POST_FIELDS = ['content', 'tradeTag', 'mediaType', 'mediaUrls', 'videoDurationSeconds', 'location', 'userLevel'];
const COMMENT_FIELDS = ['content', 'userName', 'userAvatar'];
const JOB_FIELDS = [
  'employerName', 'employerAvatar', 'employerCompany', 'hasSafePassRequired', 'title', 'jobType',
  'trade', 'targetApprenticePhase', 'description', 'location', 'rateText', 'rateType', 'rateAmount', 'duration',
];
const MARKETPLACE_FIELDS = [
  'sellerName', 'sellerAvatar', 'sellerTrade', 'title', 'description', 'price', 'category',
  'condition', 'location', 'images', 'isSold',
];
const STOLEN_FIELDS = [
  'reporterName', 'itemTitle', 'category', 'serialNumbers', 'distinguishingMarks',
  'theftLocation', 'stolenDate', 'stolenTime', 'rewardOffered', 'images', 'urgency',
];

function ownerIdOf(record: any): string | undefined {
  return record?.userId || record?.employerId || record?.sellerId || record?.reporterId || record?.authorId;
}

async function applyEntitlement(metadata: Record<string, string>, status: string, refs: { sessionId?: string; subscriptionId?: string; customerId?: string }) {
  const { userId, productId, itemId } = metadata;
  const product = PRICE_CATALOGUE[productId];
  if (!userId || !product) return;
  if (!supabaseAdmin) {
    // Throw so the webhook returns 500 and Stripe retries once configured.
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured; cannot apply entitlement');
  }

  const active = status === 'active' || status === 'paid' || status === 'trialing';

  // Record the entitlement (idempotent on checkout session / subscription id).
  const entitlementRow: Record<string, any> = {
    user_id: userId,
    product_id: productId,
    item_id: itemId || null,
    status: active ? 'active' : status,
    stripe_customer_id: refs.customerId || null,
    stripe_subscription_id: refs.subscriptionId || null,
    stripe_checkout_session_id: refs.sessionId || null,
    updated_at: new Date().toISOString(),
  };
  const conflictTarget = refs.subscriptionId ? 'stripe_subscription_id' : 'stripe_checkout_session_id';
  const { error: entError } = await supabaseAdmin
    .from('stripe_entitlements')
    .upsert(entitlementRow, { onConflict: conflictTarget });
  if (entError) throw new Error(`Entitlement upsert failed: ${entError.message}`);

  if (refs.customerId) {
    await supabaseAdmin.from('profiles').update({ stripe_customer_id: refs.customerId }).eq('id', userId);
  }

  if (product.type === 'subscription') {
    const update: Record<string, any> = active
      ? { premium_tier: product.premiumTier || 'none', ...(product.businessTier ? { business_tier: product.businessTier } : {}) }
      : { premium_tier: 'none', business_tier: 'standard' };
    const { error } = await supabaseAdmin.from('profiles').update(update).eq('id', userId);
    if (error) throw new Error(`Profile entitlement update failed: ${error.message}`);
  }

  if (active && product.type === 'boost' && itemId) {
    const expires = new Date(Date.now() + (product.boostDays || 7) * 86400000).toISOString();
    await supabaseAdmin
      .from('marketplace_items')
      .update({ is_boosted: true, tier: product.boostTier || 'boosted', boost_expires_at: expires })
      .eq('id', itemId)
      .eq('seller_id', userId);
  }

  if (active && product.type === 'job' && itemId && productId.startsWith('job_')) {
    await supabaseAdmin
      .from('jobs')
      .update({ is_featured: productId !== 'job_tier_1' })
      .eq('id', itemId)
      .eq('employer_id', userId);
  }
}

async function startServer() {
  const app = express();

  const stripeSecretKey = process.env.STRIPE_SECRET_KEY || '';
  const stripe = stripeSecretKey ? new Stripe(stripeSecretKey) : null;

  // Stripe webhook MUST see the raw body for signature verification, so it is
  // registered before express.json(). Entitlements are granted/revoked here
  // only — never from the ?stripe_success=true return URL.
  app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured' });
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
    if (!webhookSecret) return res.status(503).json({ error: 'STRIPE_WEBHOOK_SECRET is not configured' });

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'] as string, webhookSecret);
    } catch (err: any) {
      console.error('[Stripe Webhook] Signature verification failed:', err.message);
      return res.status(400).json({ error: 'Invalid webhook signature' });
    }

    try {
      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          if (session.payment_status === 'paid') {
            await applyEntitlement((session.metadata || {}) as Record<string, string>, 'paid', {
              sessionId: session.id,
              subscriptionId: typeof session.subscription === 'string' ? session.subscription : undefined,
              customerId: typeof session.customer === 'string' ? session.customer : undefined,
            });
          }
          break;
        }
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
          const sub = event.data.object as Stripe.Subscription;
          const status = event.type === 'customer.subscription.deleted' ? 'cancelled' : sub.status;
          await applyEntitlement((sub.metadata || {}) as Record<string, string>, status, {
            subscriptionId: sub.id,
            customerId: typeof sub.customer === 'string' ? sub.customer : undefined,
          });
          break;
        }
        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;
          const subId = typeof (invoice as any).subscription === 'string' ? (invoice as any).subscription : undefined;
          if (subId && stripe) {
            const sub = await stripe.subscriptions.retrieve(subId);
            await applyEntitlement((sub.metadata || {}) as Record<string, string>, 'past_due', {
              subscriptionId: sub.id,
              customerId: typeof sub.customer === 'string' ? sub.customer : undefined,
            });
          }
          break;
        }
        default:
          break;
      }
      res.json({ received: true });
    } catch (err: any) {
      console.error('[Stripe Webhook] Handler error:', err);
      // 500 => Stripe retries delivery.
      res.status(500).json({ error: 'Webhook handler failed' });
    }
  });

  app.use(express.json({ limit: '1mb' }));

  const rateLimitMap = new Map<string, { count: number; resetTime: number }>();
  const apiRateLimiter = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let record = rateLimitMap.get(ip);
    if (!record || now > record.resetTime) {
      record = { count: 1, resetTime: now + 60 * 1000 };
      rateLimitMap.set(ip, record);
      return next();
    }
    record.count++;
    if (record.count > 120) {
      return res.status(429).json({ error: 'Rate limit exceeded. Too many requests, please try again in a minute.' });
    }
    next();
  };
  app.use('/api/', apiRateLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // --- JSON-file content API (legacy/demo data layer) -----------------------
  // Reads stay public (same as the public Supabase tables); every mutation
  // requires a verified Supabase session and ownership is enforced.
  app.get('/api/posts', (_req, res) => res.json(db.posts || []));

  app.post('/api/posts', requireAuth, (req: AuthedRequest, res) => {
    const newPost = {
      ...pickFields(req.body, POST_FIELDS),
      id: 'post_' + Date.now() + Math.random().toString(36).substr(2, 5),
      userId: req.user!.id,
      createdAt: 'Just now',
      likesCount: 0,
      likedBy: [] as string[],
      viewsCount: 1,
    };
    db.posts = [newPost, ...(db.posts || [])];
    saveData(db);
    res.json(newPost);
  });

  app.delete('/api/posts/:id', requireAuth, (req: AuthedRequest, res) => {
    const post = (db.posts || []).find((p: any) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (ownerIdOf(post) !== req.user!.id) return res.status(403).json({ error: 'You can only delete your own posts' });
    db.posts = db.posts.filter((p: any) => p.id !== req.params.id);
    saveData(db);
    res.json({ success: true });
  });

  app.post('/api/posts/:id/like', requireAuth, (req: AuthedRequest, res) => {
    const post = (db.posts || []).find((p: any) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    post.likedBy = Array.isArray(post.likedBy) ? post.likedBy : [];
    const idx = post.likedBy.indexOf(req.user!.id);
    if (idx >= 0) post.likedBy.splice(idx, 1);
    else post.likedBy.push(req.user!.id);
    post.likesCount = post.likedBy.length;
    saveData(db);
    res.json(post);
  });

  app.get('/api/posts/:id/comments', (req, res) => res.json(db.comments?.[req.params.id] || []));

  app.post('/api/posts/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const comment = {
      ...pickFields(req.body, COMMENT_FIELDS),
      id: 'comm_' + Date.now(),
      postId: req.params.id,
      userId: req.user!.id,
      createdAt: 'Just now',
    };
    if (!db.comments) db.comments = {};
    if (!db.comments[req.params.id]) db.comments[req.params.id] = [];
    db.comments[req.params.id].push(comment);
    saveData(db);
    res.json(comment);
  });

  app.get('/api/jobs', (_req, res) => res.json(db.jobs || []));

  app.post('/api/jobs', requireAuth, (req: AuthedRequest, res) => {
    const newJob = {
      ...pickFields(req.body, JOB_FIELDS),
      id: 'job_' + Date.now(),
      employerId: req.user!.id,
      tier: 'basic',
      isFeatured: false,
      createdAt: 'Just now',
      applicationsCount: 0,
    };
    db.jobs = [newJob, ...(db.jobs || [])];
    saveData(db);
    res.json(newJob);
  });

  app.delete('/api/jobs/:id', requireAuth, (req: AuthedRequest, res) => {
    const job = (db.jobs || []).find((j: any) => j.id === req.params.id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (ownerIdOf(job) !== req.user!.id) return res.status(403).json({ error: 'You can only delete your own jobs' });
    db.jobs = db.jobs.filter((j: any) => j.id !== req.params.id);
    saveData(db);
    res.json({ success: true });
  });

  app.get('/api/marketplace', (_req, res) => res.json(db.marketplace || []));

  app.post('/api/marketplace', requireAuth, (req: AuthedRequest, res) => {
    const newItem = {
      ...pickFields(req.body, MARKETPLACE_FIELDS),
      id: 'item_' + Date.now(),
      sellerId: req.user!.id,
      tier: 'standard',
      isBoosted: false,
      createdAt: 'Just now',
    };
    db.marketplace = [newItem, ...(db.marketplace || [])];
    saveData(db);
    res.json(newItem);
  });

  app.get('/api/stolen-alerts', (_req, res) => res.json(db.stolenAlerts || []));

  app.post('/api/stolen-alerts', requireAuth, (req: AuthedRequest, res) => {
    const alert = {
      ...pickFields(req.body, STOLEN_FIELDS),
      id: 'alert_' + Date.now(),
      reporterId: req.user!.id,
      createdAt: 'Just now',
    };
    db.stolenAlerts = [alert, ...(db.stolenAlerts || [])];
    saveData(db);
    res.json(alert);
  });


  // --- Push notification device tokens --------------------------------------
  // The native app registers its APNs/FCM token here after login. Sending
  // (FCM/APNs) is a separate step once Firebase/APNs credentials exist;
  // tokens are stored per-user so stolen-gear/message alerts can target
  // nearby users. Tokens are never returned to other clients.
  app.post('/api/push/register', requireAuth, (req: AuthedRequest, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.slice(0, 512) : '';
    const platform = ['ios', 'android', 'web'].includes(req.body?.platform) ? req.body.platform : 'web';
    if (!token) return res.status(400).json({ error: 'token is required' });
    db.pushTokens = (db.pushTokens || []).filter((t: any) => t.token !== token);
    db.pushTokens.push({ token, platform, userId: req.user!.id, updatedAt: new Date().toISOString() });
    saveData(db);
    res.json({ success: true });
  });

  app.delete('/api/push/register', requireAuth, (req: AuthedRequest, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    db.pushTokens = (db.pushTokens || []).filter(
      (t: any) => !(t.token === token && t.userId === req.user!.id)
    );
    saveData(db);
    res.json({ success: true });
  });

  // --- Account deletion (App Store 5.1.1(v) / Google Play requirement) ------
  // Deletes the authenticated user's Supabase auth account; the schema's
  // ON DELETE CASCADE chain removes the profile and owned content (posts,
  // jobs, listings, messages, logbook, entitlements). Conversations use a
  // participant_ids array with no FK, so those are cleaned up explicitly,
  // as are JSON-layer records and push tokens. Stripe subscriptions are NOT
  // auto-cancelled here — the UI tells users to cancel first; cancelling
  // server-side can be added once the Stripe customer lookup is wired.
  app.delete('/api/account', requireAuth, async (req: AuthedRequest, res) => {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Account deletion is not configured on the server' });
    }
    const userId = req.user!.id;
    try {
      await supabaseAdmin.from('conversations').delete().contains('participant_ids', [userId]);
      const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (error) throw error;
    } catch (err: any) {
      console.error('[Account] Deletion failed:', err);
      return res.status(500).json({ error: 'Account deletion failed. Please contact support.' });
    }
    // Best-effort cleanup of the legacy JSON data layer.
    db.posts = (db.posts || []).filter((r: any) => ownerIdOf(r) !== userId);
    db.jobs = (db.jobs || []).filter((r: any) => ownerIdOf(r) !== userId);
    db.marketplace = (db.marketplace || []).filter((r: any) => ownerIdOf(r) !== userId);
    db.stolenAlerts = (db.stolenAlerts || []).filter((r: any) => ownerIdOf(r) !== userId);
    db.pushTokens = (db.pushTokens || []).filter((t: any) => t.userId !== userId);
    saveData(db);
    res.json({ success: true });
  });

  // --- Stripe ---------------------------------------------------------------
  app.get('/api/stripe/config', (_req, res) => {
    res.json({
      configured: Boolean(stripe),
      publishableKey: process.env.VITE_STRIPE_PUBLISHABLE_KEY || '',
      currency: 'eur',
    });
  });

  app.post('/api/stripe/create-checkout-session', requireAuth, async (req: AuthedRequest, res) => {
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured with STRIPE_SECRET_KEY' });
    if (!APP_ORIGIN) return res.status(503).json({ error: 'APP_ORIGIN is not configured on the server' });

    const productId = typeof req.body?.productId === 'string' ? req.body.productId : '';
    const product = PRICE_CATALOGUE[productId];
    if (!product) return res.status(400).json({ error: 'Unknown productId' });
    const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId.slice(0, 200) : '';
    const userId = req.user!.id;
    const metadata = { userId, productId, type: product.type, itemId };

    try {
      const priceIdOverride = process.env[`STRIPE_PRICE_${productId.toUpperCase()}`];
      const session = await stripe.checkout.sessions.create({
        line_items: [
          priceIdOverride
            ? { price: priceIdOverride, quantity: 1 }
            : {
                price_data: {
                  currency: 'eur',
                  product_data: { name: product.name, description: 'Crafted TradeNet' },
                  unit_amount: product.amountCents,
                  ...(product.mode === 'subscription' ? { recurring: { interval: 'month' as const } } : {}),
                },
                quantity: 1,
              },
        ],
        mode: product.mode,
        customer_email: req.user!.email || undefined,
        client_reference_id: userId,
        metadata,
        ...(product.mode === 'subscription' ? { subscription_data: { metadata } } : {}),
        success_url: `${APP_ORIGIN}/?stripe_success=true&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${APP_ORIGIN}/?stripe_cancelled=true`,
      });
      res.json({ sessionId: session.id, url: session.url });
    } catch (err: any) {
      console.error('[Stripe] Error creating checkout session:', err);
      res.status(500).json({ error: 'Failed to create Stripe Checkout session' });
    }
  });

  // Billing portal: the Stripe customer is looked up from the authenticated
  // user's profile server-side. A client-supplied customerId is never trusted.
  app.post('/api/stripe/create-portal-session', requireAuth, async (req: AuthedRequest, res) => {
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured' });
    if (!APP_ORIGIN) return res.status(503).json({ error: 'APP_ORIGIN is not configured on the server' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'Billing portal is not configured on the server' });

    try {
      const { data: profile, error } = await supabaseAdmin
        .from('profiles')
        .select('stripe_customer_id')
        .eq('id', req.user!.id)
        .single();
      if (error || !profile?.stripe_customer_id) {
        return res.status(404).json({ error: 'No billing account found for your profile yet' });
      }
      const portalSession = await stripe.billingPortal.sessions.create({
        customer: profile.stripe_customer_id,
        return_url: APP_ORIGIN,
      });
      res.json({ url: portalSession.url });
    } catch (err: any) {
      console.error('[Stripe] Error creating billing portal session:', err);
      res.status(500).json({ error: 'Failed to create Customer Portal session' });
    }
  });

  // Verify a checkout session for display purposes only. Entitlements come
  // from the webhook; this endpoint never grants anything and only answers
  // the session's owner.
  app.get('/api/stripe/verify-session', requireAuth, async (req: AuthedRequest, res) => {
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured' });
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    if (!sessionId) return res.status(400).json({ error: 'sessionId parameter is required' });

    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.metadata?.userId !== req.user!.id) {
        return res.status(403).json({ error: 'This checkout session does not belong to you' });
      }
      res.json({
        paid: session.payment_status === 'paid',
        status: session.status,
        productId: session.metadata?.productId || null,
      });
    } catch (err: any) {
      console.error('[Stripe] Error verifying session:', err);
      res.status(500).json({ error: 'Failed to verify session' });
    }
  });

  if (!IS_PROD) {
    const vite = await createViteServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`[Backend Server] Running on http://0.0.0.0:${port}`);
  });
}

startServer();
