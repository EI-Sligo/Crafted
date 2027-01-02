export type TradeType =
  // Architecture & Construction
  | 'Carpentry & Joinery'
  | 'Plumbing'
  | 'Brick & Stonelaying'
  | 'Plastering & Drylining'
  | 'Painting & Decorating'
  | 'Stonecutting & Stonemasonry'
  | 'Roofing & Cladding'
  | 'Scaffolding'
  | 'Wood Manufacturing & Finishing'
  | 'Civil Engineering'
  | 'Geo-drilling'
  | 'Tiling'
  | 'Flooring'
  | 'Groundworks'
  | 'Landscaping'
  | 'General Operative'
  | 'Glazing'
  | 'Insulation & Retrofit'
  // Electrical & Engineering
  | 'Electrician'
  | 'Electrical Instrumentation'
  | 'Industrial Electrical'
  | 'Instrumentation'
  | 'Electronic Security Systems'
  | 'Refrigeration & Air Conditioning'
  | 'Mechanical Automation and Maintenance Fitting (MAMF)'
  | 'Metal Fabrication & Welding'
  | 'Toolmaking'
  | 'Pipefitting'
  | 'Engineering Services Maintenance'
  | 'OEM Engineering'
  | 'Manufacturing Engineering'
  | 'Polymer Processing'
  // Motor & Heavy Plant
  | 'Motor Mechanics'
  | 'Heavy Vehicle Mechanics'
  | 'Vehicle Body Repairs'
  | 'Agricultural Mechanics'
  | 'Construction Plant Fitting'
  // Logistics, Utilities & Tech
  | 'Logistics Associate'
  | 'Network Engineer'
  | 'Cybersecurity'
  | 'Telecommunications Field Technician'
  | 'Arboriculture'
  | 'Butchery'
  | 'Chef de Partie'
  | 'Hairdressing'
  // Backward compatibility aliases
  | 'Plumber'
  | 'HVAC & Refrigeration'
  | 'Bricklayer & Mason'
  | 'Welder & Fabricator'
  | 'Plasterer & Dryliner'
  | 'Roofer'
  | 'Painter & Decorator'
  | 'Carpenter'
  | 'Apprentice (Phase 1-3)'
  | 'Apprentice (Phase 4-7)'
  | 'General Contractor';

export interface TradeSector {
  sector: string;
  trades: TradeType[];
}

export const GENERATION_APPRENTICESHIP_SECTORS: TradeSector[] = [
  {
    sector: 'Architecture & Construction',
    trades: [
      'Carpentry & Joinery',
      'Plumbing',
      'Brick & Stonelaying',
      'Plastering & Drylining',
      'Painting & Decorating',
      'Stonecutting & Stonemasonry',
      'Roofing & Cladding',
      'Scaffolding',
      'Wood Manufacturing & Finishing',
      'Civil Engineering',
      'Geo-drilling',
      'Tiling',
      'Flooring',
      'Groundworks',
      'Landscaping',
      'General Operative',
      'Glazing',
      'Insulation & Retrofit',
    ],
  },
  {
    sector: 'Electrical & Engineering',
    trades: [
      'Electrician',
      'Electrical Instrumentation',
      'Industrial Electrical',
      'Instrumentation',
      'Electronic Security Systems',
      'Refrigeration & Air Conditioning',
      'Mechanical Automation and Maintenance Fitting (MAMF)',
      'Metal Fabrication & Welding',
      'Toolmaking',
      'Pipefitting',
      'Engineering Services Maintenance',
      'OEM Engineering',
      'Manufacturing Engineering',
      'Polymer Processing',
    ],
  },
  {
    sector: 'Motor & Heavy Plant',
    trades: [
      'Motor Mechanics',
      'Heavy Vehicle Mechanics',
      'Vehicle Body Repairs',
      'Agricultural Mechanics',
      'Construction Plant Fitting',
    ],
  },
  {
    sector: 'Logistics, Utilities & Tech',
    trades: [
      'Logistics Associate',
      'Network Engineer',
      'Cybersecurity',
      'Telecommunications Field Technician',
      'Arboriculture',
    ],
  },
  {
    sector: 'Apprentice Phases & Contracting',
    trades: [
      'Apprentice (Phase 1-3)',
      'Apprentice (Phase 4-7)',
      'General Contractor',
    ],
  },
];

