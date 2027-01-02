import { supabase, isSupabaseConfigured } from './supabaseClient';
import {
  UserProfile,
  Post,
  PostComment,
  MarketplaceItem,
  JobListing,
  StolenGearAlert,
  Conversation,
  ChatMessage,
  AppNotification,
  StolenSighting,
  PricingTier,
  CourseListing,
  GeoLocation,
} from '../types';
import { storageService } from './storage';
import { uploadImageFile, isDataUrl } from './mediaUpload';
import {
  Page,
  PageParams,
  DEFAULT_PAGE_SIZE,
  MESSAGES_PAGE_SIZE,
  normalizePageParams,
  makePage,
  slicePage,
  sliceLatestPage,
  assertNoDataUrl,
  stripDataUrls,
} from '../utils/pagination';

export type { Page, PageParams };

/**
 * Explicit column lists for list queries (never `select *`): base64 media
 * historically lived in rows, so pulling every column on every list load
 * was the main egress risk. Only columns in SUPABASE_SCHEMA.md are listed;
 * optional post-migration columns are attempted first where noted and
 * retried without on pre-migration databases.
 */
const PROFILE_COLUMNS =
  'id,name,handle,trade,account_type,business_category,business_tier,supplier_type,supplier_status,company_name,website,supplier_categories,brands,branches,opening_hours,supplier_contact_email,supplier_contact_phone,has_safe_pass,safe_pass_expiry,is_apprentice,apprentice_phase,years_experience,avatar_url,bio,town,county,country,country_code,latitude,longitude,has_cif_badge,premium_tier,followers_count,following_user_ids,portfolio,work_history,skills,is_verified,created_at';
const PROFILE_CV_COLUMNS =
  'headline,secondary_trades,availability,contact_preferences,cv_skills,credential_records,apprentice_employer,apprentice_hours,cv_link,trade_status,trained_via,testimonials';
const POST_COLUMNS =
  'id,user_id,content,trade_tag,media_type,media_urls,video_duration_seconds,likes_count,views_count,comments_count,town,county,latitude,longitude,created_at';
const JOB_COLUMNS =
  'id,employer_id,title,job_type,trade,target_apprentice_phase,description,rate_text,rate_type,rate_amount,duration,has_safe_pass_required,town,county,latitude,longitude,tier,is_featured,applications_count,created_at';
const MARKETPLACE_COLUMNS =
  'id,seller_id,title,category,price_euros,description,condition,images,town,county,latitude,longitude,tier,is_boosted,boost_expires_at,created_at';
const COURSE_COLUMNS =
  'id,provider_id,provider_name,provider_avatar,provider_type,title,category,description,duration_text,cost_text,cost_amount,town,county,latitude,longitude,start_date,contact_email,contact_phone,is_free,created_at';
// §16 courses-funding columns; attempted first, retried without pre-migration.
const COURSE_COLUMNS_V2 = `${COURSE_COLUMNS},funding_type,is_online,enrol_url`;
const STOLEN_COLUMNS =
  'id,reporter_id,reporter_phone,reporter_trade,item_title,item_description,serial_numbers,distinguishing_marks,theft_location_town,theft_location_county,county,latitude,longitude,date_stolen,images,tier,urgency,status,sightings_count,notified_count,created_at';
const MESSAGE_COLUMNS =
  'id,conversation_id,sender_id,recipient_id,text,attached_tool_name,attached_job_title,created_at,edited_at,deleted_at';

function isLiveMode(): boolean {
  return storageService.getAppMode() === 'live';
}

const DUBLIN_LAT = 53.3498;
const DUBLIN_LNG = -6.2603;

/**
 * Resolve a row location defensively. Early signups stored the Dublin
 * default coordinates alongside a non-Dublin town (the auth trigger never
 * received latitude/longitude), which made e.g. a Sligo Town job read
 * "178 km away" for a Sligo user. When the town is known and the stored
 * coordinates are exactly the Dublin default, use the town's coordinates.
 */
function locationFromRow(row: any, townKey = 'town', countyKey = 'county') {
  const town = row?.[townKey] || 'Dublin City';
  const county = row?.[countyKey] || 'Dublin';
  let latitude = Number(row?.latitude) || DUBLIN_LAT;
  let longitude = Number(row?.longitude) || DUBLIN_LNG;
  if (latitude === DUBLIN_LAT && longitude === DUBLIN_LNG && town !== 'Dublin City') {
    const known = IRISH_LOCATIONS.find((l) => l.town === town);
    if (known) { latitude = known.latitude; longitude = known.longitude; }
  }
  return { town, county, latitude, longitude };
}

const asStringArray = (v: any): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const asObjectArray = (v: any): any[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
/** Skills may be stored as plain strings or endorsement objects. */
const normalizeSkills = (v: any) =>
  (Array.isArray(v) ? v : [])
    .map((x: any) =>
      typeof x === 'string'
        ? { skill: x, endorserUserIds: [] as string[] }
        : x && typeof x === 'object' && typeof x.skill === 'string'
          ? { skill: x.skill, endorserUserIds: asStringArray(x.endorserUserIds) }
          : null
    )
    .filter(Boolean) as { skill: string; endorserUserIds: string[] }[];

/**
 * Live guard: embedded base64 media must never reach a database row.
 * Throws a clear error so the caller can surface it; demo is untouched.
 */
function assertLiveNoDataUrl(value: unknown, field: string): void {
  assertNoDataUrl(value, field, { allowDataUrls: !isLiveMode() });
}

/** App stolen tiers vs the DB check constraint (local/county/nationwide). */
function stolenTierToDb(tier?: string): string {
  if (tier === 'regional') return 'county';
  if (tier === 'national') return 'nationwide';
  return tier || 'local';
}
function stolenTierFromDb(tier?: string): StolenGearAlert['tier'] {
  if (tier === 'county') return 'regional';
  if (tier === 'nationwide') return 'national';
  return (tier as StolenGearAlert['tier']) || 'local';
}

import { deriveTradeStatus, isTradeStatus, legacyUserTypeForStatus } from '../utils/tradeStatus';
import { IRISH_LOCATIONS } from '../data/locations';
import { buildMarketplaceEditRow } from '../utils/editPayloads';
import { tempDuplicatesOf } from '../utils/dedupe';

/**
 * Helper to resolve the active authenticated Supabase user UUID,
 * falling back to the provided ID if offline or in local demo mode.
 */
async function resolveAuthUserId(fallbackId?: string): Promise<string> {
  if (isSupabaseConfigured()) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData?.user?.id) {
        return authData.user.id;
      }
    } catch (e) {
      console.warn('[Supabase] Auth session check warning:', e);
    }
  }
  return fallbackId || storageService.getCurrentUser()?.id || '';
}

/**
 * Supabase Data Mapper: converts snake_case database rows to TypeScript application models.
 */
