import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCountryPack, credentialsForTrades, credentialLabel } from '../config/countries';
import { GENERATION_APPRENTICESHIP_SECTORS, COURSE_CATEGORIES } from '../types';
import type { UserProfile } from '../types';
import {
  cvCompleteness,
  migrateLegacyCredentials,
  normalizeProfileCv,
  credentialExpiryStatus,
  profileMeetsCredentials,
} from './cv';

const ie = getCountryPack('IE');
const gb = getCountryPack('GB');

function baseProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'u1',
    name: 'Test Tradesperson',
    handle: '@test',
    trade: 'Plumbing',
    hasSafePass: false,
    hasCifBadge: false,
    phone: '',
    email: '',
    avatar: '',
    bio: '',
    location: { town: 'Sligo Town', county: 'Sligo', latitude: 54.27, longitude: -8.47 },
    yearsExperience: 0,
    followingUserIds: [],
    followersCount: 0,
    portfolio: [],
    workHistory: [],
    ...overrides,
  };
}

test('trade list includes previously missing trades', () => {
  const trades = GENERATION_APPRENTICESHIP_SECTORS.flatMap((s) => s.trades);
  for (const t of ['Tiling', 'Flooring', 'Groundworks', 'Landscaping', 'General Operative', 'Glazing']) {
    assert.ok(trades.includes(t as never), `missing trade ${t}`);
  }
  assert.ok(gb.trades.includes('Tiler'));
  assert.ok(gb.trades.includes('General Operative'));
});

test('course categories cover non-electrical trades', () => {
  for (const c of ['Plumbing & Heating', 'Carpentry & Joinery', 'Roofing & Cladding', 'Plastering & Drylining', 'Brick & Stonelaying', 'Painting & Decorating', 'Tiling & Flooring', 'Groundworks & Plant']) {
    assert.ok(COURSE_CATEGORIES.includes(c as never), `missing category ${c}`);
  }
});

test('credential catalogue is keyed by trade', () => {
  const plumber = credentialsForTrades(ie, ['Plumbing']).map((c) => c.id);
  assert.ok(plumber.includes('gas_registration'));
  assert.ok(plumber.includes('site_safety'));
  assert.ok(!plumber.includes('electrical_registration'));

  const spark = credentialsForTrades(ie, ['Electrician']).map((c) => c.id);
  assert.ok(spark.includes('electrical_registration'));
  assert.ok(!spark.includes('gas_registration'));

  const roofer = credentialsForTrades(ie, ['Roofing & Cladding']).map((c) => c.id);
  assert.ok(roofer.includes('cscs_roofing'));
  assert.ok(roofer.includes('ipaf'));

  // Secondary trades widen the catalogue.
  const multi = credentialsForTrades(ie, ['Carpentry & Joinery', 'Tiling']).map((c) => c.id);
  assert.ok(multi.includes('cscs_roofing'));
  assert.ok(multi.includes('manual_handling'));
});

test('credential labels differ per country pack', () => {
  assert.equal(credentialLabel(ie, 'gas_registration'), 'RGII');
  assert.equal(credentialLabel(gb, 'gas_registration'), 'Gas Safe Register');
  assert.equal(credentialLabel(ie, 'site_safety'), 'Safe Pass');
  assert.equal(credentialLabel(gb, 'site_safety'), 'CSCS card');
  assert.equal(credentialLabel(ie, 'unknown_id'), 'unknown_id');
});

test('legacy credential fields migrate to structured records', () => {
  const records = migrateLegacyCredentials(
    baseProfile({
      hasSafePass: true,
      safePassExpiry: '2028-05-01',
      hasCifBadge: true,
      solasId: 'APP-IE-123456',
      certifications: ['Safe Pass', 'Manual Handling', 'MEWP IPAF', 'City & Guilds 6035'],
    }),
    ie,
  );
  const ids = records.map((r) => r.credentialId);
  assert.deepEqual(ids, ['site_safety', 'industry_body', 'apprenticeship_authority', 'manual_handling', 'ipaf', 'custom']);
  assert.equal(records[0].expiryDate, '2028-05-01');
  assert.equal(records[5].label, 'City & Guilds 6035');
});

test('existing credential records are never overwritten by migration', () => {
  const records = migrateLegacyCredentials(
    baseProfile({ hasSafePass: true, credentialRecords: [{ credentialId: 'f_gas' }] }),
    ie,
  );
  assert.deepEqual(records, [{ credentialId: 'f_gas' }]);
});

test('normalize fills CV defaults with private contact preferences', () => {
  const p = normalizeProfileCv(baseProfile(), ie);
  assert.equal(p.availability, 'not_specified');
  assert.deepEqual(p.secondaryTrades, []);
  assert.equal(p.contactPreferences?.showPhone, false);
  assert.equal(p.contactPreferences?.showEmail, false);
  assert.equal(p.contactPreferences?.allowMessages, true);
  assert.equal(p.tradeStatus, 'self_taught_handyman');
  assert.deepEqual(p.testimonials, []);
});

test('CV completeness reports percent and prompts', () => {
  const empty = cvCompleteness(baseProfile(), ie);
  assert.ok(empty.percent < 50);
  assert.ok(empty.missing.includes('Add a headline'));
  assert.ok(empty.missing.includes('Add portfolio photos of your work'));

  const full = cvCompleteness(
    baseProfile({
      headline: 'Plumber — bathrooms & heating',
      bio: 'Ten years on domestic and commercial work.',
      yearsExperience: 10,
      avatar: 'x.jpg',
      availability: 'looking_for_work',
      cvSkills: ['Bathroom fitting'],
      tradeStatus: 'experienced_tradesperson',
      trainedVia: 'Family trade',
      testimonials: [{ id: 't1', name: 'Sarah K.', context: 'Homeowner', quote: 'Excellent finish.' }],
      credentialRecords: [], // credentials are optional and never penalised
      workHistory: [{ id: 'w1', role: 'Plumber', company: 'ACME', period: '2020 - Present', location: 'Sligo', summary: '' }],
      portfolio: [{ id: 'p1', title: 'Bathroom', trade: 'Plumbing', completionDate: '2026', description: '', location: 'Sligo', images: ['x.jpg'] }],
    }),
    ie,
  );
  assert.equal(full.percent, 100);
  assert.deepEqual(full.missing, []);
});

test('credential expiry status', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  assert.equal(credentialExpiryStatus({ credentialId: 'site_safety' }, now), 'unknown');
  assert.equal(credentialExpiryStatus({ credentialId: 'site_safety', expiryDate: '2026-12-01' }, now), 'expired');
  assert.equal(credentialExpiryStatus({ credentialId: 'site_safety', expiryDate: '2027-02-01' }, now), 'expiring_soon');
  assert.equal(credentialExpiryStatus({ credentialId: 'site_safety', expiryDate: '2028-01-01' }, now), 'valid');
  assert.equal(credentialExpiryStatus({ credentialId: 'site_safety', expiryDate: 'not-a-date' }, now), 'unknown');
});

test('profile meets required job credentials', () => {
  const p = baseProfile({ hasSafePass: true, credentialRecords: [{ credentialId: 'site_safety' }, { credentialId: 'gas_registration' }] });
  assert.ok(profileMeetsCredentials(p, ['site_safety', 'gas_registration'], ie));
  assert.ok(!profileMeetsCredentials(p, ['f_gas'], ie));
  assert.ok(profileMeetsCredentials(p, [], ie));
});
