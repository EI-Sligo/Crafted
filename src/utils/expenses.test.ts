import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterExpenses, expenseSummary, expenseCsvRows, accountantHtml, EXPENSE_CATEGORIES } from './expenses';
const E = (d: string, amt: number, cat: string, rate = 23, photo = '') =>
  ({ title: 'TEST ' + cat, amount: amt, due_date: d, created_at: d, data: { category: cat, vatRate: rate, supplier: 'S', photo } });
const list = [E('2027-01-05', 123, 'Fuel'), E('2026-12-10', 61.5, 'Materials'), E('2026-06-01', 50, 'CustomCat', 0, 'http://x/r.jpg')];
test('categories preset', () => assert.deepEqual(EXPENSE_CATEGORIES, ['Fuel','Materials','Tools','Van','Insurance','Phone','Training','Other']));
test('timeframe filter', () => {
  const now = new Date('2027-01-15');
  assert.equal(filterExpenses(list, 'month', '', now).length, 1);
  assert.equal(filterExpenses(list, 'lastMonth', '', now).length, 1);
  assert.equal(filterExpenses(list, 'month', '2026-12', now).length, 1);
  assert.equal(filterExpenses(list, 'year', '', now).length, 1);
  assert.equal(filterExpenses(list, 'all', '', now).length, 3);
});
test('summary totals by category and VAT', () => {
  const s = expenseSummary(list);
  assert.equal(s.gross, 234.5); assert.equal(s.vat, 23 + 11.5); assert.equal(s.net, 200);
  assert.equal(s.byCategory.Fuel.gross, 123); assert.equal(s.byCategory.CustomCat.vat, 0);
});
test('csv + accountant html with images', () => {
  assert.equal(expenseCsvRows(list)[0].vat_eur, 23);
  const html = accountantHtml(list, 'Jan 2027', 'TEST Biz');
  assert.match(html, /Totals by category/); assert.match(html, /http:\/\/x\/r\.jpg/); assert.match(html, /234\.50/);
});
test('quarter/year exclude future-dated receipts', () => {
  const now = new Date('2027-01-15');
  const future = [E('2027-03-01', 10, 'Fuel'), E('2026-11-20', 10, 'Fuel'), E('2027-01-10', 10, 'Fuel')];
  assert.equal(filterExpenses(future, 'quarter', '', now).length, 2);
  assert.equal(filterExpenses(future, 'year', '', now).length, 1);
});
