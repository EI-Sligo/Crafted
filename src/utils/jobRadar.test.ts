import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeJobRadar, parseJobRate, provinceForCounty } from './jobRadar';
import type { JobListing } from '../types';

const job = (over: Partial<JobListing>): JobListing => ({
  id: Math.random().toString(36).slice(2),
  employerId: 'u1', employerName: 'Test', employerAvatar: '', employerTrade: 'Plumbing',
  employerCompany: 'Test Co', hasSafePassRequired: false, title: 'Job', jobType: 'Subcontract',
  trade: 'Plumbing', description: '', location: { town: 'Sligo Town', county: 'Sligo', latitude: 54.27, longitude: -8.47 },
  rateText: '', rateType: 'hourly', rateAmount: 0, tier: 'basic', isFeatured: false,
  createdAt: '2027-01-01', applicationsCount: 0, status: 'active', ...over,
} as JobListing);

test('empty input is honestly empty, no fabricated counties', () => {
  const s = computeJobRadar([]);
  assert.equal(s.totalActiveJobs, 0);
  assert.deepEqual(s.counties, []);
  assert.equal(s.topHub, null);
  assert.equal(s.topDayRate, null);
});

test('counts active jobs by county, drafts excluded', () => {
  const s = computeJobRadar([
    job({}), job({}),
    job({ location: { town: 'Dublin', county: 'Dublin', latitude: 53.3, longitude: -6.2 } }),
    job({ status: 'draft' }),
  ]);
  assert.equal(s.totalActiveJobs, 3);
  assert.equal(s.topHub?.county, 'Sligo');
  assert.equal(s.topHub?.jobCount, 2);
  assert.equal(s.counties.find((c) => c.county === 'Dublin')?.jobCount, 1);
});

test('day and hourly rates are separate medians, never converted', () => {
  const s = computeJobRadar([
    job({ rateType: 'daily', rateAmount: 300 }),
    job({ rateType: 'daily', rateAmount: 340 }),
    job({ rateType: 'hourly', rateAmount: 18.5 }),
    job({ rateType: 'salary', rateAmount: 60000 }),
  ]);
  const sligo = s.counties[0];
  assert.equal(sligo.medianDayRate, 320);
  assert.equal(sligo.dayRateSamples, 2);
  assert.equal(sligo.medianHourlyRate, 18.5);
  assert.equal(s.topDayRate?.county, 'Sligo');
});

test('top rate needs at least 2 samples', () => {
  const s = computeJobRadar([job({ rateType: 'daily', rateAmount: 500 })]);
  assert.equal(s.counties[0].medianDayRate, 500);
  assert.equal(s.topDayRate, null);
});

test('parseJobRate trusts explicit legacy text only', () => {
  assert.deepEqual(parseJobRate({ rateType: undefined as any, rateAmount: 0, rateText: '€300/day' }), { kind: 'daily', amount: 300 });
  assert.deepEqual(parseJobRate({ rateType: undefined as any, rateAmount: 0, rateText: '€18.50/hr' }), { kind: 'hourly', amount: 18.5 });
  assert.equal(parseJobRate({ rateType: undefined as any, rateAmount: 0, rateText: 'Negotiable' }), null);
  assert.equal(parseJobRate({ rateType: 'piece-rate', rateAmount: 200, rateText: '' }), null);
});

test('province mapping', () => {
  assert.equal(provinceForCounty('Sligo'), 'Connacht');
  assert.equal(provinceForCounty('Co. Dublin'), 'Leinster');
  assert.equal(provinceForCounty('Cork'), 'Munster');
  assert.equal(provinceForCounty('Donegal'), 'Ulster');
  assert.equal(provinceForCounty('Nowhere'), null);
});
