import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isJobOverdue, jobClashes, jobIcs, monthGrid, nextStage, profitEstimate, weekDays } from './jobTracker';
const J = (id: string, status: string, startAt: string, endAt: string, extra: any = {}) =>
  ({ id, title: 'TEST ' + id, status, amount: 1000, due_date: extra.due ?? null,
     data: { startAt, endAt, customerName: 'TEST', otherCosts: extra.otherCosts ?? 0 } });
test('stages advance and clamp', () => {
  assert.equal(nextStage('enquiry'), 'quoted');
  assert.equal(nextStage('sent_to_accountant'), 'sent_to_accountant');
  assert.equal(nextStage('bogus'), 'quoted');
});
test('overdue by stage', () => {
  const now = new Date('2027-01-15T12:00:00');
  assert.equal(isJobOverdue(J('a', 'scheduled', '2027-01-14T09:00:00', '2027-01-14T17:00:00'), now), true);
  assert.equal(isJobOverdue(J('b', 'finished', '2027-01-14T09:00:00', '2027-01-14T17:00:00'), now), false);
  assert.equal(isJobOverdue(J('c', 'invoiced', '2027-01-01T09:00:00', '2027-01-01T17:00:00', { due: '2027-01-10' }), now), true);
  assert.equal(isJobOverdue(J('d', 'quoted', '2027-02-01T09:00:00', '2027-02-01T17:00:00', { due: '2027-01-20' }), now), false);
});
test('clashes ignore finished/paid jobs', () => {
  const a = J('a', 'scheduled', '2027-01-20T09:00:00', '2027-01-20T12:00:00');
  const b = J('b', 'scheduled', '2027-01-20T11:00:00', '2027-01-20T13:00:00');
  const paid = J('c', 'paid', '2027-01-20T10:00:00', '2027-01-20T12:00:00');
  assert.deepEqual(jobClashes(a, [a, b, paid]).map((j) => j.id), ['b']);
  assert.deepEqual(jobClashes(paid, [a, b]), []);
});
test('profit estimate + calendar grids + ics escaping', () => {
  const p = profitEstimate(J('a', 'finished', '', '', { otherCosts: 100 }), { expenses: 200, timesheets: 300 });
  assert.deepEqual(p, { value: 1000, costs: 600, profit: 400, marginPct: 40 });
  assert.equal(monthGrid(new Date(2027, 0, 15)).length, 42);
  assert.equal(weekDays(new Date(2027, 0, 15))[0].getDay(), 1);
  const ics = jobIcs([{ ...J('a', 'scheduled', '2027-01-20T09:00:00Z', '2027-01-20T12:00:00Z'), title: 'TEST; job, one' }]);
  assert.match(ics, /SUMMARY:TEST\\; job\\, one/);
  assert.match(ics, /BEGIN:VCALENDAR/);
});
