import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMarketplaceEditRow } from './editPayloads';

test('classified price edit maps to price_euros column', () => {
  const row = buildMarketplaceEditRow({ title: 'Drill', price: 11, description: 'Good' });
  assert.equal(row.price_euros, 11);
  assert.equal(row.title, 'Drill');
  assert.equal('price' in row, false);
  assert.equal('status' in row, false);
  assert.equal('tier' in row, false);
  assert.equal('is_boosted' in row, false);
});