export const supabaseMappers = {
  profileFromRow(row: any): UserProfile {
    const tradeStatus = isTradeStatus(row.trade_status)
      ? row.trade_status
      : deriveTradeStatus({
          accountType: row.supplier_type ? 'supplier' : row.training_provider_category ? 'training_provider' : row.account_type === 'homeowner' ? 'homeowner' : row.account_type === 'business' ? 'business' : 'personal',
          businessCategory: row.business_category || undefined,
          trade: row.trade,
          isApprentice: Boolean(row.is_apprentice),
          apprenticePhase: row.apprentice_phase ? parseInt(String(row.apprentice_phase).replace(/\D/g, ''), 10) || undefined : undefined,
          solasId: row.solas_id || undefined,
          yearsExperience: row.years_experience || 0,
          credentialRecords: Array.isArray(row.credential_records) ? row.credential_records : [],
          certifications: Array.isArray(row.certifications) ? row.certifications : [],
        });
    return {
      id: row.id,
      name: row.name || 'Tradesperson',
      handle: row.handle || '',
      trade: row.trade || 'General Contractor',
      accountType: row.supplier_type ? 'supplier' : row.training_provider_category ? 'training_provider' : row.account_type === 'homeowner' ? 'homeowner' : row.account_type === 'business' ? 'business' : 'personal',
      businessCategory: row.business_category || undefined,
      trainingProviderCategory: row.training_provider_category || undefined,
      providerPlan: row.provider_plan || 'none',
      providerStatus: row.provider_status || 'none',
      providerExpiresAt: row.provider_expires_at || undefined,
      businessTier: row.business_tier || 'standard',
      supplierType: row.supplier_type || undefined, supplierStatus: row.supplier_status || 'none',
      companyName: row.company_name || undefined, website: row.website || undefined,
      supplierCategories: asStringArray(row.supplier_categories), brands: asStringArray(row.brands),
      branches: asObjectArray(row.branches), openingHours: row.opening_hours || undefined,
      supplierContactEmail: row.supplier_contact_email || undefined, supplierContactPhone: row.supplier_contact_phone || undefined,
      searchPriorityUntil: row.search_priority_until || undefined,
      premiumTier: row.premium_tier || 'none',
      hasSafePass: Boolean(row.has_safe_pass),
      safePassExpiry: row.safe_pass_expiry || 'May 2028',
      isApprentice: tradeStatus === 'apprentice',
      solasId: row.solas_id || undefined,
      apprenticePhase: row.apprentice_phase
        ? parseInt(String(row.apprentice_phase).replace(/\D/g, ''), 10) || undefined
        : undefined,
      yearsExperience: row.years_experience || 0,
      avatar: row.avatar_url || '',
      bio: row.bio || '',
      location: {
        ...locationFromRow(row),
        country: row.country || undefined,
        countryCode: row.country_code || undefined,
      },
      hasCifBadge: Boolean(row.has_cif_badge),
      followersCount: row.followers_count || 0,
      followingUserIds: asStringArray(row.following_user_ids),
      phone: row.phone || '',
      email: row.email || '',
      portfolio: asObjectArray(row.portfolio),
      workHistory: asObjectArray(row.work_history),
      skills: normalizeSkills(row.skills),
      countryCode: row.country_code === 'GB' ? 'GB' : 'IE',
      tradeStatus,
      trainedVia: row.trained_via || undefined,
      testimonials: asObjectArray(row.testimonials),
      userType: legacyUserTypeForStatus(tradeStatus),
      // CV / portfolio columns (optional pre-migration; see SUPABASE_SCHEMA.md §10).
      // public_profiles exposes these but never phone/email/solas_id.
      headline: row.headline || undefined,
      secondaryTrades: asStringArray(row.secondary_trades) as UserProfile['secondaryTrades'],
      availability: row.availability || 'not_specified',
      contactPreferences: {
        allowMessages: row.contact_preferences?.allowMessages !== false,
        // DB privacy columns win; default private, existing choices respected.
        showPhone: row.show_phone_public !== undefined && row.show_phone_public !== null
          ? Boolean(row.show_phone_public) : Boolean(row.contact_preferences?.showPhone),
        showEmail: row.show_email_public !== undefined && row.show_email_public !== null
          ? Boolean(row.show_email_public) : Boolean(row.contact_preferences?.showEmail),
      },
      cvSkills: asStringArray(row.cv_skills),
      credentialRecords: asObjectArray(row.credential_records),
      apprenticeEmployer: row.apprentice_employer || undefined,
      apprenticeHours: typeof row.apprentice_hours === 'number' ? row.apprentice_hours : undefined,
      cvLink: row.cv_link || undefined,
      // Server-set flags; only present on the owner-only profiles row
      // (never sent back by profileToRow, so a client cannot self-grant).
      is_admin: row.is_admin === undefined || row.is_admin === null ? undefined : Boolean(row.is_admin),
      is_suspended:
        row.is_suspended === undefined || row.is_suspended === null ? undefined : Boolean(row.is_suspended),
    };
  },

  // Privileged columns (premium_tier, business_tier, has_cif_badge,
  // is_verified, followers_count) are deliberately omitted: they are set
  // only server-side (Stripe webhook / verification) and protected by a
  // database trigger, so a client can never grant itself paid status.
  profileToRow(profile: UserProfile): Record<string, any> {
    const row: Record<string, any> = {
      id: profile.id,
      name: profile.name,
      handle: profile.handle,
      trade: profile.trade || 'Electrician',
      // account_type enum has no training_provider; provider category
      // column (§18) distinguishes them. Plan/expiry/verified are
      // server-only and deliberately never sent from the client.
      account_type: profile.accountType === 'homeowner' ? 'homeowner' : profile.accountType === 'business' || profile.accountType === 'training_provider' || profile.accountType === 'supplier' ? 'business' : 'individual',
      training_provider_category: profile.accountType === 'training_provider' ? (profile.trainingProviderCategory || 'private_provider') : null,
      provider_status: profile.accountType === 'training_provider'
        ? (profile.providerStatus === 'verified' ? 'pending_verification' : profile.trainingProviderCategory && profile.trainingProviderCategory !== 'private_provider' ? 'pending_verification' : 'none')
        : 'none',
      business_category: profile.businessCategory || null,
      supplier_type: profile.accountType === 'supplier' ? (profile.supplierType || 'supplier') : null,
      supplier_status: profile.accountType === 'supplier' ? (profile.supplierStatus === 'verified' ? 'pending_verification' : profile.supplierStatus || 'pending_verification') : 'none',
      company_name: profile.companyName || null, website: profile.website || null,
      supplier_categories: profile.supplierCategories || [], brands: profile.brands || [],
      branches: profile.branches || [], opening_hours: profile.openingHours || null,
      supplier_contact_email: profile.supplierContactEmail || null, supplier_contact_phone: profile.supplierContactPhone || null,
      has_safe_pass: Boolean(profile.hasSafePass),
      safe_pass_expiry: profile.safePassExpiry || 'May 2028',
      solas_id: profile.solasId || null,
      apprentice_phase: profile.apprenticePhase ? `Phase ${profile.apprenticePhase}` : null,
      years_experience: profile.yearsExperience || 0,
      avatar_url: profile.avatar || null,
      bio: profile.bio || '',
      phone: profile.phone || '',
      email: profile.email || '',
      town: profile.location?.town || 'Dublin City',
      county: profile.location?.county || 'Dublin',
      latitude: profile.location?.latitude ?? 53.3498,
      longitude: profile.location?.longitude ?? -6.2603,
      following_user_ids: profile.followingUserIds || [],
      is_apprentice: Boolean(profile.isApprentice),
      portfolio: profile.portfolio || [],
      work_history: profile.workHistory || [],
      skills: profile.skills || [],
    };

    if (profile.location?.country !== undefined) {
      row.country = profile.location.country;
    }
    // CV columns are optional until the §10 migration runs; upsertProfile
    // retries without them on pre-migration databases.
    if (profile.headline !== undefined) row.headline = profile.headline || null;
    if (profile.secondaryTrades !== undefined) row.secondary_trades = profile.secondaryTrades;
    if (profile.availability !== undefined) row.availability = profile.availability;
    if (profile.contactPreferences !== undefined) {
      row.contact_preferences = profile.contactPreferences;
      row.show_phone_public = Boolean(profile.contactPreferences.showPhone);
      row.show_email_public = Boolean(profile.contactPreferences.showEmail);
    }
    if (profile.cvSkills !== undefined) row.cv_skills = profile.cvSkills;
    if (profile.credentialRecords !== undefined) row.credential_records = profile.credentialRecords;
    if (profile.apprenticeEmployer !== undefined) row.apprentice_employer = profile.apprenticeEmployer || null;
    if (profile.apprenticeHours !== undefined) row.apprentice_hours = profile.apprenticeHours;
    if (profile.cvLink !== undefined) row.cv_link = profile.cvLink || null;
    // Inclusive status columns (schema §12; optional pre-migration).
    row.trade_status = deriveTradeStatus(profile);
    if (profile.trainedVia !== undefined) row.trained_via = profile.trainedVia || null;
    if (profile.testimonials !== undefined) row.testimonials = profile.testimonials;
    // Optional column (see SUPABASE_SCHEMA.md country-pack section):
    // only sent when known, so pre-migration databases keep working.
    const cc = profile.countryCode || profile.location?.countryCode;
    if (cc !== undefined) row.country_code = cc;

    return row;
  },

  postFromRow(row: any, authorProfile?: any): Post {
    return {
      id: row.id,
      userId: row.user_id,
      userName: authorProfile?.name || row.user_name || 'Tradesperson',
      userHandle: authorProfile?.handle || row.user_handle || '@trader',
      userAvatar:
        authorProfile?.avatar_url ||
        row.user_avatar ||
        '',
      userTrade: authorProfile?.trade || row.trade_tag || 'Electrician',
      userHasSafePass: authorProfile ? Boolean(authorProfile.has_safe_pass) : true,
      userApprenticePhase: authorProfile?.apprentice_phase
        ? parseInt(String(authorProfile.apprentice_phase).replace(/\D/g, ''), 10)
        : undefined,
      content: row.content,
      tradeTag: row.trade_tag || 'Electrician',
      mediaType: row.media_type || 'none',
      mediaUrls: Array.isArray(row.media_urls) ? row.media_urls : [],
      videoDurationSeconds: row.video_duration_seconds ? Number(row.video_duration_seconds) : undefined,
      likes: row.likes_count || 0,
      likesCount: row.likes_count || 0,
      likedByCurrentUser: false,
      viewsCount: row.views_count || 1,
      commentsCount: row.comments_count || 0,
      createdAt: row.created_at
        ? new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : 'Just now',
      location: locationFromRow(row),
    };
  },

  postToRow(post: Partial<Post> & { userId: string; content: string; tradeTag: any }): Record<string, any> {
    return {
      user_id: post.userId,
      content: post.content,
      trade_tag: post.tradeTag || 'Electrician',
      media_type: post.mediaType || 'none',
      media_urls: Array.isArray(post.mediaUrls) ? post.mediaUrls : [],
      video_duration_seconds: post.videoDurationSeconds || null,
      likes_count: post.likesCount || 0,
      views_count: post.viewsCount || 1,
      comments_count: 0,
      town: post.location?.town || 'Dublin City',
      county: post.location?.county || 'Dublin',
      latitude: post.location?.latitude ?? 53.3498,
      longitude: post.location?.longitude ?? -6.2603,
    };
  },

  jobFromRow(row: any, employerProfile?: any): JobListing {
    return {
      id: row.id,
      employerId: row.employer_id,
      employerName: employerProfile?.name || row.employer_name || 'Site Contractor',
      employerAvatar:
        employerProfile?.avatar_url ||
        row.employer_avatar ||
        '',
      employerTrade: employerProfile?.trade || row.trade || 'Electrician',
      employerCompany: row.employer_company || employerProfile?.name || 'Contracting Services',
      hasSafePassRequired: Boolean(row.has_safe_pass_required),
      requiredCredentialIds: Array.isArray(row.required_credential_ids)
        ? row.required_credential_ids
        : Boolean(row.has_safe_pass_required)
          ? ['site_safety']
          : [],
      title: row.title,
      jobType: row.job_type || 'Experienced Hire',
      trade: row.trade || 'Electrician',
      targetApprenticePhase: row.target_apprentice_phase || undefined,
      description: row.description,
      location: locationFromRow(row),
      rateText: row.rate_text || 'Competitive Site Rate',
      rateType: row.rate_type || 'hourly',
      rateAmount: Number(row.rate_amount) || 0,
      tier: row.tier || (row.is_featured ? 'priority' : 'basic'),
      isFeatured: Boolean(row.is_featured),
      createdAt: row.created_at ? new Date(row.created_at).toLocaleDateString() : 'Just now',
      applicationsCount: row.applications_count || 0,
      status: row.status === 'draft' ? 'draft' : 'active',
    };
  },

  jobToRow(job: Omit<JobListing, 'id' | 'createdAt' | 'applicationsCount'>): Record<string, any> {
    return {
      employer_id: job.employerId,
      employer_company: job.employerCompany || null,
      title: job.title,
      job_type: job.jobType || 'Experienced Hire',
      trade: job.trade || 'Electrician',
      target_apprentice_phase: job.targetApprenticePhase ? String(job.targetApprenticePhase) : null,
      description: job.description,
      rate_text: job.rateText || 'Competitive Site Rate',
      rate_type: job.rateType || 'hourly',
      rate_amount: job.rateAmount ?? null,
      duration: (job as any).duration || 'Immediate - 6 Months',
      has_safe_pass_required: Boolean(job.hasSafePassRequired),
      required_credential_ids: job.requiredCredentialIds ?? (job.hasSafePassRequired ? ['site_safety'] : []),
      town: job.location?.town || 'Dublin City',
      county: job.location?.county || 'Dublin',
      latitude: job.location?.latitude ?? 53.3498,
      longitude: job.location?.longitude ?? -6.2603,
      tier: job.tier || (job.isFeatured ? 'priority' : 'basic'),
      is_featured: Boolean(job.isFeatured),
      status: job.status || 'draft',
    };
  },

  marketplaceItemFromRow(row: any, sellerProfile?: any): MarketplaceItem {
    return {
      id: row.id,
      sellerId: row.seller_id,
      sellerName: sellerProfile?.name || 'Trader',
      sellerAvatar:
        sellerProfile?.avatar_url ||
        '',
      sellerTrade: sellerProfile?.trade || 'Electrician',
      sellerPhone: sellerProfile?.phone || '',
      title: row.title,
      description: row.description,
      price: Number(row.price_euros ?? row.price ?? 0),
      category: row.category || 'Tools',
      condition: row.condition || 'Good Working Order',
      location: locationFromRow(row),
      images: Array.isArray(row.images) ? row.images : row.image_url ? [row.image_url] : [],
      tier: row.tier === 'featured' ? 'boosted' : row.tier || 'standard',
      isBoosted: Boolean(row.is_boosted),
      boostExpiresAt: row.boost_expires_at || undefined,
      isSold: Boolean(row.is_sold),
      status: row.status === 'draft' ? 'draft' : 'active',
      createdAt: row.created_at ? new Date(row.created_at).toLocaleDateString() : 'Just now',
    };
  },

  marketplaceItemToRow(item: Omit<MarketplaceItem, 'id' | 'createdAt'>): Record<string, any> {
    return {
      seller_id: item.sellerId,
      title: item.title,
      category: item.category || 'Tools',
      price_euros: Number(item.price) || 0,
      condition: item.condition || 'Good Working Order',
      description: item.description,
      images: Array.isArray(item.images) ? item.images : [],
      town: item.location?.town || 'Dublin City',
      county: item.location?.county || 'Dublin',
      latitude: item.location?.latitude ?? 53.3498,
      longitude: item.location?.longitude ?? -6.2603,
      tier: item.tier === 'boosted' ? 'featured' : item.tier || 'standard',
      is_boosted: Boolean(item.isBoosted),
      status: item.status || 'draft',
    };
  },
};

