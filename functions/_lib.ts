// Pure helpers for the Cloudflare Pages Functions API (unit-tested).
export interface CatalogueProduct { name: string; amountCents: number; mode: 'payment'|'subscription'; type: 'boost'|'subscription'|'job'|'stolen'; premiumTier?: string; businessTier?: string; providerPlan?: string; boostTier?: string; boostDays?: number; }
// Server-side price catalogue: client sends only productId.
export const PRICE_CATALOGUE: Record<string, CatalogueProduct> = {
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
  bus_tier_3: { name: 'Tool & Material Manufacturer Showcase', amountCents: 4999, mode: 'subscription', type: 'subscription', premiumTier: 'none', businessTier: 'manufacturer_showcase' },
  apprentice_sponsor: { name: 'Apprentice Sponsor Tier Subscription', amountCents: 999, mode: 'subscription', type: 'subscription', premiumTier: 'apprentice_sponsor' },
  provider_public: { name: 'Training Provider — Public / Reduced Rate Subscription', amountCents: 1999, mode: 'subscription', type: 'subscription', providerPlan: 'provider_public', businessTier: 'provider_public' },
  provider_private: { name: 'Training Provider — Private Subscription', amountCents: 4999, mode: 'subscription', type: 'subscription', providerPlan: 'provider_private', businessTier: 'provider_private' },
  master_contractor: { name: 'Master Contractor Tier Subscription', amountCents: 1999, mode: 'subscription', type: 'subscription', premiumTier: 'master_contractor', businessTier: 'employer_pro' },
};
// Row shape of public.pricing (admin-editable prices). The catalogue above is
// the fallback seed when the pricing table is missing/empty.
export interface PricingRow { product_id: string; label: string; amount_cents: number; currency: string; interval: string | null; active: boolean; vat_inclusive: boolean; updated_at: string | null; tagline?: string; duration_text?: string; benefits?: string[]; }
/** Honest seeded offering copy (admin-editable in pricing table). */
export const OFFERING_DEFAULTS: Record<string, { label: string; tagline: string; duration_text: string; benefits: string[] }> = {
 "apprentice_sponsor": {
  "label": "Apprentice Sponsor",
  "tagline": "Back the next generation coming through the trade.",
  "duration_text": "Per month",
  "benefits": [
   "Sponsor badge on your profile",
   "Show support for apprentices starting out",
   "Cancel anytime"
  ]
 },
 "master_contractor": {
  "label": "Master Contractor",
  "tagline": "For established contractors who want to stand out.",
  "duration_text": "Per month",
  "benefits": [
   "Master Contractor badge on your profile",
   "2 free classified boosts included every month",
   "Cancel anytime"
  ]
 },
 "bus_tier_2": {
  "label": "Employer Pro",
  "tagline": "For employers hiring tradespeople and apprentices.",
  "duration_text": "Per month",
  "benefits": [
   "Employer Pro business status",
   "4 free Basic job postings included every month",
   "Then pay per job — credits tracked in admin",
   "Cancel anytime"
  ]
 },
 "bus_tier_3": {
  "label": "Manufacturer Showcase",
  "tagline": "For tool and material brands reaching site crews.",
  "duration_text": "Per month",
  "benefits": [
   "Manufacturer Showcase business status",
   "Business profile for your brand",
   "1 free Standard feed ad included every month",
   "Cancel anytime"
  ]
 },
 "provider_public": {
  "label": "Training Provider \u2014 Public / Reduced Rate",
  "tagline": "Reduced rate for SOLAS/state agencies, ETBs and technological universities/colleges.",
  "duration_text": "Per month",
  "benefits": [
   "Unlimited course listings while subscribed",
   "Verification required for the reduced rate",
   "Enrolment and course fees handled by you",
   "Cancel anytime"
  ]
 },
 "provider_private": {
  "label": "Training Provider \u2014 Private",
  "tagline": "For private training providers listing courses.",
  "duration_text": "Per month",
  "benefits": [
   "Unlimited course listings while subscribed",
   "Free, part-funded or paid courses",
   "Enrolment and course fees handled by you",
   "Cancel anytime"
  ]
 },
 "ad_tier_1": {
  "label": "Standard Feed Ad",
  "tagline": "A sponsored ad in the trade feed.",
  "duration_text": "7 days",
  "benefits": [
   "Sponsored ad shown in the trade feed",
   "Headline, text, image and link",
   "Clearly labelled as sponsored"
  ]
 },
 "ad_tier_2": {
  "label": "Featured Feed Ad",
  "tagline": "Longer-running sponsored ad with priority placement.",
  "duration_text": "30 days",
  "benefits": [
   "Sponsored ad shown in the trade feed",
   "Priority placement over standard ads",
   "Headline, text, image and link",
   "Clearly labelled as sponsored"
  ]
 },
 "job_tier_1": {
  "label": "Basic Job Listing",
  "tagline": "Standard listing on the jobs board.",
  "duration_text": "14 days",
  "benefits": [
   "Listed on the jobs board",
   "Candidates message you in the app"
  ]
 },
 "job_tier_2": {
  "label": "Priority Trade Hiring",
  "tagline": "Featured job listing that stands out.",
  "duration_text": "30 days",
  "benefits": [
   "Featured badge on your job listing",
   "Listed ahead of basic jobs",
   "Candidates message you in the app"
  ]
 },
 "job_tier_3": {
  "label": "Contractor Pro Blast",
  "tagline": "Top placement for hard-to-fill roles.",
  "duration_text": "60 days",
  "benefits": [
   "Top placement on the jobs board",
   "Featured badge on your job listing",
   "Candidates message you in the app"
  ]
 },
 "class_tier_1": {
  "label": "Standard Classified",
  "tagline": "Sell tools and gear to local tradespeople.",
  "duration_text": "30 days",
  "benefits": [
   "Listed in Classifieds",
   "Buyers message you in the app",
   "Photo gallery"
  ]
 },
 "class_tier_2": {
  "label": "Boosted Classified",
  "tagline": "Pin your listing above standard classifieds.",
  "duration_text": "7 days pinned",
  "benefits": [
   "Pinned above standard listings",
   "Featured badge",
   "Buyers message you in the app"
  ]
 },
 "class_tier_3": {
  "label": "Premium Showcase Classified",
  "tagline": "Top-of-category placement for bigger items.",
  "duration_text": "14 days pinned",
  "benefits": [
   "Top-of-category placement",
   "Featured badge",
   "Buyers message you in the app"
  ]
 },
 "stolen_tier_1": {
  "label": "Stolen Gear \u2014 Local Alert",
  "tagline": "Free alert to tradespeople near you.",
  "duration_text": "Local (50km)",
  "benefits": [
   "Alert shown to users within 50km",
   "Free \u2014 safety first"
  ]
 },
 "stolen_tier_2": {
  "label": "Stolen Gear \u2014 Regional Alert",
  "tagline": "Wider alert across your region.",
  "duration_text": "Regional (150km)",
  "benefits": [
   "Alert shown to users within 150km",
   "Red alert banner in the app"
  ]
 },
 "stolen_tier_3": {
  "label": "Stolen Gear \u2014 National Alert",
  "tagline": "Alert across Ireland.",
  "duration_text": "National",
  "benefits": [
   "Alert shown to users nationwide",
   "Red alert banner in the app"
  ]
 }
};
export function cataloguePricingRows(): PricingRow[] {
  return Object.entries(PRICE_CATALOGUE).map(([product_id, p]) => ({
    product_id, label: OFFERING_DEFAULTS[product_id]?.label || p.name, amount_cents: p.amountCents, currency: 'eur',
    interval: p.mode === 'subscription' ? 'month' : 'one_time',
    active: true, vat_inclusive: true, updated_at: null,
    tagline: OFFERING_DEFAULTS[product_id]?.tagline || '', duration_text: OFFERING_DEFAULTS[product_id]?.duration_text || '',
    benefits: OFFERING_DEFAULTS[product_id]?.benefits || [],
  }));
}
export function validatePricingInput(body: any): { ok: true; product_id: string; label: string; amount_cents: number; active: boolean; tagline: string; duration_text: string; benefits: string[] } | { ok: false; error: string } {
  const product_id = typeof body?.product_id === 'string' ? body.product_id : '';
  if (!PRICE_CATALOGUE[product_id]) return { ok: false, error: 'Unknown product_id' };
  const label = typeof body?.label === 'string' ? body.label.trim() : '';
  if (label.length < 1 || label.length > 120) return { ok: false, error: 'label must be 1-120 characters' };
  const amount_cents = body?.amount_cents;
  if (!Number.isInteger(amount_cents) || amount_cents < 50 || amount_cents > 1_000_000) return { ok: false, error: 'amount_cents must be an integer between 50 and 1000000' };
  const active = body?.active === undefined ? true : body.active;
  if (typeof active !== 'boolean') return { ok: false, error: 'active must be a boolean' };
  const tagline = typeof body?.tagline === 'string' ? body.tagline.trim().slice(0, 200) : '';
  const duration_text = typeof body?.duration_text === 'string' ? body.duration_text.trim().slice(0, 60) : '';
  const benefits = Array.isArray(body?.benefits)
    ? body.benefits.filter((b: any) => typeof b === 'string' && b.trim()).map((b: string) => b.trim().slice(0, 140)).slice(0, 8) : [];
  return { ok: true, product_id, label, amount_cents, active, tagline, duration_text, benefits };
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
