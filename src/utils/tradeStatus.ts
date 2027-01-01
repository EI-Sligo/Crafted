import { TRADE_STATUSES, type TradeStatus, type UserProfile } from '../types';

export function isTradeStatus(value: unknown): value is TradeStatus {
  return typeof value === 'string' && (TRADE_STATUSES as string[]).includes(value);
}

const FORMAL_CREDENTIAL_IDS = new Set([
  'apprenticeship_authority',
  'electrical_registration',
  'gas_registration',
  'f_gas',
]);

const NON_FORMAL_CERT_WORDS = [
  'safe pass',
  'cscs',
  'manual handling',
  'ipaf',
  'mewp',
  'abrasive wheels',
  'confined space',
  'working at height',
  'first aid',
  'driving licence',
  'cif registered',
  'citb registered',
];

/**
 * Derive a sensible status for profiles created before tradeStatus existed.
 *
 * The old UI forced every non-apprentice personal account to display as
 * "Qualified", so migration must not simply preserve that claim. Formal
 * trade-registration/apprenticeship evidence maps to qualified; everyone
 * else maps to an experience-based status they can change in one tap.
 * Status is self-declared and never gates core features.
 */
export function deriveTradeStatus(profile: Partial<UserProfile>): TradeStatus {
  if (isTradeStatus(profile.tradeStatus)) return profile.tradeStatus;

  if (
    profile.accountType === 'business' ||
    profile.accountType === 'training_provider' ||
    profile.userType === 'employer' ||
    Boolean(profile.businessCategory)
  ) {
    return 'employer_business';
  }

  if (
    profile.userType === 'apprentice' ||
    profile.isApprentice === true ||
    (profile.trade ?? '').includes('Apprentice') ||
    (profile.isApprentice !== false && (profile.apprenticePhase ?? 0) > 0)
  ) {
    return 'apprentice';
  }

  if (profile.trade === 'General Operative') return 'labourer_general_operative';

  const credentialIds = (profile.credentialRecords ?? []).filter((r: any) => r && typeof r === 'object').map((r) => r.credentialId);
  if (profile.solasId || credentialIds.some((id) => FORMAL_CREDENTIAL_IDS.has(id))) {
    return 'qualified_tradesperson';
  }

  const customCerts = [
    ...(profile.certifications ?? []).filter((c: any) => typeof c === 'string'),
    ...(profile.credentialRecords ?? [])
      .filter((r: any) => r && typeof r === 'object' && r.credentialId === 'custom')
      .map((r) => r.label ?? ''),
  ].filter((cert) => {
    const lower = cert.trim().toLowerCase();
    return lower && !NON_FORMAL_CERT_WORDS.some((word) => lower.includes(word));
  });
  if (customCerts.length > 0) return 'qualified_tradesperson';

  if ((profile.yearsExperience ?? 0) >= 2) return 'experienced_tradesperson';
  return 'self_taught_handyman';
}

export function tradeStatusOf(profile: Partial<UserProfile>): TradeStatus {
  return deriveTradeStatus(profile);
}

export function legacyUserTypeForStatus(status: TradeStatus): NonNullable<UserProfile['userType']> {
  if (status === 'apprentice') return 'apprentice';
  if (status === 'employer_business') return 'employer';
  return 'tradesperson';
}

/**
 * Apply a status while keeping legacy fields (userType / isApprentice /
 * accountType) in sync for older clients and queries. Historical apprentice
 * details are preserved, not deleted, when someone moves on from apprentice.
 */
export function applyTradeStatus<T extends UserProfile>(profile: T, status: TradeStatus): T {
  const isEmployer = status === 'employer_business';
  const isApprentice = status === 'apprentice';
  return {
    ...profile,
    tradeStatus: status,
    userType: legacyUserTypeForStatus(status),
    isApprentice,
    apprenticePhase: isApprentice ? profile.apprenticePhase || 1 : undefined,
    accountType:
      profile.accountType === 'training_provider'
        ? 'training_provider'
        : isEmployer
          ? 'business'
          : 'personal',
    businessCategory: isEmployer ? profile.businessCategory || 'contractor_employer' : undefined,
  };
}

/** Fill tradeStatus (and legacy sync) without overwriting an explicit choice. */
export function normalizeTradeStatus<T extends UserProfile>(profile: T): T {
  return applyTradeStatus(profile, deriveTradeStatus(profile));
}

export function matchesTradeStatusFilter(
  profile: Partial<UserProfile>,
  selected: TradeStatus | 'all',
  minYearsExperience = 0,
): boolean {
  if (selected !== 'all' && tradeStatusOf(profile) !== selected) return false;
  if (minYearsExperience > 0 && (profile.yearsExperience ?? 0) < minYearsExperience) return false;
  return true;
}
