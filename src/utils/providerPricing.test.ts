import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasActiveProviderPlan, isPublicProviderCategory, providerPlanForCategory, PROVIDER_PLANS } from './providerPricing';

test('provider rates: public reduced, private full, none free', () => {
  assert.equal(PROVIDER_PLANS.provider_public.priceEuros, 19.99);
  assert.equal(PROVIDER_PLANS.provider_private.priceEuros, 49.99);
  for (const c of ['government_nonprofit', 'etb', 'technological_university']) {
    assert.equal(isPublicProviderCategory(c), true);
    assert.equal(providerPlanForCategory(c), 'provider_public');
  }
  assert.equal(providerPlanForCategory('private_provider'), 'provider_private');
  assert.equal(providerPlanForCategory(undefined), 'provider_private');
});

test('active provider plan respects expiry', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  assert.equal(hasActiveProviderPlan({ providerPlan: 'provider_public', providerExpiresAt: '2027-02-01T00:00:00Z' }, now), true);
  assert.equal(hasActiveProviderPlan({ providerPlan: 'provider_public', providerExpiresAt: '2026-12-01T00:00:00Z' }, now), false);
  assert.equal(hasActiveProviderPlan({ providerPlan: 'none' }, now), false);
  assert.equal(hasActiveProviderPlan({}, now), false);
  assert.equal(hasActiveProviderPlan(null, now), false);
});
