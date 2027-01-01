import { GENERATION_APPRENTICESHIP_SECTORS } from '../../types';
import { IRISH_LOCATIONS } from '../../data/locations';
import type { CountryPack } from './types';

export const IE_PACK: CountryPack = {
  code: 'IE',
  name: 'Ireland',
  adjective: 'Irish',
  launched: true,
  locale: 'en-IE',
  currency: { code: 'EUR', symbol: '€' },
  distanceUnit: 'km',
  phone: { callingCode: '+353', example: '087 123 4567', pattern: /^(?:\+353|0)8[3-9]\d{7}$/, trunkPrefix: '0' },
  regionLabel: 'County',
  regionPrefix: 'Co. ',
  allRegionsLabel: 'All 32 Irish Counties',
  locations: IRISH_LOCATIONS,
  credentials: {
    site_safety: { id: 'site_safety', label: 'Safe Pass', shortLabel: 'Safe Pass', description: 'Safe Pass Card (Site Safety)', legacyValue: 'Safe Pass' },
    industry_body: { id: 'industry_body', label: 'Construction Industry Federation (CIF)', shortLabel: 'CIF', description: 'CIF Registered', legacyValue: 'CIF Registered' },
    apprenticeship_authority: { id: 'apprenticeship_authority', label: 'SOLAS', shortLabel: 'SOLAS', description: 'SOLAS apprenticeship logbook' },
    electrical_registration: { id: 'electrical_registration', label: 'RECI / Safe Electric', shortLabel: 'RECI', description: 'Registered Electrical Contractor' },
    manual_handling: { id: 'manual_handling', label: 'Manual Handling', shortLabel: 'Manual Handling', description: 'Manual Handling certificate', legacyValue: 'Manual Handling' },
  },
  defaultCertifications: ['Safe Pass', 'Manual Handling', 'Abrasive Wheels', 'MEWP IPAF'],
  apprenticeStages: [1,2,3,4,5,6,7].map((p) => ({ value: p, label: `Phase ${p}` })),
  apprenticeStageLabel: 'Apprentice phase',
  logbookLabel: 'SOLAS Logbook',
  trades: GENERATION_APPRENTICESHIP_SECTORS.flatMap((s) => s.trades),
  legal: {
    privacyLaw: 'GDPR and the Data Protection Act 2018',
    regulator: 'Data Protection Commission',
    privacyHook: 'Your data is processed under GDPR; you may complain to the Data Protection Commission.',
  },
  copy: {
    community: 'Irish Trades Community & Site Feed',
    acrossCountry: 'across Ireland',
    nationalRadius: 'All Ireland Radius',
    allCountry: 'All Ireland',
    trainingAuthorityFunded: 'Free / State Funded (SOLAS)',
  },
};
