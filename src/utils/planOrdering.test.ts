import { test } from 'node:test';
import assert from 'node:assert';
import { groupPlans, sortPlans } from './planOrdering';

const plans = [
  { id: 'provider_private', price: 49.99 },
  { id: 'bus_tier_2', price: 29.99 },
  { id: 'master_contractor', price: 19.99 },
  { id: 'homeowner_free', price: 0 },
  { id: 'provider_public', price: 19.99 },
  { id: 'bus_tier_3', price: 49.99 },
  { id: 'apprentice_sponsor', price: 9.99 },
];
const keys = (p: { id: string; price: number; sortOrder?: number }) =>
  ({ productId: p.id, price: p.price, sortOrder: p.sortOrder });

test('plans sort by type group then price ascending', () => {
  assert.deepEqual(sortPlans(plans, keys).map((p) => p.id), [
    'homeowner_free', 'apprentice_sponsor', 'master_contractor',
    'bus_tier_2', 'bus_tier_3', 'provider_public', 'provider_private',
  ]);
});

test('groupPlans buckets in group order with price order inside', () => {
  const groups = groupPlans(plans, keys);
  assert.deepEqual(groups.map((g) => g.label),
    ['Homeowner', 'Tradesperson', 'Employer', 'Supplier / Manufacturer', 'Training Provider']);
  assert.deepEqual(groups[1].items.map((p) => p.id), ['apprentice_sponsor', 'master_contractor']);
  assert.deepEqual(groups[4].items.map((p) => p.price), [19.99, 49.99]);
});

test('live price changes reorder within a group; sort_order breaks price ties', () => {
  const repriced = plans.map((p) => p.id === 'apprentice_sponsor' ? { ...p, price: 24.99 } : p);
  assert.deepEqual(sortPlans(repriced, keys).slice(1, 3).map((p) => p.id),
    ['master_contractor', 'apprentice_sponsor']);
  const tied = [
    { id: 'provider_private', price: 19.99, sortOrder: 10 },
    { id: 'provider_public', price: 19.99, sortOrder: 20 },
  ];
  assert.deepEqual(sortPlans(tied, keys).map((p) => p.id), ['provider_private', 'provider_public']);
});
