// Pure helpers for the Cloudflare Pages Functions API (unit-tested).
export interface CatalogueProduct { name: string; amountCents: number; mode: 'payment'|'subscription'; type: 'boost'|'subscription'|'job'|'stolen'; premiumTier?: string; businessTier?: string; providerPlan?: string; boostTier?: string; boostDays?: number; }
// Server-side price catalogue: client sends only productId.
export const PRICE_CATALOGUE: Record<string, CatalogueProduct> = {
  // Display-only free plan: shown in plans/admin, never sent to checkout.
  homeowner_free: { name: 'Homeowner Free', amountCents: 0, mode: 'subscription', type: 'subscription' },
  stolen_tier_1: { name: 'Stolen Gear — Local Radar (50km) — Free', amountCents: 0, mode: 'payment', type: 'stolen' },
  stolen_tier_2: { name: 'Stolen Gear — Regional Alert (150km)', amountCents: 499, mode: 'payment', type: 'stolen' },
  stolen_tier_3: { name: 'Stolen Gear — National Red Alert', amountCents: 999, mode: 'payment', type: 'stolen' },
  job_tier_1: { name: 'Job Listing — Basic Site Listing', amountCents: 499, mode: 'payment', type: 'job' },
  job_tier_2: { name: 'Job Listing — Priority Trade Hiring', amountCents: 999, mode: 'payment', type: 'job' },
  job_tier_3: { name: 'Job Listing — Contractor Pro Blast', amountCents: 1999, mode: 'payment', type: 'job' },
  class_tier_1: { name: 'Classified — Standard', amountCents: 99, mode: 'payment', type: 'boost', boostTier: 'boosted', boostDays: 30 },
  class_tier_2: { name: 'Classified — Boosted Listing', amountCents: 299, mode: 'payment', type: 'boost', boostTier: 'boosted', boostDays: 7 },
  class_tier_3: { name: 'Classified — Premium Showcase', amountCents: 499, mode: 'payment', type: 'boost', boostTier: 'premium', boostDays: 14 },
  ad_tier_1: { name: 'Single Feed Ad Campaign', amountCents: 1999, mode: 'payment', type: 'job' },
  ad_tier_2: { name: 'National Contractor / Tool Blast', amountCents: 4999, mode: 'payment', type: 'job' },
  bus_tier_2: { name: 'Employer Pro Subscription', amountCents: 2999, mode: 'subscription', type: 'subscription', premiumTier: 'none', businessTier: 'employer_pro' },
  bus_tier_3: { name: 'Manufacturer Showcase', amountCents: 4999, mode: 'subscription', type: 'subscription', premiumTier: 'none', businessTier: 'manufacturer_showcase' },
  apprentice_sponsor: { name: 'Supporter Subscription', amountCents: 999, mode: 'subscription', type: 'subscription', premiumTier: 'apprentice_sponsor' },
  provider_public: { name: 'Training Provider — Public / Reduced Rate Subscription', amountCents: 1999, mode: 'subscription', type: 'subscription', providerPlan: 'provider_public', businessTier: 'provider_public' },
  provider_private: { name: 'Training Provider — Private Subscription', amountCents: 4999, mode: 'subscription', type: 'subscription', providerPlan: 'provider_private', businessTier: 'provider_private' },
  master_contractor: { name: 'Master Contractor Subscription', amountCents: 1999, mode: 'subscription', type: 'subscription', premiumTier: 'master_contractor', businessTier: 'employer_pro' },
};
// Row shape of public.pricing (admin-editable prices). The catalogue above is
// the fallback seed when the pricing table is missing/empty.
export interface PricingRow { product_id: string; label: string; amount_cents: number; currency: string; interval: string | null; active: boolean; vat_inclusive: boolean; updated_at: string | null; tagline?: string; description?: string; duration_text?: string; benefits?: string[]; annual_months_free?: number; annual_enabled?: boolean; sort_order?: number; }
/** Annual price = monthly x (12 - months free). Default 2 months free = 10x. */
export function annualAmountCents(monthlyCents: number, monthsFree = 2): number { const free = Math.min(11, Math.max(0, Math.trunc(monthsFree) || 0)); return Math.round(monthlyCents) * (12 - free); }
/** Canonical offering copy — the single source users see. Mirrors the
 *  pricing-table seed in supabase/plan-copy-single-source.sql exactly;
 *  admin edits in Prices & offerings override it live. Benefit lines are
 *  the tracked benefit-package descriptions, verbatim. */
