import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSnagItems, snagProgress, variationInvoiceLine } from './variations';
import { computeTotals } from './businessDocuments';
test('snag items legacy + structured', () => {
  assert.equal(normalizeSnagItems('A\nB').length, 2);
  const items = normalizeSnagItems([{ text: 'A', status: 'approved' }, { text: 'B', status: 'done', photo: 'x' }]);
  assert.deepEqual(snagProgress(items), { total: 2, approved: 1, done: 2 });
});
test('approved variation adds to invoice totals', () => {
  const line = variationInvoiceLine({ title: 'Extra sockets', amount: 260, data: { description: '4 twin sockets', priceImpact: 260, vatRate: 13.5 } });
  const t = computeTotals([{ description: 'Original job', qty: 1, unit: 'job', unitPrice: 1000, vatRate: 13.5 }, line]);
  assert.equal(t.subtotal, 1260); assert.equal(t.vat, 170.1);
});
test('zero-rated variation keeps 0% VAT (not default 13.5)', () => {
  const line = variationInvoiceLine({ title: 'Omission', amount: -100, data: { priceImpact: -100, vatRate: 0 } });
  assert.equal(line.vatRate, 0); assert.equal(line.unitPrice, -100);
  assert.equal(variationInvoiceLine({ title: 'X', amount: 10, data: {} }).vatRate, 13.5);
});
