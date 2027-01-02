import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineFromPriceItem, marginPct, searchPriceItems, PRICE_BOOK_PRESETS } from './priceBook';
import { computeTotals } from './businessDocuments';

test('price book line: plasterboard per m2 into quote totals', () => {
  const item = PRICE_BOOK_PRESETS.Plasterer[0]; // €28/m2, 13.5%
  const line = lineFromPriceItem(item, 40);
  assert.deepEqual(line, { description: 'Plasterboard supplied & fitted', qty: 40, unit: 'm2', unitPrice: 28, vatRate: 13.5 });
  const t = computeTotals([line, lineFromPriceItem(PRICE_BOOK_PRESETS.Electrician[0], 100)]);
  assert.equal(t.subtotal, 1120 + 185);
  assert.equal(t.vat, Math.round(1120 * 0.135 * 100) / 100 + Math.round(185 * 0.23 * 100) / 100);
});
test('margin from cost price', () => {
  assert.equal(marginPct({ price: 100, costPrice: 70 }), 30);
  assert.equal(marginPct({ price: 100 }), null);
});
test('search + category filter', () => {
  const all = Object.values(PRICE_BOOK_PRESETS).flat();
  assert.ok(searchPriceItems(all, 'cable').length >= 3);
  assert.ok(searchPriceItems(all, '', 'Labour').every((i) => i.category === 'Labour'));
  assert.equal(searchPriceItems(all, 'zzzz').length, 0);
});
test('presets cover key examples with units', () => {
  const names = Object.values(PRICE_BOOK_PRESETS).flat().map((i) => `${i.name}|${i.unit}`);
  assert.ok(names.some((n) => n.includes('Plasterboard') && n.endsWith('|m2')));
  assert.ok(names.some((n) => n.includes('Twin socket') && n.endsWith('|each')));
  assert.ok(names.some((n) => n.includes('Consumer unit')));
  assert.ok(names.some((n) => n.includes('Call-out')));
});