export interface GeoLocation {
  county: string;
  town: string;
  country?: string;
  countryCode?: string;
  latitude: number;
  longitude: number;
}

export interface SkillEndorsement {
  skill: string;
  endorserUserIds: string[];
}

export type AvailabilityStatus = 'looking_for_work' | 'available_for_nixers' | 'not_available' | 'not_specified';

export interface ContactPreferences {
  /** Allow other users to start a Crafted message thread. */
  allowMessages: boolean;
  /** Phone/email are private by default and only shown publicly when opted in. */
  showPhone: boolean;
  showEmail: boolean;
}

/**
 * Self-declared trade status. This describes how someone works/trained; it
 * is not a verification badge and never gates core Crafted features.
 * Formal tickets live separately in credentialRecords and are optional.
 */
export type TradeStatus =
  | 'apprentice'
  | 'qualified_tradesperson'
  | 'experienced_tradesperson'
  | 'self_taught_handyman'
  | 'labourer_general_operative'
  | 'retired_tradesperson'
  | 'employer_business';

export const TRADE_STATUSES: TradeStatus[] = [
  'apprentice',
  'qualified_tradesperson',
  'experienced_tradesperson',
  'self_taught_handyman',
  'labourer_general_operative',
  'retired_tradesperson',
  'employer_business',
];

export interface ProfileTestimonial {
  id: string;
  /** Person giving the reference/testimonial (self-declared, not verified). */
  name: string;
  /** e.g. "Homeowner, Sligo", "Site manager", "Repeat customer". */
  context?: string;
  quote: string;
}

export interface CredentialRecord {
  /** Catalogue id from the country pack, or 'custom' for free-text tickets. */
  credentialId: string;
  /** Display label snapshot (required for custom credentials). */
  label?: string;
  expiryDate?: string;
  issuedDate?: string;
  /** Self-declared unless a future verification flow sets this server-side. */
  verified?: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  handle: string;
  trade: TradeType;
  /** Inclusive self-declared status; legacy fields below stay in sync. */
  tradeStatus?: TradeStatus;
  /** Optional free text, e.g. SOLAS, employer-trained, self-taught, family trade. */
  trainedVia?: string;
  testimonials?: ProfileTestimonial[];
  isApprentice?: boolean;
  apprenticePhase?: number; // 1 to 7
  solasId?: string;
  hasSafePass: boolean;
  safePassExpiry?: string;
  hasCifBadge: boolean;
  phone: string;
  email: string;
  avatar: string;
  bio: string;
  location: GeoLocation;
  yearsExperience: number;
  premiumTier?: 'none' | 'apprentice_sponsor' | 'master_contractor';
  followingUserIds: string[];
  followersCount: number;
  portfolio: PortfolioProject[];
  workHistory: WorkHistoryItem[];
  savedPosts?: string[];
  accountType?: 'personal' | 'business' | 'training_provider' | 'supplier' | 'homeowner';
  userType?: 'apprentice' | 'tradesperson' | 'employer' | 'homeowner';
  onboardingCompletedAt?: string;
  /** ISO country pack code; existing users default to 'IE'. */
  countryCode?: 'IE' | 'GB';
  businessCategory?: 'contractor_employer' | 'tool_manufacturer' | 'material_supplier' | 'supplier' | 'manufacturer' | 'wholesaler';
  supplierType?: 'supplier' | 'manufacturer' | 'wholesaler';
  supplierStatus?: 'none' | 'pending_verification' | 'verified' | 'rejected';
  companyName?: string; website?: string; supplierCategories?: string[]; brands?: string[];
  branches?: { town: string; county?: string; address?: string }[]; openingHours?: string;
  supplierContactEmail?: string; supplierContactPhone?: string;
  businessTier?: 'standard' | 'employer_pro' | 'manufacturer_showcase';
  searchPriorityUntil?: string;
  trainingProviderCategory?: 'government_nonprofit' | 'etb' | 'technological_university' | 'private_provider';
  /** Training-provider subscription, set only by the Stripe webhook. */
  providerPlan?: 'none' | 'provider_public' | 'provider_private';
  /**
   * Provider identity verification. Self-declared state/ETB/TU providers
   * start 'pending_verification'; 'verified' is set manually server-side
   * only — never claim it client-side.
   */
  providerStatus?: 'none' | 'pending_verification' | 'verified';
  providerExpiresAt?: string;
  certifications?: string[];
  cvLink?: string;
  skills?: SkillEndorsement[];
  // CV / portfolio (all trades; replaces the old apprentice logbook)
  headline?: string;
  secondaryTrades?: TradeType[];
  availability?: AvailabilityStatus;
  contactPreferences?: ContactPreferences;
  cvSkills?: string[];
  credentialRecords?: CredentialRecord[];
  apprenticeEmployer?: string;
  apprenticeHours?: number;
  /** Server-set admin flag (never client-writable); gates the /admin link. */
  is_admin?: boolean;
  /** Server-set suspension flag. */
  is_suspended?: boolean;
}

