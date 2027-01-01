import { GLOBAL_LOCATIONS } from '../../data/locations';
import type { CountryPack } from './types';

/**
 * United Kingdom pack — SKELETON, not launched.
 * Real values where safe (GBP, CSCS/ECS/JIB/Gas Safe names, regions, en-GB).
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
  credentials: [
    { id: 'site_safety', label: 'CSCS card', shortLabel: 'CSCS', description: 'CSCS Card (Site Safety)', category: 'site_safety', appliesToAllTrades: true, hasExpiry: true, legacyValue: 'CSCS' },
    { id: 'manual_handling', label: 'Manual Handling', shortLabel: 'Manual Handling', description: 'Manual Handling certificate', category: 'site_safety', appliesToAllTrades: true, hasExpiry: true, legacyValue: 'Manual Handling' },
    { id: 'industry_body', label: 'Construction Industry Training Board (CITB)', shortLabel: 'CITB', description: 'CITB Registered', category: 'general', appliesToAllTrades: true, legacyValue: 'CITB Registered' },
    { id: 'apprenticeship_authority', label: 'Institute for Apprenticeships (IfATE)', shortLabel: 'IfATE', description: 'Registered apprentice (IfATE standard)', category: 'general', appliesToAllTrades: true },
    { id: 'electrical_registration', label: 'ECS / JIB card', shortLabel: 'ECS/JIB', description: 'Electrotechnical Certification Scheme', category: 'trade_registration', trades: ['Electrician','Electrical Instrumentation','Instrumentation'], hasExpiry: true },
    { id: 'gas_registration', label: 'Gas Safe Register', shortLabel: 'Gas Safe', description: 'Gas Safe registered engineer', category: 'trade_registration', trades: ['Plumber','Plumbing','Heating Engineer','Pipefitting'], hasExpiry: true },
    { id: 'f_gas', label: 'F-Gas', shortLabel: 'F-Gas', description: 'F-Gas refrigerant handling certification', category: 'trade_registration', trades: ['HVAC & Refrigeration','Refrigeration & Air Conditioning','Heating Engineer','Plumber'], hasExpiry: true },
    { id: 'cscs_plant', label: 'CPCS / NPORS Plant', shortLabel: 'CPCS/NPORS', description: 'Plant operator card (CPCS or NPORS)', category: 'plant_access', trades: ['Groundworker','Groundworks','Plant Operator','General Operative','Scaffolder'], hasExpiry: true },
    { id: 'cscs_scaffolding', label: 'CISRS Scaffolding', shortLabel: 'CISRS', description: 'CISRS scaffolder card', category: 'plant_access', trades: ['Scaffolder','Scaffolding','Roofer'], hasExpiry: true },
    { id: 'cscs_roofing', label: 'CSCS Roofing', shortLabel: 'CSCS Roofing', description: 'CSCS roofing card', category: 'plant_access', trades: ['Roofer','Roofing & Cladding','Carpenter & Joiner'], hasExpiry: true },
    { id: 'ipaf', label: 'IPAF / MEWP', shortLabel: 'IPAF', description: 'IPAF powered access (MEWP) licence', category: 'plant_access', appliesToAllTrades: true, hasExpiry: true, legacyValue: 'IPAF' },
    { id: 'abrasive_wheels', label: 'Abrasive Wheels', shortLabel: 'Abrasive Wheels', description: 'Abrasive wheels training', category: 'site_safety', appliesToAllTrades: true, hasExpiry: true, legacyValue: 'Abrasive Wheels' },
    { id: 'confined_space', label: 'Confined Space', shortLabel: 'Confined Space', description: 'Confined space entry training', category: 'site_safety', appliesToAllTrades: true, hasExpiry: true },
    { id: 'working_at_height', label: 'Working at Height', shortLabel: 'Working at Height', description: 'Working at height training', category: 'site_safety', appliesToAllTrades: true, hasExpiry: true },
    { id: 'first_aid', label: 'First Aid', shortLabel: 'First Aid', description: 'First aid at work', category: 'general', appliesToAllTrades: true, hasExpiry: true },
    { id: 'driving_licence', label: 'Driving Licence', shortLabel: 'Driving Licence', description: 'Full driving licence (note category on your CV)', category: 'general', appliesToAllTrades: true, hasExpiry: true },
  ],
  apprenticeStages: [1,2,3,4].map((y) => ({ value: y, label: `Year ${y}` })),
  apprenticeStageLabel: 'Apprenticeship year',
  tradeStatuses: {
    apprentice: { label: 'Apprentice', shortLabel: 'Apprentice', description: 'Currently training as an apprentice' },
    qualified_tradesperson: { label: 'Qualified tradesperson', shortLabel: 'Qualified', description: 'Qualified in my trade' },
    experienced_tradesperson: { label: 'Experienced tradesperson', shortLabel: 'Experienced', description: 'Experienced in my trade' },
    self_taught_handyman: { label: 'Self-taught / handyman', shortLabel: 'Self-taught', description: 'Learned on the job, from family, or by doing' },
    labourer_general_operative: { label: 'Labourer / general operative', shortLabel: 'Labourer', description: 'Site labouring and general operative work' },
    retired_tradesperson: { label: 'Retired tradesperson', shortLabel: 'Retired', description: 'Retired from the tools, still part of the trade community' },
    employer_business: { label: 'Employer / business', shortLabel: 'Employer', description: 'Hiring, contracting, supplying or running a trade business' },
  },
  trainedViaPlaceholder: 'e.g. apprenticeship, employer-trained, self-taught, family trade',
  trades: ['Electrician','Plumber','Carpenter & Joiner','Bricklayer','Plasterer','Painter & Decorator','Roofer','Scaffolder','Heating Engineer','Groundworker','Plant Operator','Welder & Fabricator','Tiler','Floor Layer','Landscaper','General Operative','Glazier','General Contractor'],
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
