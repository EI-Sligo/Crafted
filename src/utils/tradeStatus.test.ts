import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRADE_STATUSES, type UserProfile } from '../types';
import { getCountryPack, tradeStatusLabel, tradeStatusOptions } from '../config/countries';
import {
  applyTradeStatus,
  deriveTradeStatus,
  isTradeStatus,
  matchesTradeStatusFilter,
  normalizeTradeStatus,
} from './tradeStatus';

function baseProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'u1',
    name: 'Martin Doyle',
    handle: '@doyle_painting',
    trade: 'Painting & Decorating',
    hasSafePass: false,
    hasCifBadge: false,
    phone: '',
    email: '',
    avatar: '',
    bio: '',
    location: { town: 'Sligo Town', county: 'Sligo', latitude: 54.27, longitude: -8.47 },
    yearsExperience: 18,
    followingUserIds: [],
    followersCount: 0,
    portfolio: [],
    workHistory: [],
    credentialRecords: [],
    ...overrides,
  };
}

test('all seven inclusive statuses exist with simple positive labels', () => {
  assert.deepEqual(TRADE_STATUSES, [
    'apprentice',
    'qualified_tradesperson',
    'experienced_tradesperson',
    'self_taught_handyman',
    'labourer_general_operative',
    'retired_tradesperson',
    'employer_business',
  ]);
  for (const code of ['IE', 'GB'] as const) {
    const pack = getCountryPack(code);
    assert.equal(tradeStatusLabel(pack, 'experienced_tradesperson'), 'Experienced tradesperson');
    assert.equal(tradeStatusLabel(pack, 'qualified_tradesperson'), 'Qualified tradesperson');
    for (const option of tradeStatusOptions(pack)) {
      assert.ok(!option.label.includes('('), `${code} label has qualifier: ${option.label}`);
      assert.ok(!/not formally|uncertified|time-served/i.test(`${option.label} ${option.description}`));
    }
  }
});

test('experienced painter with no tickets migrates to experienced, never qualified', () => {
  const painter = baseProfile({ userType: 'tradesperson', isApprentice: false });
  assert.equal(deriveTradeStatus(painter), 'experienced_tradesperson');
  const normalized = normalizeTradeStatus(painter);
  assert.equal(normalized.tradeStatus, 'experienced_tradesperson');
  assert.equal(normalized.userType, 'tradesperson');
  assert.equal(normalized.isApprentice, false);
  assert.equal(normalized.accountType, 'personal');
});

test('legacy migration covers apprentice, employer, labourer and formal registration', () => {
  assert.equal(deriveTradeStatus(baseProfile({ isApprentice: true, apprenticePhase: 2 })), 'apprentice');
  assert.equal(deriveTradeStatus(baseProfile({ accountType: 'business' })), 'employer_business');
  assert.equal(deriveTradeStatus(baseProfile({ trade: 'General Operative', yearsExperience: 6 })), 'labourer_general_operative');
  assert.equal(
    deriveTradeStatus(baseProfile({ trade: 'Plumbing', credentialRecords: [{ credentialId: 'gas_registration' }] })),
    'qualified_tradesperson',
  );
  assert.equal(
    deriveTradeStatus(baseProfile({ yearsExperience: 0, credentialRecords: [{ credentialId: 'site_safety' }] })),
    'self_taught_handyman',
  );
  assert.equal(
    deriveTradeStatus(baseProfile({ certifications: ['City & Guilds Diploma'] })),
    'qualified_tradesperson',
  );
});

test('explicit status always wins, including retired and self-taught', () => {
  assert.equal(deriveTradeStatus(baseProfile({ tradeStatus: 'retired_tradesperson' })), 'retired_tradesperson');
  assert.equal(deriveTradeStatus(baseProfile({ tradeStatus: 'self_taught_handyman' })), 'self_taught_handyman');
  assert.ok(isTradeStatus('experienced_tradesperson'));
  assert.ok(!isTradeStatus('qualified'));
});

test('applying status syncs legacy fields without deleting apprentice history', () => {
  const apprentice = applyTradeStatus(baseProfile({ apprenticePhase: 3, solasId: 'APP-1' }), 'apprentice');
  assert.equal(apprentice.isApprentice, true);
  assert.equal(apprentice.userType, 'apprentice');
  assert.equal(apprentice.apprenticePhase, 3);

  const experienced = applyTradeStatus(apprentice, 'experienced_tradesperson');
  assert.equal(experienced.isApprentice, false);
  assert.equal(experienced.apprenticePhase, undefined);
  assert.equal(experienced.solasId, 'APP-1');

  const employer = applyTradeStatus(experienced, 'employer_business');
  assert.equal(employer.accountType, 'business');
  assert.equal(employer.userType, 'employer');
  assert.equal(employer.businessCategory, 'contractor_employer');

  const backToPersonal = applyTradeStatus(employer, 'retired_tradesperson');
  assert.equal(backToPersonal.accountType, 'personal');
  assert.equal(backToPersonal.businessCategory, undefined);
});

test('people filter defaults to everyone and experience filter is opt-in', () => {
  const painter = baseProfile();
  const apprentice = baseProfile({ tradeStatus: 'apprentice', yearsExperience: 1 });
  assert.ok(matchesTradeStatusFilter(painter, 'all'));
  assert.ok(matchesTradeStatusFilter(apprentice, 'all'));
  assert.ok(matchesTradeStatusFilter(painter, 'experienced_tradesperson', 10));
  assert.ok(!matchesTradeStatusFilter(painter, 'qualified_tradesperson'));
  assert.ok(!matchesTradeStatusFilter(apprentice, 'all', 5));
});