export type CourseCategory =
  | 'Apprenticeship Off-the-Job'
  | 'Safe Pass / CSCS'
  | 'Up-skilling & Certification'
  | 'Electrical & Instrumentation'
  | 'Plumbing & Heating'
  | 'Carpentry & Joinery'
  | 'Brick & Stonelaying'
  | 'Plastering & Drylining'
  | 'Painting & Decorating'
  | 'Roofing & Cladding'
  | 'Tiling & Flooring'
  | 'Groundworks & Plant'
  | 'F-Gas & HVAC'
  | 'Welding & Fabrication'
  | 'Motor & Heavy Plant'
  | 'Management & Safety';

export const COURSE_CATEGORIES: CourseCategory[] = [
  'Apprenticeship Off-the-Job',
  'Safe Pass / CSCS',
  'Up-skilling & Certification',
  'Electrical & Instrumentation',
  'Plumbing & Heating',
  'Carpentry & Joinery',
  'Brick & Stonelaying',
  'Plastering & Drylining',
  'Painting & Decorating',
  'Roofing & Cladding',
  'Tiling & Flooring',
  'Groundworks & Plant',
  'F-Gas & HVAC',
  'Welding & Fabrication',
  'Motor & Heavy Plant',
  'Management & Safety',
];

export type CourseFundingType = 'free' | 'part_funded' | 'paid';

export interface CourseListing {
  id: string;
  providerId: string;
  providerName: string;
  providerAvatar: string;
  providerType: string;
  title: string;
  category: CourseCategory;
  description: string;
  durationText: string;
  costText: string;
  costAmount: number;
  location: GeoLocation;
  startDate: string;
  applicationUrl?: string;
  contactEmail: string;
  contactPhone: string;
  isFree: boolean;
  /** Free / part-funded (learner pays costAmount) / paid in full by learner. */
  fundingType?: CourseFundingType;
  isOnline?: boolean;
  createdAt: string;
}

export interface PortfolioProject {
  id: string;
  title: string;
  trade: string;
  completionDate: string;
  description: string;
  location: string;
  images: string[];
}

export interface WorkHistoryItem {
  id: string;
  role: string;
  company: string;
  period: string;
  location: string;
  summary: string;
}

export interface PostComment {
  id: string;
  postId: string;
  userId: string;
  userName: string;
  userAvatar: string;
  userTrade: TradeType;
  text: string;
  createdAt: string;
}

export interface Post {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  userAvatar: string;
  userTrade: TradeType;
  userHasSafePass: boolean;
  userApprenticePhase?: number;
  userLevel?: string;
  hasSafePass?: boolean;
  userPhase?: number;
  content: string;
  tradeTag: TradeType;
  location: GeoLocation;
  mediaType?: 'image' | 'video' | 'none';
  mediaUrls: string[];
  videoDurationSeconds?: number;
  likes: number;
  likesCount?: number;
  isLiked?: boolean;
  likedByCurrentUser?: boolean;
  viewsCount?: number;
  commentsCount: number;
  createdAt: string;
}

