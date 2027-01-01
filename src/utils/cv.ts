import type {
  AvailabilityStatus,
  ContactPreferences,
  CredentialRecord,
  UserProfile,
} from '../types';
import type { CountryPack } from '../config/countries/types';
import { credentialById } from '../config/countries';
import { normalizeTradeStatus } from './tradeStatus';

export const AVAILABILITY_LABELS: Record<AvailabilityStatus, string> = {
  looking_for_work: 'Looking for work',
  available_for_nixers: 'Available for nixers / side work',
  not_available: 'Not currently available',
  not_specified: 'Availability not specified',
};

export const DEFAULT_CONTACT_PREFERENCES: ContactPreferences = {
  allowMessages: true,
  showPhone: false,
  showEmail: false,
};

export function contactPreferencesOf(profile: UserProfile): ContactPreferences {
  return { ...DEFAULT_CONTACT_PREFERENCES, ...(profile.contactPreferences ?? {}) };
}

/**
 * Build structured credential records from legacy profile fields
 * (hasSafePass / hasCifBadge / solasId / free-text certifications) when a
 * profile has no credentialRecords yet. Existing records always win, so
 * editing a CV never resurrects a credential the user removed. Free-text
 * strings that match a catalogue label/legacy value become catalogue
 * records; anything else is kept as a custom record.
 */
export function migrateLegacyCredentials(
  profile: UserProfile,
  pack: CountryPack,
): CredentialRecord[] {
  const existing = (profile.credentialRecords ?? []).filter(
    (r: any) => r && typeof r === 'object' && typeof r.credentialId === 'string'
  );
  if (existing.length > 0) return existing;
  const records: CredentialRecord[] = [];
  const seen = new Set<string>();
  const add = (rec: CredentialRecord) => {
    const key = rec.credentialId === 'custom' ? `custom:${(rec.label ?? '').toLowerCase()}` : rec.credentialId;
    if (!seen.has(key)) {
      seen.add(key);
      records.push(rec);
    }
  };

  if (profile.hasSafePass) {
    add({ credentialId: 'site_safety', expiryDate: profile.safePassExpiry || undefined });
  }
  if (profile.hasCifBadge) {
    add({ credentialId: 'industry_body' });
  }
  if (profile.solasId) {
    add({ credentialId: 'apprenticeship_authority' });
  }
  for (const cert of profile.certifications ?? []) {
    const match = pack.credentials.find(
      (c) =>
        c.label.toLowerCase() === cert.toLowerCase() ||
        c.shortLabel.toLowerCase() === cert.toLowerCase() ||
        (c.legacyValue ?? '').toLowerCase() === cert.toLowerCase(),
    );
    if (match) {
      add({
        credentialId: match.id,
        expiryDate: match.id === 'site_safety' ? profile.safePassExpiry || undefined : undefined,
      });
    } else if (cert.trim()) {
      add({ credentialId: 'custom', label: cert.trim() });
    }
  }
  return records;
}

/** Fill CV defaults and migrate legacy credential fields; never drops data. */
export function normalizeProfileCv(profile: UserProfile, pack: CountryPack): UserProfile {
  return normalizeTradeStatus({
    ...profile,
    secondaryTrades: profile.secondaryTrades ?? [],
    availability: profile.availability ?? 'not_specified',
    contactPreferences: contactPreferencesOf(profile),
    cvSkills: profile.cvSkills ?? [],
    credentialRecords: migrateLegacyCredentials(profile, pack),
    portfolio: profile.portfolio ?? [],
    workHistory: profile.workHistory ?? [],
    testimonials: profile.testimonials ?? [],
  });
}

export interface CvCompleteness {
  /** 0–100 */
  percent: number;
  missing: string[];
}

export function cvCompleteness(profile: UserProfile, pack: CountryPack): CvCompleteness {
  const p = normalizeProfileCv(profile, pack);
  const checks: { done: boolean; prompt: string }[] = [
    { done: Boolean(p.headline?.trim()), prompt: 'Add a headline' },
    { done: Boolean(p.bio?.trim()), prompt: 'Write a short bio' },
    { done: Boolean(p.trade), prompt: 'Pick your trade' },
    { done: Boolean(p.tradeStatus), prompt: 'Choose your trade status' },
    { done: (p.yearsExperience ?? 0) > 0 || p.tradeStatus === 'apprentice' || p.tradeStatus === 'employer_business', prompt: 'Add your experience' },
    { done: (p.workHistory?.length ?? 0) > 0 || p.tradeStatus === 'employer_business', prompt: 'Add work history' },
    // Credentials are optional add-ons: absence never lowers completeness.
    { done: Boolean(p.trainedVia?.trim()) || (p.testimonials?.length ?? 0) > 0 || (p.credentialRecords?.length ?? 0) > 0, prompt: 'Add how you trained, a reference, or a ticket' },
    { done: (p.cvSkills?.length ?? 0) > 0 || (p.skills?.length ?? 0) > 0, prompt: 'List your skills' },
    { done: (p.portfolio?.length ?? 0) > 0, prompt: 'Add portfolio photos of your work' },
    { done: p.availability !== 'not_specified', prompt: 'Set your availability' },
    { done: Boolean(p.avatar), prompt: 'Add a profile photo' },
  ];
  const done = checks.filter((c) => c.done).length;
  return {
    percent: Math.round((done / checks.length) * 100),
    missing: checks.filter((c) => !c.done).map((c) => c.prompt),
  };
}

export type CredentialExpiryStatus = 'valid' | 'expiring_soon' | 'expired' | 'unknown';

export function credentialExpiryStatus(
  record: CredentialRecord,
  now: Date = new Date(),
): CredentialExpiryStatus {
  if (!record.expiryDate) return 'unknown';
  const expiry = new Date(record.expiryDate);
  if (Number.isNaN(expiry.getTime())) return 'unknown';
  const ms = expiry.getTime() - now.getTime();
  if (ms < 0) return 'expired';
  if (ms < 90 * 24 * 60 * 60 * 1000) return 'expiring_soon';
  return 'valid';
}

export function credentialRecordLabel(
  record: CredentialRecord,
  pack: CountryPack,
): string {
  if (record.credentialId === 'custom') return record.label ?? 'Custom qualification';
  return credentialById(pack, record.credentialId)?.label ?? record.label ?? record.credentialId;
}

/** Does this profile hold every required credential (by catalogue id)? */
export function profileMeetsCredentials(
  profile: UserProfile,
  requiredCredentialIds: string[],
  pack: CountryPack,
): boolean {
  if (!requiredCredentialIds.length) return true;
  const held = new Set(migrateLegacyCredentials(profile, pack).map((r) => r.credentialId));
  return requiredCredentialIds.every((id) => held.has(id));
}
