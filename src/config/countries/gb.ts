import { GLOBAL_LOCATIONS } from '../../data/locations';
import type { CountryPack } from './types';

/**
 * United Kingdom pack — SKELETON, not launched.
 * Real values where safe (GBP, CSCS/ECS/JIB names, regions, en-GB).
 * Feature-flagged off by default: `launched: false` keeps GB out of
 * registration/onboarding country pickers until launch work is done
 * (Stripe GBP catalogue, legal review, credential verification routes).
 */
export const GB_PACK: CountryPack = {
  code: 'GB',
  name: 'United Kingdom',
  adjective: 'UK',
  launched: false,
  locale: 'en-GB',
  currency: { code: 'GBP', symbol: '£' },
  distanceUnit: 'mi',
  phone: { callingCode: '+44', example: '07700 900123', pattern: /^(?:\+44|0)7\d{9}$/, trunkPrefix: '0' },
  regionLabel: 'County / region',
  regionPrefix: '',
  allRegionsLabel: 'All UK regions',
  locations: GLOBAL_LOCATIONS.filter((l) => l.countryCode === 'GB'),
  credentials: {
    site_safety: { id: 'site_safety', label: 'CSCS card', shortLabel: 'CSCS', description: 'CSCS Card (Site Safety)', legacyValue: 'CSCS' },
    industry_body: { id: 'industry_body', label: 'Construction Industry Training Board (CITB)', shortLabel: 'CITB', description: 'CITB Registered', legacyValue: 'CITB Registered' },
    apprenticeship_authority: { id: 'apprenticeship_authority', label: 'Institute for Apprenticeships (IfATE)', shortLabel: 'IfATE', description: 'Apprenticeship logbook / EPA' },
    electrical_registration: { id: 'electrical_registration', label: 'ECS / JIB card', shortLabel: 'ECS/JIB', description: 'Electrotechnical Certification Scheme' },
    manual_handling: { id: 'manual_handling', label: 'Manual Handling', shortLabel: 'Manual Handling', description: 'Manual Handling certificate', legacyValue: 'Manual Handling' },
  },
  defaultCertifications: ['CSCS', 'Manual Handling', 'Abrasive Wheels', 'IPAF'],
  apprenticeStages: [1,2,3,4].map((y) => ({ value: y, label: `Year ${y}` })),
  apprenticeStageLabel: 'Apprenticeship year',
  logbookLabel: 'Apprenticeship Logbook',
  trades: ['Electrician','Plumber','Carpenter & Joiner','Bricklayer','Plasterer','Painter & Decorator','Roofer','Scaffolder','Heating Engineer','Groundworker','Plant Operator','Welder & Fabricator','General Contractor'],
  legal: {
    privacyLaw: 'UK GDPR and the Data Protection Act 2018',
    regulator: 'Information Commissioner’s Office (ICO)',
    privacyHook: 'Your data is processed under UK GDPR; you may complain to the Information Commissioner’s Office (ICO).',
  },
  copy: {
    community: 'UK Trades Community & Site Feed',
    acrossCountry: 'across the UK',
    nationalRadius: 'All UK Radius',
    allCountry: 'All UK',
    trainingAuthorityFunded: 'Free / Government Funded',
  },
};