export interface MarketplaceItem {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerAvatar: string;
  sellerTrade: TradeType;
  sellerPhone: string;
  title: string;
  description: string;
  price: number;
  category: 'Tools' | 'Power Tools' | 'Vans & Vehicles' | 'Materials' | 'Safety Gear' | 'Plant & Machinery';
  condition: 'Brand New' | 'Like New' | 'Good Working Order' | 'Needs Service';
  location: GeoLocation;
  images: string[];
  tier: 'standard' | 'boosted' | 'premium';
  isBoosted: boolean;
  boostExpiresAt?: string;
  createdAt: string;
  isSold?: boolean;
  /** draft = created, awaiting Stripe payment; active = paid & public. */
  status?: 'draft' | 'active';
}

export type JobType =
  | 'Apprentice'
  | 'Qualified Hire'
  | 'Experienced Hire'
  | 'Labourer / General Operative'
  | 'Subcontract';

export const JOB_TYPES: JobType[] = [
  'Apprentice',
  'Qualified Hire',
  'Experienced Hire',
  'Labourer / General Operative',
  'Subcontract',
];
export type RateType = 'hourly' | 'daily' | 'piece-rate' | 'salary';

export interface JobListing {
  id: string;
  employerId: string;
  employerName: string;
  employerAvatar: string;
  employerTrade: TradeType;
  employerCompany: string;
  hasSafePassRequired: boolean;
  /** Credential catalogue ids required for this job (includes 'site_safety' when hasSafePassRequired). */
  requiredCredentialIds?: string[];
  title: string;
  jobType: JobType;
  trade: TradeType;
  targetApprenticePhase?: string; // e.g. "Phase 1-3", "Phase 4-7", "Any Phase"
  description: string;
  location: GeoLocation;
  rateText: string;
  rateType: RateType;
  rateAmount: number;
  duration?: string; // e.g. "Immediate - 6 Months", "Permanent", "2 Weeks Subcontract"
  tier: 'basic' | 'priority' | 'contractor_pro';
  isFeatured: boolean;
  createdAt: string;
  applicationsCount: number;
  /** draft = created, awaiting Stripe payment; active = paid & public. */
  status?: 'draft' | 'active';
}

export interface CustomUserGroup {
  id: string;
  creatorId: string;
  name: string; // e.g., "Intel Leixlip Fab 34 Site Crew", "Ballycoolin Subbies"
  description?: string;
  memberUserIds: string[];
  createdAt: string;
}

export interface StolenGearAlert {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterPhone: string;
  reporterTrade: TradeType;
  itemTitle: string;
  category: 'Power Tools' | 'Hand Tools' | 'Van Break-in' | 'Testing Equipment' | 'Machinery';
  serialNumbers: string;
  distinguishingMarks: string;
  theftLocation: GeoLocation;
  stolenDate: string;
  stolenTime: string;
  rewardOffered?: string;
  images: string[];
  tier: 'local' | 'regional' | 'national';
  urgency: 'CRITICAL' | 'HIGH';
  status: 'ACTIVE_ALERT' | 'RECOVERED';
  sightingsCount: number;
  notifiedCount?: number;
}

export interface AppNotification {
  id: string; type: string; title: string; body: string;
  linkType?: string; linkId?: string; isRead: boolean; createdAt: string;
}

export interface StolenSighting {
  id: string; alertId: string; reporterId: string; reporterName?: string;
  locationTown: string; locationText: string; details: string;
  contactPhone: string; shareContact: boolean; createdAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
  isRead: boolean;
  attachedItemId?: string;
  attachedItemTitle?: string;
  attachedJobId?: string;
  attachedJobTitle?: string;
  editedAt?: string;
  deletedAt?: string;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  participantNames: { [id: string]: string };
  participantAvatars: { [id: string]: string };
  participantTrades: { [id: string]: TradeType };
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  contextTag?: string; // e.g., "Makita 18V Combi Drill" or "Subcontract 1st Fix"
  contextType?: 'marketplace' | 'job' | 'group' | 'general';
  groupId?: string;
}

export interface PricingTier {
  id: string;
  name: string;
  priceEuros: number;
  durationText: string;
  features: string[];
  isPopular?: boolean;
}