function handleSupabaseError(err: any, context: string) {
  if (err?.code === 'PGRST205' || err?.message?.includes('schema cache') || err?.message?.includes('does not exist')) {
    console.warn(
      `[Supabase Note] Tables not created yet (${context}). Operating in Local-First mode. Run SUPABASE_SCHEMA.md in your Supabase SQL editor.`
    );
    return;
  }
  console.warn(`[Supabase Warning] ${context}:`, err?.message || err);
}

/**
 * Batch-resolve public author profiles by id via the public_profiles view.
 * Embedded profile joins are subject to owner-only RLS on the profiles
 * table and return null for other users, so author names must come from
 * the view (name/handle/avatar/trade, never phone/email).
 */
async function fetchPublicProfiles(ids: Array<string | null | undefined>): Promise<Map<string, any>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const map = new Map<string, any>();
  if (!unique.length || !isSupabaseConfigured()) return map;
  try {
    const { data, error } = await supabase
      .from('public_profiles')
      .select('id,name,handle,avatar_url,trade,has_safe_pass,apprentice_phase,town,county')
      .in('id', unique);
    if (error) throw error;
    for (const row of data || []) map.set(row.id, row);
  } catch (err) {
    console.warn('[Supabase] public_profiles lookup failed:', err);
  }
  return map;
}

/**
 * Supabase Service with Local-First fallback to storageService.
 */
