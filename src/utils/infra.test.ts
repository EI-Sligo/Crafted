import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRICE_CATALOGUE, validateUpload, rateLimit, verifyStripeSignature, isDataUrl } from '../../functions/_lib';

test('price catalogue amounts are server-side cents', () => {
  assert.equal(PRICE_CATALOGUE.master_contractor.amountCents, 1999);
  assert.equal(PRICE_CATALOGUE.apprentice_sponsor.amountCents, 999);
  assert.equal(PRICE_CATALOGUE.bus_tier_2.amountCents, 2999);
  assert.equal(PRICE_CATALOGUE.stolen_tier_1.amountCents, 0);
  assert.equal(PRICE_CATALOGUE.job_tier_1.amountCents, 499);
  assert.equal(PRICE_CATALOGUE.job_tier_2.amountCents, 999);
  assert.equal(PRICE_CATALOGUE.job_tier_3.amountCents, 1999);
  assert.equal(PRICE_CATALOGUE.ad_tier_1.amountCents, 1999);
  assert.equal(PRICE_CATALOGUE.ad_tier_2.amountCents, 4999);
  assert.equal(PRICE_CATALOGUE.provider_public.amountCents, 1999);
  assert.equal(PRICE_CATALOGUE.provider_private.amountCents, 4999);
  assert.equal(PRICE_CATALOGUE.provider_public.mode, 'subscription');
});
test('upload validation caps image/video and types', () => {
  assert.equal(validateUpload('image/jpeg', 1000).ok, true);
  assert.equal(validateUpload('image/jpeg', 3 * 1024 * 1024).ok, false);
  assert.equal(validateUpload('video/mp4', 16 * 1024 * 1024).ok, false);
  assert.equal(validateUpload('application/pdf', 100).ok, false);
});
test('rate limiter allows then blocks', () => {
  const m = new Map(); const now = 1000;
  assert.equal(rateLimit(m, 'k', 2, 60000, now), true);
  assert.equal(rateLimit(m, 'k', 2, 60000, now), true);
  assert.equal(rateLimit(m, 'k', 2, 60000, now), false);
  assert.equal(rateLimit(m, 'k', 2, 60000, now + 61000), true);
});
test('stripe signature verify accepts valid, rejects tampered/stale', async () => {
  const secret = 'whsec_test'; const payload = '{"id":"evt_1"}'; const t = 1700000000;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
  assert.equal(await verifyStripeSignature(payload, `t=${t},v1=${hex}`, secret, 300, t), true);
  assert.equal(await verifyStripeSignature(payload + 'x', `t=${t},v1=${hex}`, secret, 300, t), false);
  assert.equal(await verifyStripeSignature(payload, `t=${t},v1=${hex}`, secret, 300, t + 1000), false);
});
test('data url detection', () => { assert.equal(isDataUrl('data:image/jpeg;base64,x'), true); assert.equal(isDataUrl('https://x/y.jpg'), false); });