export const STOLEN_GEAR_TIERS: PricingTier[] = [
  {
    id: 'stolen_tier_1',
    name: 'Local Radar (50km) — Free',
    priceEuros: 0,
    durationText: '48 Hours Broadcast',
    features: ['Alert shown to users within 50km', 'Free — safety first'],
  },
  {
    id: 'stolen_tier_2',
    name: 'Regional Alert (150km)',
    priceEuros: 4.99,
    durationText: '5 Days Active',
    isPopular: true,
    features: ['Alert shown to users within 150km', 'Red alert banner in the app'],
  },
  {
    id: 'stolen_tier_3',
    name: 'National Red Alert',
    priceEuros: 9.99,
    durationText: '14 Days Active',
    features: ['Alert shown to users nationwide', 'Red alert banner in the app'],
  },
];

export const JOB_POSTING_TIERS: PricingTier[] = [
  {
    id: 'job_tier_1',
    name: 'Basic Job Listing',
    priceEuros: 4.99,
    durationText: '14 days',
    features: ['Your job is listed on the jobs board.', 'Candidates can message you in the app.'],
  },
  {
    id: 'job_tier_2',
    name: 'Priority Trade Hiring',
    priceEuros: 9.99,
    durationText: '30 days',
    isPopular: true,
    features: ['A featured badge is shown on your job listing.', 'Listed ahead of basic job listings.', 'Candidates can message you in the app.'],
  },
  {
    id: 'job_tier_3',
    name: 'Contractor Pro Blast',
    priceEuros: 19.99,
    durationText: '60 days',
    features: ['Top placement on the jobs board.', 'A featured badge is shown on your job listing.', 'Candidates can message you in the app.'],
  },
];

export const BUSINESS_PROFILE_TIERS: PricingTier[] = [
  {
    id: 'bus_tier_1',
    name: 'Standard Business Profile',
    priceEuros: 0.00,
    durationText: 'Free Forever',
    features: ['Basic company directory listing', 'Direct messaging with trade users', 'Standard marketplace & job posts'],
  },
  {
    id: 'bus_tier_2',
    name: 'Employer Pro Subscription',
    priceEuros: 29.99,
    durationText: 'Monthly Subscription',
    isPopular: true,
    features: ['Employer Pro business status', 'Post job listings (per-listing fee applies)', 'Message candidates directly in the app'],
  },
  {
    id: 'bus_tier_3',
    name: 'Tool & Material Manufacturer Showcase',
    priceEuros: 49.99,
    durationText: 'Monthly Subscription',
    features: ['Manufacturer Showcase business status', 'Business profile for your brand', 'Run feed ads (paid per campaign)'],
  },
];

export const CLASSIFIEDS_TIERS: PricingTier[] = [
  {
    id: 'class_tier_1',
    name: 'Standard Classified',
    priceEuros: 0.99,
    durationText: '30 days',
    features: ['Your listing appears in Classifieds.', 'Buyers can message you in the app.', 'Includes a photo gallery.'],
  },
  {
    id: 'class_tier_2',
    name: 'Boosted Classified',
    priceEuros: 2.99,
    durationText: '7 days pinned',
    isPopular: true,
    features: ['Pinned above standard listings.', 'A featured badge is shown on your listing.', 'Buyers can message you in the app.'],
  },
  {
    id: 'class_tier_3',
    name: 'Premium Showcase Classified',
    priceEuros: 4.99,
    durationText: '14 days pinned',
    features: ['Top-of-category placement for bigger items.', 'A featured badge is shown on your listing.', 'Buyers can message you in the app.'],
  },
];

export const AD_TIERS: PricingTier[] = [
  {
    id: 'ad_tier_1',
    name: 'Standard Feed Ad',
    priceEuros: 19.99,
    durationText: '7 days',
    features: ['Your sponsored ad is shown in the trade feed.', 'Includes a headline, text, image and link.', 'Clearly labelled as sponsored.'],
    isPopular: true,
  },
  {
    id: 'ad_tier_2',
    name: 'Featured Feed Ad',
    priceEuros: 49.99,
    durationText: '30 days',
    features: ['Your sponsored ad is shown in the trade feed.', 'Priority placement above standard ads.', 'Includes a headline, text, image and link.', 'Clearly labelled as sponsored.'],
  },
];

