import type { GeoLocation, TradeStatus } from '../../types';

export type CountryCode = 'IE' | 'GB';

/**
 * Credential catalogue ids are stable across country packs; each pack gives
 * them local labels (e.g. site_safety = Safe Pass in IE, CSCS card in GB;
 * gas_registration = RGII in IE, Gas Safe in GB). Free-text tickets use the
 * reserved id 'custom' and are not part of any pack catalogue.
 */
export type CredentialId =
  | 'site_safety'
  | 'manual_handling'
  | 'industry_body'
  | 'apprenticeship_authority'
  | 'electrical_registration'
  | 'gas_registration'
  | 'f_gas'
  | 'cscs_plant'
  | 'cscs_scaffolding'
  | 'cscs_roofing'
  | 'ipaf'
  | 'abrasive_wheels'
  | 'confined_space'
  | 'working_at_height'
  | 'first_aid'
  | 'driving_licence';

export interface CredentialDefinition {
  id: CredentialId;
  /** Full label shown in UI, e.g. "Safe Pass" (IE) / "CSCS card" (GB). */
  label: string;
  shortLabel: string;
  description: string;
  category: 'site_safety' | 'trade_registration' | 'plant_access' | 'general';
  /** True when the credential applies to every trade. */
  appliesToAllTrades?: boolean;
  /** Trades this credential is relevant to (ignored when appliesToAllTrades). */
  trades?: string[];
  /** Whether an expiry date is normally recorded for this credential. */
  hasExpiry?: boolean;
  /** Legacy stored certification string, kept for data compatibility. */
  legacyValue?: string;
}

export interface ApprenticeStage { value: number; label: string; }

export interface TradeStatusDefinition {
  label: string;
  shortLabel: string;
  description: string;
}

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
  /** Credential catalogue keyed by trade applicability (see CredentialDefinition). */
  credentials: CredentialDefinition[];
  apprenticeStages: ApprenticeStage[];
  apprenticeStageLabel: string;
  /** Local labels for the inclusive, self-declared trade-status model. */
  tradeStatuses: Record<TradeStatus, TradeStatusDefinition>;
  trainedViaPlaceholder: string;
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