export const OFFERING_DEFAULTS: Record<string, { label: string; tagline: string; description: string; duration_text: string; benefits: string[] }> = {
 "homeowner_free": {"label": "Homeowner Free", "tagline": "Everything a homeowner needs — free, no upgrade required.", "description": "For homeowners and customers. Find tradespeople, message them, send job enquiries, receive quotes and invoices, and leave reviews — all free, with no subscription required.", "duration_text": "Free", "benefits": ["Find tradespeople by trade, town, distance and rating.", "Message tradespeople directly in the app.", "Send job enquiries for work you need done.", "Receive and view quotes and invoices sent to you.", "Leave reviews for tradespeople you have hired.", "Save tradespeople you want to come back to."]},
 "apprentice_sponsor": {"label": "Supporter", "tagline": "Boosts, search priority and profile views.", "description": "For tradespeople and supporters who want their profile to be seen, with a monthly classified boost, featured placement in people search and a profile view count — all tracked automatically.", "duration_text": "Per month", "benefits": ["One free classified boost is included every month.", "Your profile is featured with a badge and top placement in people search for 30 days.", "See how many times your profile has been viewed."]},
 "master_contractor": {"label": "Master Contractor", "tagline": "For established contractors who want to stand out.", "description": "For established contractors who want to stand out in people search and Classifieds, with monthly boosts and credits granted automatically.", "duration_text": "Per month", "benefits": ["Two free classified boosts are included every month.", "Your profile is featured with a badge and top placement in people search for 30 days.", "Add up to 10 photos to each classified listing (free accounts can add 3).", "See how many times your profile has been viewed.", "One free regional (150km) stolen-gear alert is included every month."]},
 "bus_tier_2": {"label": "Employer Pro", "tagline": "For employers hiring tradespeople and apprentices.", "description": "For employers hiring tradespeople and apprentices, with monthly job-listing credits, featured placement in people search and a profile view count.", "duration_text": "Per month", "benefits": ["Four free Basic job postings are included every month.", "One free Priority job listing is included every month.", "Your profile is featured with a badge and top placement in people search for 30 days.", "Add up to 10 photos to each classified listing (free accounts can add 3).", "See how many times your profile has been viewed.", "One free regional (150km) stolen-gear alert is included every month."]},
 "bus_tier_3": {"label": "Manufacturer Showcase", "tagline": "For tool and material brands reaching site crews.", "description": "For tool and material brands reaching site crews, with monthly feed-ad credits, featured placement in people search and a profile view count.", "duration_text": "Per month", "benefits": ["One free Standard feed ad is included every month.", "One free Featured feed ad is included every month.", "Your profile is featured with a badge and top placement in people search for 30 days.", "Add up to 10 photos to each classified listing (free accounts can add 3).", "See how many times your profile has been viewed."]},
 "provider_public": {"label": "Training Provider — Public / Reduced Rate", "tagline": "Reduced rate for SOLAS/state agencies, ETBs and technological universities/colleges.", "description": "Reduced rate for verified state agencies, ETBs and technological universities/colleges. List and edit courses on the Courses Hub; enrolment and course fees are handled by you.", "duration_text": "Per month", "benefits": ["List unlimited courses while your subscription is active.", "Show a verified badge on your profile after admin verification.", "See how many times your profile has been viewed."]},
 "provider_private": {"label": "Training Provider — Private", "tagline": "For private training providers listing courses.", "description": "For private training providers. List and edit courses on the Courses Hub; enrolment and course fees are handled by you.", "duration_text": "Per month", "benefits": ["List unlimited courses while your subscription is active.", "Show a verified badge on your profile after admin verification.", "See how many times your profile has been viewed."]},
 "ad_tier_1": {"label": "Standard Feed Ad", "tagline": "A sponsored ad in the trade feed.", "description": "A sponsored ad shown in the trade feed, with headline, text, image and link.", "duration_text": "7 days", "benefits": ["Your sponsored ad is shown in the trade feed.", "Includes a headline, text, image and link.", "Clearly labelled as sponsored."]},
 "ad_tier_2": {"label": "Featured Feed Ad", "tagline": "Longer-running sponsored ad with priority placement.", "description": "A longer-running sponsored ad in the trade feed, with priority placement over standard ads.", "duration_text": "30 days", "benefits": ["Your sponsored ad is shown in the trade feed.", "Priority placement above standard ads.", "Includes a headline, text, image and link.", "Clearly labelled as sponsored."]},
 "job_tier_1": {"label": "Basic Job Listing", "tagline": "Standard listing on the jobs board.", "description": "A standard listing on the jobs board. Candidates message you in the app.", "duration_text": "14 days", "benefits": ["Your job is listed on the jobs board.", "Candidates can message you in the app."]},
 "job_tier_2": {"label": "Priority Trade Hiring", "tagline": "Featured job listing that stands out.", "description": "A featured job listing, listed ahead of basic jobs. Candidates message you in the app.", "duration_text": "30 days", "benefits": ["A featured badge is shown on your job listing.", "Listed ahead of basic job listings.", "Candidates can message you in the app."]},
 "job_tier_3": {"label": "Contractor Pro Blast", "tagline": "Top placement for hard-to-fill roles.", "description": "Top placement on the jobs board for hard-to-fill roles. Candidates message you in the app.", "duration_text": "60 days", "benefits": ["Top placement on the jobs board.", "A featured badge is shown on your job listing.", "Candidates can message you in the app."]},
 "class_tier_1": {"label": "Standard Classified", "tagline": "Sell tools and gear to local tradespeople.", "description": "Sell tools and gear to local tradespeople. Buyers message you in the app.", "duration_text": "30 days", "benefits": ["Your listing appears in Classifieds.", "Buyers can message you in the app.", "Includes a photo gallery."]},
 "class_tier_2": {"label": "Boosted Classified", "tagline": "Pin your listing above standard classifieds.", "description": "Pin your listing above standard classifieds, with a featured badge. Buyers message you in the app.", "duration_text": "7 days pinned", "benefits": ["Pinned above standard listings.", "A featured badge is shown on your listing.", "Buyers can message you in the app."]},
 "class_tier_3": {"label": "Premium Showcase Classified", "tagline": "Top-of-category placement for bigger items.", "description": "Top-of-category placement for bigger items, with a featured badge. Buyers message you in the app.", "duration_text": "14 days pinned", "benefits": ["Top-of-category placement for bigger items.", "A featured badge is shown on your listing.", "Buyers can message you in the app."]},
 "stolen_tier_1": {"label": "Stolen Gear — Local Alert", "tagline": "Free alert to tradespeople near you.", "description": "A free alert shown to tradespeople within 50km — safety first.", "duration_text": "Local (50km)", "benefits": ["Your alert is shown to users within 50km.", "Free — safety first."]},
 "stolen_tier_2": {"label": "Stolen Gear — Regional Alert", "tagline": "Wider alert across your region.", "description": "A wider red alert shown to users within 150km.", "duration_text": "Regional (150km)", "benefits": ["Your alert is shown to users within 150km.", "Shown with a red alert banner in the app."]},
 "stolen_tier_3": {"label": "Stolen Gear — National Alert", "tagline": "Alert across Ireland.", "description": "A national red alert shown to users across Ireland.", "duration_text": "National", "benefits": ["Your alert is shown to users nationwide.", "Shown with a red alert banner in the app."]},
};
// Default display order within each plan type group (price-ascending seed);
// admin sort_order only breaks ties between equal-priced plans.
export const PLAN_SORT_ORDER_DEFAULTS: Record<string, number> = {
  homeowner_free: 10, apprentice_sponsor: 20, master_contractor: 30,
  bus_tier_2: 40, bus_tier_3: 50, provider_public: 60, provider_private: 70,
};
export function cataloguePricingRows(): PricingRow[] {
  return Object.entries(PRICE_CATALOGUE).map(([product_id, p]) => ({
    product_id, label: OFFERING_DEFAULTS[product_id]?.label || p.name, amount_cents: p.amountCents, currency: 'eur',
    interval: p.mode === 'subscription' ? 'month' : 'one_time',
    active: true, vat_inclusive: true, updated_at: null,
    tagline: OFFERING_DEFAULTS[product_id]?.tagline || '', description: OFFERING_DEFAULTS[product_id]?.description || '', duration_text: OFFERING_DEFAULTS[product_id]?.duration_text || '',
    benefits: OFFERING_DEFAULTS[product_id]?.benefits || [], annual_months_free: product_id === 'homeowner_free' ? 0 : 2, annual_enabled: p.mode === 'subscription' && product_id !== 'homeowner_free', sort_order: PLAN_SORT_ORDER_DEFAULTS[product_id] ?? 0,
  }));
}
export function validatePricingInput(body: any): { ok: true; product_id: string; label: string; amount_cents: number; active: boolean; tagline: string; description: string; duration_text: string; benefits: string[]; annual_months_free: number; annual_enabled: boolean; sort_order: number } | { ok: false; error: string } {
  const product_id = typeof body?.product_id === 'string' ? body.product_id : '';
  if (!PRICE_CATALOGUE[product_id]) return { ok: false, error: 'Unknown product_id' };
  const label = typeof body?.label === 'string' ? body.label.trim() : '';
  if (label.length < 1 || label.length > 120) return { ok: false, error: 'label must be 1-120 characters' };
  const amount_cents = body?.amount_cents;
  const minCents = product_id === 'homeowner_free' ? 0 : 50;
  if (!Number.isInteger(amount_cents) || amount_cents < minCents || amount_cents > 1_000_000) return { ok: false, error: `amount_cents must be an integer between ${minCents} and 1000000` };
  const active = body?.active === undefined ? true : body.active;
  if (typeof active !== 'boolean') return { ok: false, error: 'active must be a boolean' };
  const tagline = typeof body?.tagline === 'string' ? body.tagline.trim().slice(0, 200) : '';
  const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 600) : '';
  const duration_text = typeof body?.duration_text === 'string' ? body.duration_text.trim().slice(0, 60) : '';
  const benefits = Array.isArray(body?.benefits)
    ? body.benefits.filter((b: any) => typeof b === 'string' && b.trim()).map((b: string) => b.trim().slice(0, 160)).slice(0, 12) : [];
  const annual_months_free = body?.annual_months_free === undefined ? 2 : Math.trunc(Number(body.annual_months_free));
  if (!Number.isFinite(annual_months_free) || annual_months_free < 0 || annual_months_free > 11) return { ok: false, error: 'annual_months_free must be 0-11' };
  const annual_enabled = body?.annual_enabled === undefined ? true : body.annual_enabled;
  if (typeof annual_enabled !== 'boolean') return { ok: false, error: 'annual_enabled must be a boolean' };
  const sort_order = body?.sort_order === undefined ? (PLAN_SORT_ORDER_DEFAULTS[product_id] ?? 0) : Math.trunc(Number(body.sort_order));
  if (!Number.isFinite(sort_order) || sort_order < 0 || sort_order > 10000) return { ok: false, error: 'sort_order must be 0-10000' };
  return { ok: true, product_id, label, amount_cents, active, tagline, description, duration_text, benefits, annual_months_free, annual_enabled, sort_order };
}
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES: Record<string,string> = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' };
const VIDEO_TYPES: Record<string,string> = { 'video/mp4':'mp4', 'video/webm':'webm' };
export function validateUpload(contentType: string, size: number): { ok: true; ext: string; kind: 'image'|'video' } | { ok: false; error: string } {
  if (IMAGE_TYPES[contentType]) {
    if (size > MAX_IMAGE_BYTES) return { ok: false, error: 'Image exceeds 2MB after compression. Please choose a smaller photo.' };
    return { ok: true, ext: IMAGE_TYPES[contentType], kind: 'image' };
  }
  if (VIDEO_TYPES[contentType]) {
    if (size > MAX_VIDEO_BYTES) return { ok: false, error: 'Video exceeds 15MB. Please choose a shorter or compressed clip.' };
    return { ok: true, ext: VIDEO_TYPES[contentType], kind: 'video' };
  }
  return { ok: false, error: 'Unsupported file type. Use JPEG/PNG/WebP images or MP4/WebM video.' };
}
export function isDataUrl(v: unknown): boolean { return typeof v === 'string' && v.startsWith('data:'); }
// Best-effort in-memory rate limiter (per isolate). Cloudflare WAF rules can
// enforce globally; this caps abuse/cost from a single client meanwhile.
export function rateLimit(map: Map<string,{count:number;reset:number}>, key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const rec = map.get(key);
  if (!rec || now > rec.reset) { map.set(key, { count: 1, reset: now + windowMs }); return true; }
  rec.count++;
  return rec.count <= limit;
}
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export async function verifyStripeSignature(payload: string, header: string, secret: string, toleranceSec = 300, nowSec = Math.floor(Date.now()/1000)): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map(p => { const i = p.indexOf('='); return [p.slice(0,i), p.slice(i+1)]; }));
  const t = Number(parts.t); const v1 = parts.v1;
  if (!t || !v1 || Math.abs(nowSec - t) > toleranceSec) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2,'0')).join('');
  return timingSafeEqual(hex, v1);
}
export function formEncode(obj: Record<string, string|number|undefined>): string {
  const p = new URLSearchParams();
  for (const [k,v] of Object.entries(obj)) if (v !== undefined) p.set(k, String(v));
  return p.toString();
}
