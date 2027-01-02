import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceJob, estimateMaterial, convertLength, ohmsLaw, voltageDrop, kwToAmps, toCsv } from './tradesTools';

test('priceJob totals', () => {
  const r = priceJob({ dayRate: 300, days: 2, materials: 100, materialsMarkupPct: 20, otherCosts: 0, marginPct: 10, vatRate: 13.5 });
  assert.equal(r.labour, 600); assert.equal(r.materials, 120);
  assert.equal(r.exVat, 792); assert.equal(r.total, 898.92);
});
test('materials', () => {
  assert.equal(estimateMaterial('plasterboard', 28.8, 0, 0).qty, 10);
  assert.equal(estimateMaterial('paint', 50, 2, 0).qty, 10);
  assert.equal(estimateMaterial('timber', 48, 4.8, 0).qty, 10);
});
test('convert + ohms + drop', () => {
  assert.equal(convertLength(1, 'ft', 'inch'), 12);
  assert.deepEqual(ohmsLaw(230, 0, 23), { volts: 230, amps: 10, ohms: 23, watts: 2300 });
  assert.equal(voltageDrop(7.3, 16, 20).dropVolts, 2.34);
  assert.equal(kwToAmps(2.3), 10);
});
test('csv escapes', () => { assert.match(toCsv([{ a: 'x"y' }]), /"x""y"/); });
test('csv union keys + formula injection guard', () => {
  const csv = toCsv([{ a: '=2+2' }, { b: 'x' }]);
  assert.match(csv, /"a","b"/); assert.match(csv, /"'=2\+2",""/); assert.match(csv, /"","x"/);
});
test('negative pricing/material inputs clamp to zero', () => {
  assert.equal(priceJob({ dayRate: -300, days: 2, materials: -50, materialsMarkupPct: 20, otherCosts: 0, marginPct: 10, vatRate: 13.5 }).exVat, 0);
  assert.equal(estimateMaterial('cable', -10, 0, 10).qty, 0);
});