export const supabaseService = {
  // ==========================================
  // 1. PROFILES (Users)
  // ==========================================
  async getProfilesPage(page?: PageParams): Promise<Page<UserProfile>> {
    const { limit, offset } = normalizePageParams(page);
    if (!isSupabaseConfigured()) {
      return slicePage(storageService.getUsers(), { limit, offset });
    }
    // CV columns exist only after the schema §10 migration; retry without.
    for (const columns of [`${PROFILE_COLUMNS},${PROFILE_CV_COLUMNS}`, PROFILE_COLUMNS]) {
      try {
        const { data, error } = await supabase
          .from('public_profiles')
          .select(columns)
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);
        if (error) throw error;
        if (data) return makePage(data.map(supabaseMappers.profileFromRow), { limit, offset });
      } catch (err) {
        if (columns === PROFILE_COLUMNS) handleSupabaseError(err, 'getProfiles');
      }
    }
    return slicePage(storageService.getUsers(), { limit, offset });
  },

  async getProfiles(page?: PageParams): Promise<UserProfile[]> {
    return (await this.getProfilesPage(page)).items;
  },

  async searchProfilesPage(query: string, page?: PageParams): Promise<Page<UserProfile>> {
    const { limit, offset } = normalizePageParams(page);
    const q = query.trim().toLowerCase();
    const localMatches = () => {
      const allUsers = storageService.getUsers();
      if (!q) return allUsers;
      return allUsers.filter(
        (u) =>
          u.name.toLowerCase().includes(q) ||
          u.handle.toLowerCase().includes(q) ||
          u.trade.toLowerCase().includes(q) ||
          (u.secondaryTrades ?? []).some((t) => t.toLowerCase().includes(q)) ||
          (u.headline ?? '').toLowerCase().includes(q) ||
          (u.cvSkills ?? []).some((t) => t.toLowerCase().includes(q)) ||
          (u.credentialRecords ?? []).some((r) => (r.label ?? r.credentialId).toLowerCase().includes(q)) ||
          deriveTradeStatus(u).replace(/_/g, ' ').includes(q) ||
          (u.trainedVia ?? '').toLowerCase().includes(q) ||
          (u.testimonials ?? []).some((t) => `${t.name} ${t.context ?? ''} ${t.quote}`.toLowerCase().includes(q)) ||
          u.location.town.toLowerCase().includes(q) ||
          u.location.county.toLowerCase().includes(q) || (u.companyName||'').toLowerCase().includes(q) || (u.supplierType||'').includes(q) || (u.supplierCategories??[]).some(c=>c.toLowerCase().includes(q)) || (u.brands??[]).some(c=>c.toLowerCase().includes(q))
      );
    };
    if (!isSupabaseConfigured()) {
      return slicePage(localMatches(), { limit, offset });
    }
    for (const columns of [`${PROFILE_COLUMNS},${PROFILE_CV_COLUMNS}`, PROFILE_COLUMNS]) {
      try {
        let queryBuilder = supabase.from('public_profiles').select(columns);
        if (q) {
          // Escape PostgREST or-filter metacharacters in user input.
          const safe = q.replace(/[%_,()\\]/g, ' ');
          queryBuilder = queryBuilder.or(
            `name.ilike.%${safe}%,handle.ilike.%${safe}%,town.ilike.%${safe}%,county.ilike.%${safe}%`
          );
        }
        const { data, error } = await queryBuilder
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);
        if (error) throw error;
        if (data) { const weight=(u:any)=> (u.searchPriorityUntil && Date.parse(u.searchPriorityUntil)>Date.now()?4:0)+(u.premiumTier==='master_contractor'?2:0)+((u.businessTier==='employer_pro'||u.businessTier==='manufacturer_showcase')?2:0);
          return makePage(data.map(supabaseMappers.profileFromRow).sort((a:any,b:any)=>weight(b)-weight(a)), { limit, offset }); }
      } catch (err) {
        if (columns === PROFILE_COLUMNS) handleSupabaseError(err, 'searchProfiles');
      }
    }
    return slicePage(localMatches(), { limit, offset });
  },

  async searchProfiles(query: string, page?: PageParams): Promise<UserProfile[]> {
    return (await this.searchProfilesPage(query, page)).items;
  },

  async getProfileById(userId: string): Promise<UserProfile | undefined> {
    if (!isSupabaseConfigured()) {
      return storageService.getUserById(userId);
    }
    try {
      const { data: authData } = await supabase.auth.getUser();
      const isOwn = authData?.user?.id === userId;
      const table = isOwn ? 'profiles' : 'public_profiles';
      // phone/email/solas_id exist only on the owner-only profiles table.
      const privateColumns = isOwn ? ',phone,email,solas_id,provider_plan,provider_expires_at,is_admin,is_suspended' : '';
      const attempts = [
        `${PROFILE_COLUMNS},${PROFILE_CV_COLUMNS},training_provider_category,provider_status${privateColumns}`,
        `${PROFILE_COLUMNS},training_provider_category,provider_status${privateColumns}`,
        `${PROFILE_COLUMNS},${PROFILE_CV_COLUMNS}${privateColumns}`,
        `${PROFILE_COLUMNS}${privateColumns}`,
      ];
      let lastError: any = null;
      for (const columns of attempts) {
        const { data, error } = await supabase.from(table).select(columns).eq('id', userId).single();
        if (!error && data) return supabaseMappers.profileFromRow(data);
        lastError = error;
      }
      if (lastError) throw lastError;
    } catch (err) {
      handleSupabaseError(err, 'getProfileById');
    }
    return storageService.getUserById(userId);
  },

  async upsertProfile(profile: UserProfile): Promise<void> {
    storageService.updateCurrentUser(profile);

    if (!isSupabaseConfigured()) return;
    try {
      const activeId = await resolveAuthUserId(profile.id);
      const updatedProfile = { ...profile, id: activeId };
      const row = supabaseMappers.profileToRow(updatedProfile);
      if (isLiveMode()) {
        // Never persist base64 media. A legacy data-URL avatar/portfolio
        // image is stripped from the row (existing DB value kept) rather
        // than blocking the whole profile save; new uploads return URLs.
        if (isDataUrl(row.avatar_url)) {
          console.warn('[media] Stripped embedded avatar image from profile save; re-upload the photo to store it as a file.');
          delete row.avatar_url;
        }
        if (Array.isArray(row.portfolio)) {
          row.portfolio = row.portfolio.map((proj: any) => ({
            ...proj,
            images: stripDataUrls(proj?.images),
          }));
        }
      }
      const { error } = await supabase.from('profiles').upsert(row);
      if (error) {
        // Pre-migration database without CV columns: retry without them so
        // the rest of the profile still syncs (CV stays local-first).
        const optional = ['supplier_type','supplier_status','company_name','website','supplier_categories','brands','branches','opening_hours','supplier_contact_email','supplier_contact_phone','headline','secondary_trades','availability','contact_preferences','cv_skills','credential_records','apprentice_employer','apprentice_hours','cv_link','country_code','trade_status','trained_via','testimonials','training_provider_category','provider_status'];
        if (optional.some((c) => error.message?.includes(c))) {
          const stripped = { ...row };
          optional.forEach((c) => delete stripped[c]);
          const retry = await supabase.from('profiles').upsert(stripped);
          if (retry.error) throw retry.error;
        } else {
          throw error;
        }
      }
    } catch (err) {
      handleSupabaseError(err, 'upsertProfile');
    }
  },

  /**
   * Targeted town-level location update (GPS sync / manual pick).
   * Only location columns are touched, so a location sync can never
   * clobber server-set fields (plan, verification, admin) the way a
   * full-profile upsert from a stale local copy could. Caller must
   * pass town-level coords — never a precise GPS fix.
   */
  async updateProfileLocation(userId: string, location: GeoLocation): Promise<void> {
    if (!isSupabaseConfigured() || !isLiveMode()) return;
    const activeId = await resolveAuthUserId(userId);
    if (!activeId) return;
    const { data, error } = await supabase
      .from('profiles')
      .update({
        town: location.town,
        county: location.county,
        latitude: location.latitude,
        longitude: location.longitude,
        ...(location.countryCode ? { country_code: location.countryCode } : {}),
      })
      .eq('id', activeId)
      .select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('Profile location update did not apply.');
  },

  // ==========================================
  // 2, 3, 4. POSTS, COMMENTS & POST LIKES
  // ==========================================
  async getPostsPage(page?: PageParams): Promise<Page<Post>> {
    const { limit, offset } = normalizePageParams(page);
    if (!isSupabaseConfigured()) {
      return slicePage(storageService.getPosts(), { limit, offset });
    }
    try {
      const { data, error } = await supabase
        .from('posts')
        .select(POST_COLUMNS)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      if (data) {
        const authors = await fetchPublicProfiles(data.map((row: any) => row.user_id));
        const posts = data.map((row: any) => supabaseMappers.postFromRow(row, authors.get(row.user_id)));
        // Liked state per current user — without this every reload showed
        // un-liked and the next tap toggled the server like OFF.
        try {
          const me = await resolveAuthUserId();
          if (me && posts.length) {
            const { data: myLikes } = await supabase.from('post_likes').select('post_id')
              .eq('user_id', me).in('post_id', posts.map((p: Post) => p.id));
            const likedIds = new Set((myLikes || []).map((l: any) => l.post_id));
            for (const p of posts) { p.likedByCurrentUser = likedIds.has(p.id); (p as any).isLiked = p.likedByCurrentUser; }
          }
        } catch { /* liked state is best-effort */ }
        if (offset === 0) {
          // localStorage cache holds only the first page.
          try {
            const isLive = storageService.getAppMode() === 'live';
            const cacheKey = isLive ? 'crafted_live_posts_v2' : 'crafted_posts_v3';
            localStorage.setItem(cacheKey, JSON.stringify(posts.slice(0, DEFAULT_PAGE_SIZE)));
          } catch (e) {
            console.error(e);
          }
        }
        return makePage(posts, { limit, offset });
      }
    } catch (err) {
      console.warn('[Supabase] Failed to fetch posts, using local cache:', err);
    }
    return slicePage(storageService.getPosts(), { limit, offset });
  },

  async getPosts(page?: PageParams): Promise<Post[]> {
    return (await this.getPostsPage(page)).items;
  },

  async createPost(postData: Omit<Post, 'id' | 'createdAt' | 'likes' | 'commentsCount'>): Promise<Post> {
    assertLiveNoDataUrl(postData.mediaUrls, 'post mediaUrls');
    const authorId = await resolveAuthUserId(postData.userId);

    const payload = {
      ...postData,
      userId: authorId,
    };

    const localPost = storageService.createPost(payload);
    if (!isSupabaseConfigured()) return localPost;

    try {
      const row = {
        ...supabaseMappers.postToRow(payload),
        user_id: authorId,
      };

      const { data, error } = await supabase.from('posts').insert(row).select().single();
      if (error) {
        console.warn('[Supabase RLS Note] Post created locally; Supabase sync skipped:', error.message);
      } else if (data) {
        const oldId = localPost.id;
        localPost.id = data.id;
        storageService.updatePostId(oldId, data.id);
      }
    } catch (err: any) {
      console.warn('[Supabase] Post created locally; Supabase sync error:', err?.message || err);
    }

    return localPost;
  },

  /** Draft sponsored ad post; activated by credit consume or Stripe webhook. */
  async createAdDraft(ad: { title: string; content: string; imageUrl?: string; tradeTag: string; ctaLabel: string; ctaUrl: string; userId: string }): Promise<string> {
    const authorId = await resolveAuthUserId(ad.userId);
    const content = `📢 Sponsored: ${ad.title}\n\n${ad.content}${ad.ctaUrl ? `\n\n${ad.ctaLabel}: ${ad.ctaUrl}` : ''}`;
    const { data, error } = await supabase.from('posts').insert({
      user_id: authorId, content, trade_tag: ad.tradeTag,
      media_type: ad.imageUrl ? 'image' : 'none', media_urls: ad.imageUrl ? [ad.imageUrl] : [],
      status: 'draft', town: 'Sligo Town', county: 'Sligo', latitude: 54.2766, longitude: -8.4761,
    }).select('id').single();
    if (error) throw error;
    return data.id;
  },

  async deletePost(postId: string): Promise<void> {
    storageService.deletePost(postId);
    if (!isSupabaseConfigured()) return;

    try {
      const { error } = await supabase.from('posts').delete().eq('id', postId);
      if (error) throw error;
    } catch (err) {
      console.error('[Supabase] Error deleting post:', err);
    }
  },

  async editPost(postId: string, content: string): Promise<void> {
    if (!isSupabaseConfigured() || postId.startsWith('post_')) {
      storageService.editPost(postId, content);
      return;
    }
    const { data, error } = await supabase
      .from('posts')
      .update({ content })
      .eq('id', postId)
      .select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Post could not be updated — it may not belong to your account.');
    storageService.editPost(postId, content);
  },

  /** Toggle like on the server; returns server truth. Throws on failure
   *  so the UI can roll back its optimistic update. */
  async toggleLikePost(postId: string): Promise<{ liked: boolean; likesCount: number }> {
    if (!isSupabaseConfigured() || postId.startsWith('post_')) {
      storageService.toggleLikePost(postId);
      const p = storageService.getPosts().find((x) => x.id === postId);
      return { liked: Boolean(p?.likedByCurrentUser), likesCount: p?.likesCount || 0 };
    }
    const userId = await resolveAuthUserId();
    if (!userId) throw new Error('Sign in to like posts');
    const { data: existingLike, error: readErr } = await supabase
      .from('post_likes').select('id').eq('post_id', postId).eq('user_id', userId).maybeSingle();
    if (readErr) throw readErr;
    if (existingLike?.id) {
      const { error } = await supabase.from('post_likes').delete().eq('id', existingLike.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('post_likes').insert({ post_id: postId, user_id: userId });
      if (error && !/duplicate|unique/i.test(error.message)) throw error;
    }
    const liked = !existingLike?.id;
    // Count from post_likes (trigger also syncs posts.likes_count).
    const { count } = await supabase.from('post_likes').select('id', { count: 'exact', head: true }).eq('post_id', postId);
    const likesCount = count ?? 0;
    storageService.setPostLike(postId, liked, likesCount);
    return { liked, likesCount };
  },

  async getComments(postId: string): Promise<PostComment[]> {
    if (!isSupabaseConfigured()) {
      return storageService.getCommentsForPost(postId);
    }
    try {
      const { data, error } = await supabase
        .from('post_comments')
        .select('id,post_id,user_id,content,created_at')
        .eq('post_id', postId)
        .order('created_at', { ascending: true })
        .limit(100);

      if (error) throw error;
      if (data) {
        const authors = await fetchPublicProfiles(data.map((r: any) => r.user_id));
        return data.map((r: any) => ({
          id: r.id,
          postId: r.post_id,
          userId: r.user_id,
          userName: authors.get(r.user_id)?.name || 'Tradesperson',
          userAvatar:
            authors.get(r.user_id)?.avatar_url ||
            '',
          userTrade: authors.get(r.user_id)?.trade || 'Electrician',
          text: r.content || r.text,
          createdAt: new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }));
      }
    } catch (err) {
      console.warn('[Supabase] Error fetching comments:', err);
    }
    return storageService.getCommentsForPost(postId);
  },

  async addComment(postId: string, text: string): Promise<PostComment> {
    const currentUserId = await resolveAuthUserId(storageService.getCurrentUser()?.id);

    const localComment = storageService.addComment(postId, text);
    if (!isSupabaseConfigured()) return localComment;

    try {
      const { data, error } = await supabase
        .from('post_comments')
        .insert({
          post_id: postId,
          user_id: currentUserId,
          content: text,
        })
        .select()
        .single();

      if (error) throw error;
      if (data) {
        localComment.id = data.id;
      }
    } catch (err) {
      console.error('[Supabase] Error inserting comment:', err);
    }

    return localComment;
  },

  async editComment(commentId: string, text: string): Promise<void> {
    storageService.editComment(commentId, text);
    if (!isSupabaseConfigured()) return;
    try {
      await supabase.from('post_comments').update({ content: text }).eq('id', commentId);
    } catch (err) {
      console.warn('[Supabase] Edit comment sync note:', err);
    }
  },

  async deleteComment(commentId: string): Promise<void> {
    storageService.deleteComment(commentId);
    if (!isSupabaseConfigured()) return;
    try {
      await supabase.from('post_comments').delete().eq('id', commentId);
    } catch (err) {
      console.warn('[Supabase] Delete comment sync note:', err);
    }
  },

  // ==========================================
  // 5. JOBS (Active Job Board & Subcontract)
  // ==========================================
  async getJobsPage(page?: PageParams): Promise<Page<JobListing>> {
    const { limit, offset } = normalizePageParams(page);
    if (!isSupabaseConfigured()) {
      return slicePage(storageService.getJobs(), { limit, offset });
    }
    // required_credential_ids exists only after its migration; retry without.
    for (const columns of [`${JOB_COLUMNS},required_credential_ids,status,employer_company`, `${JOB_COLUMNS},required_credential_ids,status`, `${JOB_COLUMNS},status`, JOB_COLUMNS]) {
      try {
        const { data, error } = await supabase
          .from('jobs')
          .select(columns)
          .order('is_featured', { ascending: false })
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);

        if (error) throw error;
        if (data) {
          const employers = await fetchPublicProfiles(data.map((r: any) => r.employer_id));
          return makePage(data.map((r: any) => supabaseMappers.jobFromRow(r, employers.get(r.employer_id))), { limit, offset });
        }
      } catch (err) {
        if (columns === JOB_COLUMNS) console.warn('[Supabase] Failed to fetch jobs:', err);
      }
    }
    return slicePage(storageService.getJobs(), { limit, offset });
  },

  async getJobs(page?: PageParams): Promise<JobListing[]> {
    return (await this.getJobsPage(page)).items;
  },

  async createJob(jobData: Omit<JobListing, 'id' | 'createdAt' | 'applicationsCount'>): Promise<JobListing> {
    const employerId = await resolveAuthUserId(jobData.employerId);

    const payload = { ...jobData, employerId, status: jobData.status || (isLiveMode() ? 'draft' as const : 'active' as const) };
    const localJob = storageService.createJob(payload);
    if (!isSupabaseConfigured()) return localJob;

    try {
      const row: Record<string, any> = {
        ...supabaseMappers.jobToRow(payload),
        employer_id: employerId,
      };

      let { data, error } = await supabase.from('jobs').insert(row).select().single();
      if (error && (error.message?.includes('required_credential_ids') || error.message?.includes('status') || error.message?.includes('employer_company'))) {
        const stripped = { ...row };
        delete stripped.required_credential_ids;
        delete stripped.status;
        delete stripped.employer_company;
        ({ data, error } = await supabase.from('jobs').insert(stripped).select().single());
      }
      if (error) {
        console.warn('[Supabase RLS Note] Job created locally; Supabase sync skipped:', error.message);
      } else if (data) {
        // Rekey the local copy to the server id, otherwise the stale
        // local-id copy and the synced server copy both render (duplicate
        // draft + public-looking card before payment).
        storageService.rekeyLocalJob(localJob.id, data.id, localJob.status);
        localJob.id = data.id;
      }
    } catch (err: any) {
      console.warn('[Supabase] Job created locally; Supabase sync error:', err?.message || err);
    }

    return localJob;
  },

  async deleteJob(jobId: string): Promise<void> {
    storageService.deleteJob(jobId);
    if (!isSupabaseConfigured()) return;

    try {
      const { error } = await supabase.from('jobs').delete().eq('id', jobId);
      if (error) throw error;
    } catch (err) {
      console.error('[Supabase] Error deleting job:', err);
    }
  },

  async editJob(jobId: string, updatedData: Partial<JobListing>): Promise<void> {
    // Whitelist editable fields only: status, tier, isFeatured,
    // applicationsCount and employer identity are never client-editable
    // (the DB trigger also preserves them on update).
    const editable: Partial<JobListing> = {};
    const fields = [
      'title', 'jobType', 'trade', 'targetApprenticePhase', 'description',
      'rateText', 'rateType', 'rateAmount', 'duration', 'employerCompany',
      'location', 'hasSafePassRequired', 'requiredCredentialIds',
    ] as const;
    for (const f of fields) {
      if (updatedData[f] !== undefined) (editable as any)[f] = updatedData[f];
    }
    if (!isSupabaseConfigured() || jobId.startsWith('job_')) {
      storageService.editJob(jobId, editable);
      return;
    }
    const row: Record<string, any> = {};
    if (editable.title !== undefined) row.title = editable.title;
    if (editable.jobType !== undefined) row.job_type = editable.jobType;
    if (editable.trade !== undefined) row.trade = editable.trade;
    if ('targetApprenticePhase' in editable) row.target_apprentice_phase = editable.targetApprenticePhase || null;
    if (editable.description !== undefined) row.description = editable.description;
    if (editable.rateText !== undefined) row.rate_text = editable.rateText;
    if (editable.rateType !== undefined) {
      // DB check constraint uses fixed/price_work; app uses salary/piece-rate.
      row.rate_type = editable.rateType === 'piece-rate' ? 'price_work'
        : editable.rateType === 'salary' ? 'fixed' : editable.rateType;
    }
    if (editable.rateAmount !== undefined) row.rate_amount = editable.rateAmount;
    if (editable.duration !== undefined) row.duration = editable.duration;
    if (editable.employerCompany !== undefined) row.employer_company = editable.employerCompany || null;
    if (editable.hasSafePassRequired !== undefined) row.has_safe_pass_required = Boolean(editable.hasSafePassRequired);
    if (editable.requiredCredentialIds !== undefined) row.required_credential_ids = editable.requiredCredentialIds;
    if (editable.location !== undefined) {
      row.town = editable.location.town;
      row.county = editable.location.county;
      row.latitude = editable.location.latitude;
      row.longitude = editable.location.longitude;
    }
    let { data, error } = await supabase.from('jobs').update(row).eq('id', jobId).select('id');
    if (error && (error.message?.includes('required_credential_ids') || error.message?.includes('employer_company'))) {
      const stripped = { ...row };
      delete stripped.required_credential_ids;
      delete stripped.employer_company;
      ({ data, error } = await supabase.from('jobs').update(stripped).eq('id', jobId).select('id'));
    }
    if (error) throw error;
    if (!data?.length) throw new Error('Job could not be updated — it may not belong to your account.');
    storageService.editJob(jobId, editable);
  },

  // ==========================================
  // 6. MARKETPLACE ITEMS (Classifieds)
  // ==========================================
  async getMarketplaceItemsPage(page?: PageParams): Promise<Page<MarketplaceItem>> {
    const { limit, offset } = normalizePageParams(page);
    if (!isSupabaseConfigured()) {
      return slicePage(storageService.getMarketplaceItems(), { limit, offset });
    }
    for (const columns of [`${MARKETPLACE_COLUMNS},status`, MARKETPLACE_COLUMNS]) {
      try {
        const { data, error } = await supabase
          .from('marketplace_items')
          .select(columns)
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);

        if (error) throw error;
        if (data) {
          const sellers = await fetchPublicProfiles(data.map((r: any) => r.seller_id));
          const items = data.map((r: any) => supabaseMappers.marketplaceItemFromRow(r, sellers.get(r.seller_id)));
          // Purge stale local temp-id copies of server listings: editing
          // one silently failed to persist (server row kept old price).
          try {
            const dupes = tempDuplicatesOf(storageService.getMarketplaceItems(), items);
            dupes.forEach((d) => storageService.deleteMarketplaceItem(d.id));
          } catch { /* cache cleanup is best-effort */ }
          return makePage(items, { limit, offset });
        }
      } catch (err) {
        if (columns === MARKETPLACE_COLUMNS) console.warn('[Supabase] Failed to fetch marketplace items:', err);
      }
    }
    return slicePage(storageService.getMarketplaceItems(), { limit, offset });
  },

  async getMarketplaceItems(page?: PageParams): Promise<MarketplaceItem[]> {
    return (await this.getMarketplaceItemsPage(page)).items;
  },

  async createMarketplaceItem(itemData: Omit<MarketplaceItem, 'id' | 'createdAt'>): Promise<MarketplaceItem> {
    assertLiveNoDataUrl(itemData.images, 'marketplace images');
    const sellerId = await resolveAuthUserId(itemData.sellerId);

    const payload = { ...itemData, sellerId, status: itemData.status || (isLiveMode() ? 'draft' as const : 'active' as const) };
    const localItem = storageService.createMarketplaceItem(payload);
    if (!isSupabaseConfigured()) return localItem;

    try {
      const row: Record<string, any> = {
        ...supabaseMappers.marketplaceItemToRow(payload),
        seller_id: sellerId,
      };

      let { data, error } = await supabase.from('marketplace_items').insert(row).select().single();
      if (error && error.message?.includes('status')) {
        const stripped = { ...row };
        delete stripped.status;
        ({ data, error } = await supabase.from('marketplace_items').insert(stripped).select().single());
      }
      if (error) {
        console.warn('[Supabase RLS Note] Classified created locally; Supabase sync skipped:', error.message);
      } else if (data) {
        storageService.rekeyLocalMarketplaceItem(localItem.id, data.id, localItem.status);
        localItem.id = data.id;
      }
    } catch (err: any) {
      console.warn('[Supabase] Classified created locally; Supabase sync error:', err?.message || err);
    }

    return localItem;
  },

  async deleteMarketplaceItem(itemId: string): Promise<void> {
    storageService.deleteMarketplaceItem(itemId);
    if (!isSupabaseConfigured()) return;

    try {
      const { error } = await supabase.from('marketplace_items').delete().eq('id', itemId);
      if (error) throw error;
    } catch (err) {
      console.error('[Supabase] Error deleting marketplace item:', err);
    }
  },

  async editMarketplaceItem(itemId: string, updatedData: Partial<MarketplaceItem>): Promise<void> {
    if (updatedData.images !== undefined) assertLiveNoDataUrl(updatedData.images, 'marketplace images');
    // Whitelist editable fields only: status, tier, isBoosted,
    // boostExpiresAt and seller identity are never client-editable
    // (the DB trigger also preserves them on update).
    const editable: Partial<MarketplaceItem> = {};
    const fields = ['title', 'description', 'price', 'category', 'condition', 'images', 'location', 'isSold'] as const;
    for (const f of fields) {
      if (updatedData[f] !== undefined) (editable as any)[f] = updatedData[f];
    }
    if (!isSupabaseConfigured() || itemId.startsWith('mkt_')) {
      storageService.editMarketplaceItem(itemId, editable);
      return;
    }
    const row = buildMarketplaceEditRow(editable);
    const { data, error } = await supabase.from('marketplace_items').update(row).eq('id', itemId).select('id,price_euros');
    if (error) throw error;
    if (!data?.length) throw new Error('Listing could not be updated — it may not belong to your account.');
    if (editable.price !== undefined && Number((data[0] as any).price_euros) !== Number(editable.price)) throw new Error('Price did not save — please try again.');
    storageService.editMarketplaceItem(itemId, editable);
  },

  // ==========================================
  // 7. COURSES & TRAINING
  // ==========================================
  async getCoursesPage(page?: PageParams): Promise<Page<CourseListing>> {
    const { limit, offset } = normalizePageParams(page);
    if (!isSupabaseConfigured()) {
      return slicePage(storageService.getCourses(), { limit, offset });
    }
    try {
      let { data, error }: { data: any[] | null; error: any } = await supabase
        .from('courses')
        .select(COURSE_COLUMNS_V2)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      if (error) {
        // Pre-§16 database: retry without funding/online/enrol columns.
        ({ data, error } = await supabase
          .from('courses')
          .select(COURSE_COLUMNS)
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1));
      }
      if (error) throw error;
      if (data) {
        const providers = await fetchPublicProfiles(data.map((r: any) => r.provider_id));
        const courses = data.map((r: any) => {
          const fundingType = (['free', 'part_funded', 'paid'].includes(r.funding_type)
            ? r.funding_type
            : r.is_free ? 'free' : 'paid') as CourseListing['fundingType'];
          return {
            id: r.id,
            providerId: r.provider_id,
            // Organisation name as listed (SOLAS, ATU, ETB…) wins over poster name.
            providerName: r.provider_name || providers.get(r.provider_id)?.name || 'Training Provider',
            providerAvatar: providers.get(r.provider_id)?.avatar_url || r.provider_avatar || '',
            providerType: r.provider_type || 'Training Provider',
            title: r.title,
            category: r.category || 'Up-skilling & Certification',
            description: r.description || `${r.title} (${r.duration_text || '2 Days'})`,
            durationText: r.duration_text || '2 Days',
            costText: r.cost_text || '€250',
            costAmount: fundingType === 'free' ? 0 : Number(r.cost_amount) || 0,
            location: locationFromRow(r),
            startDate: r.start_date || 'Upcoming',
            applicationUrl: r.enrol_url || undefined,
            contactEmail: r.contact_email || '',
            contactPhone: r.contact_phone || '',
            isFree: fundingType === 'free',
            fundingType,
            isOnline: Boolean(r.is_online),
            createdAt: r.created_at ? new Date(r.created_at).toLocaleDateString() : 'Just now',
          };
        });
        return makePage(courses, { limit, offset });
      }
    } catch (err) {
      console.warn('[Supabase] Error fetching courses:', err);
    }
    return slicePage(storageService.getCourses(), { limit, offset });
  },

  async getCourses(page?: PageParams): Promise<CourseListing[]> {
    return (await this.getCoursesPage(page)).items;
  },

  async createCourse(courseData: Omit<CourseListing, 'id' | 'createdAt'>): Promise<CourseListing> {
    const providerId = await resolveAuthUserId(courseData.providerId);
    const payload = { ...courseData, providerId };
    const localCourse = storageService.createCourse(payload);
    if (!isSupabaseConfigured()) return localCourse;

    const fundingType = payload.fundingType ?? (payload.isFree ? 'free' : 'paid');
    const baseRow = {
      provider_id: providerId,
      provider_name: payload.providerName || 'Training Provider',
      provider_avatar: isDataUrl(payload.providerAvatar) ? '' : payload.providerAvatar || '',
      provider_type: payload.providerType || 'Training Provider',
      title: payload.title,
      category: payload.category || 'Up-skilling & Certification',
      description: payload.description || payload.title,
      duration_text: payload.durationText || '2 Days',
      cost_text: payload.costText || 'Free',
      cost_amount: fundingType === 'free' ? 0 : payload.costAmount ?? 0,
      is_free: fundingType === 'free',
      town: payload.location?.town || 'Dublin City',
      county: payload.location?.county || 'Dublin',
      latitude: payload.location?.latitude ?? 53.3498,
      longitude: payload.location?.longitude ?? -6.2603,
      start_date: payload.startDate || new Date().toISOString().split('T')[0],
      contact_email: payload.contactEmail || '',
      contact_phone: payload.contactPhone || '',
    };
    let { data, error }: { data: any; error: any } = await supabase
      .from('courses')
      .insert({ ...baseRow, funding_type: fundingType, is_online: Boolean(payload.isOnline), enrol_url: payload.applicationUrl || null })
      .select('id')
      .single();
    if (error) {
      // Pre-§16 database: retry without the new columns.
      ({ data, error } = await supabase.from('courses').insert(baseRow).select('id').single());
    }
    if (error) {
      storageService.deleteCourse(localCourse.id);
      throw new Error(error.message || 'Course could not be published.');
    }
    if (data) localCourse.id = (data as any).id as string;
    return localCourse;
  },

  async editCourse(courseId: string, updatedData: Partial<CourseListing>): Promise<void> {
    // Whitelist editable fields only; owner identity never sent.
    const editable: Partial<CourseListing> = {};
    const allowed: (keyof CourseListing)[] = [
      'providerName', 'providerType', 'title', 'category', 'description', 'durationText',
      'costText', 'costAmount', 'location', 'startDate', 'applicationUrl',
      'contactEmail', 'contactPhone', 'isFree', 'fundingType', 'isOnline',
    ];
    for (const k of allowed) if (k in updatedData) (editable as any)[k] = updatedData[k];

    if (!isSupabaseConfigured()) {
      storageService.editCourse(courseId, editable);
      return;
    }
    const row: Record<string, any> = {};
    if (editable.providerName !== undefined) row.provider_name = editable.providerName;
    if (editable.providerType !== undefined) row.provider_type = editable.providerType;
    if (editable.title !== undefined) row.title = editable.title;
    if (editable.category !== undefined) row.category = editable.category;
    if (editable.description !== undefined) row.description = editable.description;
    if (editable.durationText !== undefined) row.duration_text = editable.durationText;
    if (editable.costText !== undefined) row.cost_text = editable.costText;
    if (editable.costAmount !== undefined) row.cost_amount = editable.costAmount;
    if (editable.isFree !== undefined) row.is_free = editable.isFree;
    if (editable.startDate !== undefined) row.start_date = editable.startDate;
    if (editable.contactEmail !== undefined) row.contact_email = editable.contactEmail;
    if (editable.contactPhone !== undefined) row.contact_phone = editable.contactPhone;
    if (editable.location) {
      row.town = editable.location.town;
      row.county = editable.location.county;
      row.latitude = editable.location.latitude;
      row.longitude = editable.location.longitude;
    }
    const v2Row = {
      ...row,
      ...(editable.fundingType !== undefined ? { funding_type: editable.fundingType } : {}),
      ...(editable.isOnline !== undefined ? { is_online: editable.isOnline } : {}),
      ...(editable.applicationUrl !== undefined ? { enrol_url: editable.applicationUrl || null } : {}),
    };
    let { data, error }: { data: any[] | null; error: any } = await supabase.from('courses').update(v2Row).eq('id', courseId).select('id');
    if (error) {
      ({ data, error } = await supabase.from('courses').update(row).eq('id', courseId).select('id'));
    }
    if (error) throw error;
    if (!data?.length) throw new Error('Course could not be updated — it may not belong to your account.');
    storageService.editCourse(courseId, editable);
  },

  async deleteCourse(courseId: string): Promise<void> {
    if (!isSupabaseConfigured()) { storageService.deleteCourse(courseId); return; }
    const { data, error } = await supabase.from('courses').delete().eq('id', courseId).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Course not removed — it may not belong to your account.');
    storageService.deleteCourse(courseId);
  },

  // ==========================================
  // 8 & 9. CONVERSATIONS & MESSAGES
  // ==========================================
  async getConversations(userId?: string): Promise<Conversation[]> {
    if (!isSupabaseConfigured()) {
      return storageService.getConversations();
    }
    try {
      const targetUserId = await resolveAuthUserId(userId);

      const { data, error } = await supabase
        .from('conversations')
        .select('id,participant_ids,last_message_text,last_message_time,unread_count,created_at,updated_at,hidden_for,context_tag,context_type')
        .contains('participant_ids', [targetUserId])
        .order('updated_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      if (data) {
        const visible = data.filter((r: any) => !(r.hidden_for || []).includes(targetUserId));
        const profiles = await fetchPublicProfiles(visible.flatMap((r: any) => r.participant_ids || []));
        return visible.map((r: any) => ({
          id: r.id,
          participantIds: r.participant_ids || [],
          participantNames: Object.fromEntries((r.participant_ids || []).map((id: string) => [id, profiles.get(id)?.name || 'Tradesperson'])),
          participantAvatars: Object.fromEntries((r.participant_ids || []).map((id: string) => [id, profiles.get(id)?.avatar_url || ''])),
          participantTrades: Object.fromEntries((r.participant_ids || []).map((id: string) => [id, profiles.get(id)?.trade || 'Trade Pro'])),
          lastMessage: r.last_message_text || 'Active conversation',
          lastMessageTime:
            r.last_message_time || r.updated_at
              ? new Date(r.last_message_time || r.updated_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'Recently',
          unreadCount: r.unread_count || 0,
          contextTag: r.context_tag || undefined,
          contextType: r.context_type || 'general',
        }));
      }
    } catch (err) {
      console.warn('[Supabase] Error fetching conversations:', err);
    }
    return storageService.getConversations();
  },

  async getMessagesPage(conversationId: string, page?: PageParams): Promise<Page<ChatMessage>> {
    const { limit, offset } = normalizePageParams(page, MESSAGES_PAGE_SIZE);
    if (!isSupabaseConfigured()) {
      return sliceLatestPage(storageService.getMessages(conversationId), { limit, offset }, MESSAGES_PAGE_SIZE);
    }
    try {
      // Latest page first (desc + range), then reversed for display.
      const { data, error } = await supabase
        .from('messages')
        .select(MESSAGE_COLUMNS)
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      if (data) {
        const senders = await fetchPublicProfiles(data.map((m: any) => m.sender_id));
        const messages = data
          .map((m: any) => ({
            id: m.id,
            conversationId: m.conversation_id,
            senderId: m.sender_id,
            senderName: senders.get(m.sender_id)?.name || 'Trader',
            senderAvatar:
              senders.get(m.sender_id)?.avatar_url ||
              '',
            text: m.deleted_at ? 'This message was deleted' : m.text,
            editedAt: m.edited_at || undefined,
            deletedAt: m.deleted_at || undefined,
            createdAt: new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isRead: true,
            attachedItemTitle: m.attached_tool_name || undefined,
            attachedJobTitle: m.attached_job_title || undefined,
          }))
          .reverse();
        return makePage(messages, { limit, offset }, { defaultLimit: MESSAGES_PAGE_SIZE });
      }
    } catch (err) {
      console.warn('[Supabase] Error fetching messages:', err);
    }
    return sliceLatestPage(storageService.getMessages(conversationId), { limit, offset }, MESSAGES_PAGE_SIZE);
  },

  async getMessages(conversationId: string, page?: PageParams): Promise<ChatMessage[]> {
    return (await this.getMessagesPage(conversationId, page)).items;
  },

  async sendMessage(
    conversationId: string,
    senderId: string,
    text: string,
    attachedItem?: { id: string; title: string },
    attachedJob?: { id: string; title: string },
    recipientId?: string
  ): Promise<ChatMessage> {
    const currentSenderId = await resolveAuthUserId(senderId);
    const localMsg = storageService.sendMessage(conversationId, currentSenderId, text, attachedItem, attachedJob);
    if (!isSupabaseConfigured()) return localMsg;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(conversationId);
    try {
      let serverConvId = conversationId;
      let participants: string[] = [];
      if (isUuid) {
        const { data: convData } = await supabase.from('conversations').select('participant_ids,hidden_for').eq('id', conversationId).maybeSingle();
        participants = convData?.participant_ids || [];
      } else {
        // Local-only conversation: create/find the server row so the other
        // person actually receives the message, then rekey the local copy.
        const localConv = storageService.getConversations().find((c) => c.id === conversationId);
        participants = (localConv?.participantIds || []).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
        if (!participants.includes(currentSenderId)) participants.unshift(currentSenderId);
        if (participants.length >= 2) {
          const { data: existing } = await supabase.from('conversations').select('id,participant_ids')
            .contains('participant_ids', participants.slice(0, 2)).limit(10);
          const match = (existing || []).find((c: any) => (c.participant_ids || []).length === participants.length);
          if (match) serverConvId = match.id;
          else {
            const { data: created, error } = await supabase.from('conversations')
              .insert({ participant_ids: participants, context_tag: localConv?.contextTag || null, context_type: localConv?.contextType || 'general' })
              .select('id').single();
            if (error) throw error;
            serverConvId = created.id;
          }
          storageService.rekeyConversation(conversationId, serverConvId);
          localMsg.conversationId = serverConvId;
        }
      }
      const targetRecipientId = recipientId || participants.find((id) => id !== currentSenderId) || currentSenderId;
      if (/^[0-9a-f-]{36}$/i.test(serverConvId)) {
        const { data: inserted, error } = await supabase.from('messages').insert({
          conversation_id: serverConvId, sender_id: currentSenderId, recipient_id: targetRecipientId, text,
          attached_tool_name: attachedItem?.title || null, attached_job_title: attachedJob?.title || null,
        }).select('id').single();
        if (error) throw error;
        if (inserted?.id) localMsg.id = inserted.id;
        await supabase.from('conversations').update({
          last_message_text: text, last_message_time: new Date().toISOString(), updated_at: new Date().toISOString(), hidden_for: [],
        }).eq('id', serverConvId);
      }
    } catch (err) {
      console.error('[Supabase] Error sending message:', err);
    }
    return localMsg;
  },

  async editMessage(conversationId: string, messageId: string, text: string): Promise<void> {
    storageService.editMessage(conversationId, messageId, text);
    if (!isSupabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(messageId)) return;
    const { data, error } = await supabase.from('messages')
      .update({ text, edited_at: new Date().toISOString() }).eq('id', messageId).is('deleted_at', null).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Message could not be edited — you can only edit your own messages.');
  },

  async deleteMessage(conversationId: string, messageId: string): Promise<void> {
    storageService.deleteMessage(conversationId, messageId);
    if (!isSupabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(messageId)) return;
    const { data, error } = await supabase.from('messages')
      .update({ text: 'This message was deleted', deleted_at: new Date().toISOString() }).eq('id', messageId).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Message could not be deleted — you can only delete your own messages.');
  },

  /** Delete a conversation for yourself only; the other person keeps theirs. */
  async deleteConversationForSelf(conversationId: string): Promise<void> {
    storageService.deleteConversation(conversationId);
    if (!isSupabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(conversationId)) return;
    const uid = await resolveAuthUserId();
    const { data: conv } = await supabase.from('conversations').select('hidden_for').eq('id', conversationId).maybeSingle();
    const hidden = Array.from(new Set([...(conv?.hidden_for || []), uid]));
    const { error } = await supabase.from('conversations').update({ hidden_for: hidden }).eq('id', conversationId);
    if (error) throw error;
  },

  async getNotifications(): Promise<AppNotification[]> {
    if (!isSupabaseConfigured()) return [];
    // Generate any expiry/overdue notifications due (deduped server-side).
    try { await supabase.rpc('check_my_expiries'); } catch { /* non-fatal */ }
    const { data, error } = await supabase.from('notifications')
      .select('id,type,title,body,link_type,link_id,is_read,created_at')
      .order('created_at', { ascending: false }).limit(50);
    if (error) { console.warn('[Supabase] notifications:', error.message); return []; }
    return (data || []).map((n: any) => ({
      id: n.id, type: n.type, title: n.title, body: n.body,
      linkType: n.link_type || undefined, linkId: n.link_id || undefined,
      isRead: Boolean(n.is_read), createdAt: n.created_at,
    }));
  },

  async markNotificationsRead(ids?: string[]): Promise<void> {
    if (!isSupabaseConfigured()) return;
    let q = supabase.from('notifications').update({ is_read: true }).eq('is_read', false);
    if (ids?.length) q = q.in('id', ids);
    await q;
  },

  async reportStolenSighting(alertId: string, input: {
    locationTown: string; locationText: string; details: string;
    contactPhone: string; shareContact: boolean;
  }): Promise<{ conversationId: string; ownerNotified: boolean }> {
    if (!isSupabaseConfigured() || !/^[0-9a-f-]{36}$/i.test(alertId)) {
      storageService.reportSighting(alertId);
      return { conversationId: '', ownerNotified: false };
    }
    const { data, error } = await supabase.rpc('report_stolen_sighting', {
      p_alert_id: alertId, p_location_town: input.locationTown, p_location_text: input.locationText,
      p_details: input.details, p_contact_phone: input.contactPhone, p_share_contact: input.shareContact,
    });
    if (error) throw new Error(error.message || 'Sighting could not be reported.');
    return { conversationId: data?.conversation_id || '', ownerNotified: Boolean(data?.owner_notified) };
  },

  async getStolenSightings(alertId: string): Promise<StolenSighting[]> {
    if (!isSupabaseConfigured()) return [];
    const { data, error } = await supabase.from('stolen_sightings')
      .select('id,alert_id,reporter_id,location_town,location_text,details,contact_phone,share_contact,created_at')
      .eq('alert_id', alertId).order('created_at', { ascending: false }).limit(50);
    if (error) { console.warn('[Supabase] sightings:', error.message); return []; }
    const reporters = await fetchPublicProfiles((data || []).map((r: any) => r.reporter_id));
    return (data || []).map((r: any) => ({
      id: r.id, alertId: r.alert_id, reporterId: r.reporter_id,
      reporterName: reporters.get(r.reporter_id)?.name || 'Tradesperson',
      locationTown: r.location_town, locationText: r.location_text, details: r.details,
      contactPhone: r.contact_phone, shareContact: Boolean(r.share_contact), createdAt: r.created_at,
    }));
  },

// ==========================================
  // 10. STOLEN GEAR & VAN BREAK-IN RADAR
  // ==========================================
  async getStolenAlertsPage(page?: PageParams): Promise<Page<StolenGearAlert>> {
    const { limit, offset } = normalizePageParams(page);
    if (!isSupabaseConfigured()) {
      return slicePage(storageService.getStolenAlerts(), { limit, offset });
    }
    try {
      const { data, error } = await supabase
        .from('stolen_gear_alerts')
        .select(STOLEN_COLUMNS)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) throw error;
      if (data) {
        const reporters = await fetchPublicProfiles(data.map((r: any) => r.reporter_id));
        const alerts = data.map((r: any) => ({
          id: r.id,
          reporterId: r.reporter_id,
          reporterName: reporters.get(r.reporter_id)?.name || 'Tradesperson',
          reporterPhone: r.reporter_phone || '',
          reporterTrade: r.reporter_trade || reporters.get(r.reporter_id)?.trade || 'Electrician',
          itemTitle: r.item_title,
          category: 'Power Tools' as StolenGearAlert['category'],
          serialNumbers: r.serial_numbers || '',
          distinguishingMarks: r.distinguishing_marks || r.item_description || '',
          theftLocation: locationFromRow(
            { ...r, theft_location_county: r.theft_location_county || r.county },
            'theft_location_town',
            'theft_location_county'
          ),
          stolenDate: r.date_stolen
            ? new Date(r.date_stolen).toLocaleDateString()
            : new Date(r.created_at).toLocaleDateString(),
          stolenTime: new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          images: Array.isArray(r.images) ? r.images : [],
          tier: stolenTierFromDb(r.tier),
          urgency: r.urgency || 'CRITICAL',
          status: r.status || 'ACTIVE_ALERT',
          sightingsCount: r.sightings_count || 0,
          notifiedCount: r.notified_count ?? undefined,
        }));
        try {
          const dupes = tempDuplicatesOf(storageService.getStolenAlerts(), alerts as any);
          dupes.forEach((d) => storageService.deleteStolenAlert(d.id));
          // Server is truth: drop local copies of alerts deleted elsewhere
          // (e.g. admin/SQL cleanup) so the banner count can't go stale.
          if (offset === 0) storageService.replaceStolenAlerts(alerts as StolenGearAlert[]);
        } catch { /* best-effort */ }
        return makePage(alerts, { limit, offset });
      }
    } catch (err) {
      console.warn('[Supabase] Error fetching stolen alerts:', err);
    }
    return slicePage(storageService.getStolenAlerts(), { limit, offset });
  },

  async getStolenAlerts(page?: PageParams): Promise<StolenGearAlert[]> {
    return (await this.getStolenAlertsPage(page)).items;
  },

  async createStolenAlert(alertData: Partial<StolenGearAlert>): Promise<StolenGearAlert> {
    assertLiveNoDataUrl(alertData.images, 'stolen alert images');
    const reporterId = await resolveAuthUserId(alertData.reporterId);
    const currentUser = storageService.getCurrentUser();

    const payload = {
      ...alertData,
      reporterId,
      reporterName: alertData.reporterName || currentUser?.name || 'Tradesperson',
      reporterPhone: alertData.reporterPhone || currentUser?.phone || '',
      reporterTrade: alertData.reporterTrade || currentUser?.trade || 'Electrician',
    };

    const localAlert: StolenGearAlert = (storageService as any).createStolenAlert
      ? (storageService as any).createStolenAlert(payload)
      : ({ ...payload, id: `local_${Date.now()}` } as StolenGearAlert);

    if (!isSupabaseConfigured()) return localAlert;

    try {
      // Matches the exact columns required by your SQL schema check constraints
      const { data, error } = await supabase
        .from('stolen_gear_alerts')
        .insert({
          reporter_id: reporterId,
          reporter_phone: payload.reporterPhone || '',
          reporter_trade: payload.reporterTrade || 'Electrician',
          item_title: payload.itemTitle || 'Stolen Equipment',
          item_description: payload.distinguishingMarks || payload.itemTitle || 'No description provided',
          serial_numbers: payload.serialNumbers || null,
          distinguishing_marks: payload.distinguishingMarks || null,
          theft_location_town: payload.theftLocation?.town || 'Dublin City',
          theft_location_county: payload.theftLocation?.county || 'Dublin',
          county: payload.theftLocation?.county || 'Dublin',
          latitude: payload.theftLocation?.latitude ?? 53.3498,
          longitude: payload.theftLocation?.longitude ?? -6.2603,
          date_stolen: new Date().toISOString().split('T')[0],
          images: Array.isArray(payload.images) ? payload.images : [],
          tier: stolenTierToDb(payload.tier),
          urgency: payload.urgency || 'CRITICAL',
          status: payload.status || 'ACTIVE_ALERT',
        })
        .select()
        .single();

      if (error) {
        storageService.deleteStolenAlert(localAlert.id);
        throw new Error(error.message || 'Alert could not be broadcast. Please try again.');
      } else if (data && localAlert) {
        // Rekey the localStorage copy too — leaving the stolen_ temp id
        // in cache made Remove delete a non-existent server row.
        (storageService as any).rekeyLocalStolenAlert?.(localAlert.id, data.id);
        localAlert.id = data.id;
        // Notify every member in radius; count shown to the reporter.
        const { data: bcast, error: bErr } = await supabase.rpc('broadcast_stolen_alert', { p_alert_id: data.id });
        if (bErr) console.warn('[Supabase] broadcast notifications:', bErr.message);
        else localAlert.notifiedCount = bcast?.alerted ?? 0;
      }
    } catch (err) {
      console.warn('[Supabase] Stolen alert sync error:', err);
      throw err;
    }
    return localAlert;
  },

  async editStolenAlert(alertId: string, updatedData: Partial<StolenGearAlert>): Promise<void> {
    if (updatedData.images !== undefined) assertLiveNoDataUrl(updatedData.images, 'stolen alert images');
    if ((storageService as any).editStolenAlert) {
      (storageService as any).editStolenAlert(alertId, updatedData);
    }

    if (!isSupabaseConfigured()) return;

    try {
      const updatePayload: Record<string, any> = {};
      if (updatedData.itemTitle !== undefined) updatePayload.item_title = updatedData.itemTitle;
      if (updatedData.serialNumbers !== undefined) updatePayload.serial_numbers = updatedData.serialNumbers;
      if (updatedData.distinguishingMarks !== undefined) {
        updatePayload.distinguishing_marks = updatedData.distinguishingMarks;
        updatePayload.item_description = updatedData.distinguishingMarks;
      }
      if (updatedData.theftLocation?.town !== undefined) {
        updatePayload.theft_location_town = updatedData.theftLocation.town;
      }
      if (updatedData.theftLocation?.county !== undefined) {
        updatePayload.theft_location_county = updatedData.theftLocation.county;
        updatePayload.county = updatedData.theftLocation.county;
      }
      if (updatedData.status !== undefined) updatePayload.status = updatedData.status;
      if (updatedData.urgency !== undefined) updatePayload.urgency = updatedData.urgency;
      if (updatedData.tier !== undefined) updatePayload.tier = stolenTierToDb(updatedData.tier);
      if (updatedData.images !== undefined) updatePayload.images = updatedData.images;

      const { error } = await supabase
        .from('stolen_gear_alerts')
        .update(updatePayload)
        .eq('id', alertId);

      if (error) throw error;
    } catch (err) {
      console.warn('[Supabase] Error editing stolen alert:', err);
    }
  },

  async updateStolenAlert(alertId: string, updatedData: Partial<StolenGearAlert>): Promise<void> {
    return this.editStolenAlert(alertId, updatedData);
  },

  async updateStolenAlertStatus(
    alertId: string,
    status: 'ACTIVE_ALERT' | 'RECOVERED' | 'INVESTIGATING'
  ): Promise<void> {
    return this.editStolenAlert(alertId, { status: status as any });
  },

  async deleteStolenAlert(alertId: string): Promise<void> {
    if ((storageService as any).deleteStolenAlert) {
      (storageService as any).deleteStolenAlert(alertId);
    }
    if (!isSupabaseConfigured()) return;

    try {
      const { data, error } = await supabase.from('stolen_gear_alerts').delete().eq('id', alertId).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Alert not removed — you can only remove your own alerts.');
    } catch (err) {
      console.error('[Supabase] Error deleting stolen alert:', err);
      throw err;
    }
  },
  // ==========================================
  // 12. CERTIFICATIONS (credential records)
  // ==========================================
  async getCertifications(userId?: string): Promise<any[]> {
    if (!isSupabaseConfigured()) {
      return [];
    }
    try {
      // Only fall back to logged-in user if no specific userId was requested
      const targetUserId = userId || (await resolveAuthUserId());
      const { data, error } = await supabase
        .from('certifications')
        .select('id,user_id,cert_type,issued_date,expiry_date,verification_code,verified_by,created_at')
        .eq('user_id', targetUserId)
        .limit(100);
      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('[Supabase] Error fetching certifications:', err);
      return [];
    }
  },

  async addCertification(cert: {
    userId: string;
    certType: string;
    issuedDate: string;
    expiryDate: string;
    verificationCode: string;
    verifiedBy?: string;
  }): Promise<any> {
    if (!isSupabaseConfigured()) return null;
    try {
      const targetUserId = await resolveAuthUserId(cert.userId);

      const { data, error } = await supabase
        .from('certifications')
        .insert({
          user_id: targetUserId,
          cert_type: cert.certType,
          issued_date: cert.issuedDate,
          expiry_date: cert.expiryDate,
          verification_code: cert.verificationCode,
          verified_by: cert.verifiedBy || 'National Registry',
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      console.error('[Supabase] Error adding certification:', err);
      return null;
    }
  },

  // ==========================================
  // 13. SKILL ENDORSEMENTS
  // ==========================================
  async getSkillEndorsements(targetUserId: string): Promise<any[]> {
    if (!isSupabaseConfigured()) return [];
    try {
      const { data, error } = await supabase
        .from('skill_endorsements')
        .select(`
          id,target_user_id,skill,endorser_user_id,created_at,
          endorser:endorser_user_id (name, handle, trade, avatar_url)
        `)
        .eq('target_user_id', targetUserId)
        .limit(100);
      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('[Supabase] Error fetching skill endorsements:', err);
      return [];
    }
  },

  async endorseSkill(targetUserId: string, skill: string): Promise<boolean> {
    if (!isSupabaseConfigured()) return false;
    try {
      const endorserId = await resolveAuthUserId();
      if (!endorserId || endorserId === targetUserId) return false;

      const { error } = await supabase.from('skill_endorsements').insert({
        target_user_id: targetUserId,
        skill,
        endorser_user_id: endorserId,
      });
      if (error) throw error;
      return true;
    } catch (err) {
      console.warn('[Supabase] Error endorsing skill:', err);
      return false;
    }
  },

  // ==========================================
  // 14. CUSTOM GROUPS (Site Crews)
  // ==========================================
  async getCustomGroups(): Promise<any[]> {
    if (!isSupabaseConfigured()) return [];
    try {
      const { data, error } = await supabase.from('custom_groups').select('id,creator_id,name,description,member_user_ids,created_at').limit(100);
      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('[Supabase] Error fetching custom groups:', err);
      return [];
    }
  },

  async createCustomGroup(name: string, description: string, memberUserIds: string[] = []): Promise<any> {
    if (!isSupabaseConfigured()) return null;
    try {
      const creatorId = await resolveAuthUserId();
      const allMembers = Array.from(new Set([creatorId, ...memberUserIds]));
      const { data, error } = await supabase
        .from('custom_groups')
        .insert({
          creator_id: creatorId,
          name,
          description,
          member_user_ids: allMembers,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      console.error('[Supabase] Error creating custom group:', err);
      return null;
    }
  },

  // ==========================================
  // 15. SUBSCRIPTION TIERS
  // ==========================================
  async getSubscriptionTiers(): Promise<PricingTier[]> {
    if (!isSupabaseConfigured()) {
      return [];
    }
    try {
      const { data, error } = await supabase.from('subscription_tiers').select('id,name,price_euros,duration_days,features').limit(50);
      if (error) throw error;
      if (data && data.length > 0) {
        return data.map((r: any) => ({
          id: r.id,
          name: r.name,
          priceEuros: Number(r.price_euros),
          durationText: `${r.duration_days} Days`,
          features: Array.isArray(r.features) ? r.features : [],
        }));
      }
    } catch (err) {
      console.warn('[Supabase] Error fetching subscription tiers:', err);
    }
    return [];
  },

  // ==========================================
  // AVATAR STORAGE & UPLOAD
  // ==========================================
  async uploadAvatarPhoto(userId: string, fileOrUrl: File | string): Promise<string> {
    const targetUserId = await resolveAuthUserId(userId);
    let avatarUrl: string;
    if (typeof fileOrUrl === 'string') {
      // A URL may be stored as-is; embedded base64 may not (live).
      assertLiveNoDataUrl(fileOrUrl, 'avatar');
      avatarUrl = fileOrUrl;
    } else {
      const uploaded = await uploadImageFile(fileOrUrl, { maxDimension: 600, quality: 0.8 });
      avatarUrl = uploaded.url;
    }
    assertLiveNoDataUrl(avatarUrl, 'avatar');

    if (isSupabaseConfigured()) {
      const { error } = await supabase
        .from('profiles')
        .update({ avatar_url: avatarUrl })
        .eq('id', targetUserId);
      if (error) console.warn('[Supabase] Error updating profile avatar URL:', error.message);
    }

    const currentUser = storageService.getCurrentUser();
    if (currentUser.id === targetUserId) {
      storageService.updateCurrentUser({ ...currentUser, avatar: avatarUrl });
    }
    return avatarUrl;
  },

  // ==========================================
  // FULL TWO-WAY HYDRATION / SYNC
  // ==========================================
  async syncAllWithSupabase(): Promise<{ success: boolean; syncedAt: string; message: string }> {
    if (!isSupabaseConfigured()) {
      storageService.updateSyncTimestamp();
      return {
        success: true,
        syncedAt: storageService.getLastSyncTimestamp(),
        message: 'Running in Local-First offline cache mode (Supabase URL/Key not configured).',
      };
    }

    try {
      const [remotePosts, remoteJobs, remoteMarketplace] = await Promise.all([
        this.getPosts(),
        this.getJobs(),
        this.getMarketplaceItems(),
      ]);

      if (storageService.getAppMode() === 'live') {
        storageService.setLiveCache(remotePosts, remoteJobs, remoteMarketplace);
      }

      storageService.updateSyncTimestamp();
      return {
        success: true,
        syncedAt: storageService.getLastSyncTimestamp(),
        message: `Successfully synchronized ${remotePosts.length} posts, ${remoteJobs.length} jobs, and ${remoteMarketplace.length} classified items with Supabase.`,
      };
    } catch (err: any) {
      return {
        success: false,
        syncedAt: storageService.getLastSyncTimestamp(),
        message: `Sync failed: ${err.message || 'Network error'}`,
      };
    }
  },
};

export default supabaseService;