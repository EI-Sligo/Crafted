import type { GeoLocation } from '../../types';

export type CountryCode = 'IE' | 'GB';
export type CredentialId = 'site_safety' | 'industry_body' | 'apprenticeship_authority' | 'electrical_registration' | 'manual_handling';

export interface CredentialDefinition {
  id: CredentialId;
  /** Full label shown in UI, e.g. "Safe Pass" (IE) / "CSCS card" (GB). */
  label: string;
  shortLabel: string;
  description: string;
  /** Legacy stored certification string, kept for data compatibility. */
  legacyValue?: string;
}

export interface ApprenticeStage { value: number; label: string; }

export interface CountryPack {
  code: CountryCode;
  name: string;
  adjective: string;
  /** False = pack exists in code but country is not launched/selectable yet. */
  launched: boolean;
  locale: string;
  currency: { code: string; symbol: string };
  distanceUnit: 'km' | 'mi';
  phone: { callingCode: string; example: string; pattern: RegExp; trunkPrefix: string };
  regionLabel: string;
  regionPrefix: string;
  allRegionsLabel: string;
  locations: GeoLocation[];
  credentials: Record<CredentialId, CredentialDefinition>;
  defaultCertifications: string[];
  apprenticeStages: ApprenticeStage[];
  apprenticeStageLabel: string;
  logbookLabel: string;
  trades: string[];
  legal: { privacyLaw: string; regulator: string; privacyHook: string };
  copy: {
    community: string;
    acrossCountry: string;
    nationalRadius: string;
    allCountry: string;
    trainingAuthorityFunded: string;
  };
}
