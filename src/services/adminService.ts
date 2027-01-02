import { freshAuthHeaders, throwIfSessionExpired } from './sessionToken';

/**
 * Typed client for the admin API. Every /api/admin/* call carries a fresh
 * Supabase access token (see sessionToken.ts); the server returns 403 for
 * signed-in non-admins, which surfaces here as AdminApiError with
 * status 403 so the dashboard can show its access-denied screen.
 */

export class AdminApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
  }
}

export interface LabelCount {
  label: string;
  count: number;
}

export interface AdminOverview {
  counts: {
    users: number;
    users7d: number;
    users30d: number;
    posts: number;
    jobs: number;
    classifieds: number;
    courses: number;
    messages: number;
    stolenAlerts: number;
    conversations: number;
    pendingVerifications?: number; suspended?: number; payingUsers?: number;
  };
  kpis?: { mrrCents: number; arrCents: number; revenue30Cents: number; revenueTotalCents: number;
    activePlans: LabelCount[]; founding: { claimed: number; places: number; left: number; percent?: number; months?: number; enabled?: boolean };
    stripeMode: string };
  revenueByDay?: { date: string; amountCents: number }[];
  recentActivity?: { kind: string; label: string; detail?: string; at: string | null }[];
  byTrade: LabelCount[];
  byStatus: LabelCount[];
  byCounty: LabelCount[];
  signupsByDay: { date: string; count: number }[];
  revenueByProduct: {
    productId: string;
    label: string;
    count: number;
    amountCents: number;
  }[];
}

export interface AdminPricingItem {
  product_id: string;
  label: string;
  amount_cents: number;
  currency: string;
  interval: string | null;
  active: boolean;
  vat_inclusive: boolean;
  tagline?: string;
  description?: string;
  duration_text?: string;
  benefits?: string[];
  tracked_benefits?: TrackedBenefit[];
  annual_months_free?: number;
  annual_enabled?: boolean;
  sort_order?: number;
}
export interface TrackedBenefit { product_id?: string; benefit_type: string; quantity: number; period: string; sort_order?: number; }

export interface AdminInvoice { id: string; number: string | null; date: string | null; amountCents: number; currency: string; status: string; description: string; pdfUrl: string | null; hostedUrl: string | null; receiptUrl: string | null; }
export interface AdminUser {
  id: string;
  name: string | null;
  email: string | null;
  trade: string | null;
  town: string | null;
  county: string | null;
  trade_status: string | null;
  premium_tier: string | null;
  business_tier: string | null;
  is_admin: boolean;
  is_suspended: boolean;
  provider_plan: string | null;
  provider_status: string | null; training_provider_category?: string|null; provider_org_name?: string|null; provider_email_domain?: string|null; provider_verification_details?: string|null; provider_billing_method?: string|null; supplier_type?: string|null; supplier_status?: string|null; company_name?: string|null; website?: string|null;
  is_founding?: boolean;
  credits?: { job_basic: number; ad_standard: number; class_boost: number };
  created_at: string | null;
}

export type AdminUserAction =
  | 'suspend'
  | 'unsuspend'
  | 'grant_premium'
  | 'revoke_premium'
  | 'grant_provider'
  | 'grant_business'
  | 'revoke_business'
  | 'revoke_provider'
  | 'verify_provider' | 'invoice_paid_provider'
  | 'reject_provider'
  | 'revoke_verification'
  | 'verify_supplier' | 'reject_supplier' | 'revoke_supplier_verification'
  | 'delete';

export type AdminContentType = 'posts' | 'jobs' | 'classifieds' | 'courses' | 'stolen';

/** Content rows differ per table; the dashboard renders known fields. */
export interface AdminContentItem {
  id: string | number;
  [key: string]: unknown;
}

export interface AdminProvider {
  id: string;
  name?: string | null;
  email?: string | null;
  trade?: string | null;
  town?: string | null;
  county?: string | null;
  provider_plan?: string | null;
  provider_status?: string | null; provider_expires_at?: string | null; provider_billing_method?: string | null; provider_org_name?: string | null; provider_email_domain?: string | null; provider_verification_details?: string | null; training_provider_category?: string | null; supplier_type?: string|null; supplier_status?: string|null; company_name?: string|null; website?: string|null;
  created_at?: string | null;
  [key: string]: unknown;
}

export interface AdminSettings {
  registration_open: boolean;
  maintenance_banner: string | null;
}

export interface AdminAuditEntry {
  id: string | number;
  admin_id: string | null;
  action: string;
  detail: unknown;
  created_at: string | null;
}

export interface AdminWipeResult {
  deleted: Record<string, unknown>;
}

async function adminRequest<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const headers: Record<string, string> = { ...(await freshAuthHeaders()) };
  let body: string | undefined;
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.body);
  }

  let res: Response;
  try {
    res = await fetch(path, { method: init?.method || 'GET', headers, body, cache: 'no-store' });
  } catch {
    throw new AdminApiError(0, 'Could not reach the server. Check your connection and try again.');
  }

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response; handled by status below */
  }

  if (!res.ok) {
    const message =
      (typeof data?.error === 'string' && data.error) ||
      (typeof data?.message === 'string' && data.message) ||
      `Request failed (${res.status}).`;
    // 401 (or a raw auth error) routes through the friendly
    // session-expired flow; 403 stays an AdminApiError so the
    // dashboard can distinguish "not an admin" from "signed out".
    if (res.status !== 403) throwIfSessionExpired(res.status, message);
    throw new AdminApiError(res.status, message);
  }
  return data as T;
}

function normalizeSettings(raw: any): AdminSettings {
  const s = raw?.settings ?? raw ?? {};
  const open = s.registration_open;
  const banner = s.maintenance_banner;
  return {
    // Fail open: anything that is not an explicit closed value keeps
    // registration available (matches the public-settings behaviour).
    registration_open: !(open === false || open === 'false' || open === 0 || open === '0'),
    maintenance_banner: typeof banner === 'string' && banner.trim() ? banner : null,
  };
}

/**
 * Public app settings (maintenance banner / registration open).
 * Fails open: any network or server error returns registration open
 * with no banner, so a settings outage never locks people out.
 */
export async function getPublicSettings(): Promise<AdminSettings> {
  try {
    const res = await fetch('/api/settings', { cache: 'no-store' });
    if (!res.ok) return { registration_open: true, maintenance_banner: null };
    return normalizeSettings(await res.json());
  } catch {
    return { registration_open: true, maintenance_banner: null };
  }
}

export interface OfferPlan { id?: string | null; slug: string; name: string; bannerText: string; percent: number; months: number; places: number; claimed: number; left: number; appliesTo: string[]; enabled: boolean; autoApply: boolean; isFounding: boolean; freeBoost?: boolean; }
export type FoundingState = OfferPlan & { freeBoost: boolean };
export interface BenefitPackage { slug: string; name: string; description: string; credit_type: string; quantity: number; period: string; duration_months: number; applies_to: string[]; active: boolean; }
export interface PromoCode { code: string; percent_off: number | null; free_month: boolean; max_uses: number | null; uses: number; expires_at: string | null; active: boolean; }

export const adminService = {
  getOffers(): Promise<{ founding: FoundingState; plans: OfferPlan[]; freeBoost: boolean; promos: PromoCode[]; benefitPackages?: BenefitPackage[] }> { return adminRequest('/api/admin/offers'); },
  updateOffers(body: Record<string, unknown>): Promise<{ founding: FoundingState; plans: OfferPlan[]; freeBoost: boolean }> { return adminRequest('/api/admin/offers', { method: 'PUT', body }); },
  saveOfferPlan(body: Record<string, unknown>): Promise<{ plans: OfferPlan[]; freeBoost: boolean }> { return adminRequest('/api/admin/offer-plans', { method: 'POST', body }); },
  deactivateOfferPlan(slug: string): Promise<{ plans: OfferPlan[]; freeBoost: boolean }> { return adminRequest(`/api/admin/offer-plans?slug=${encodeURIComponent(slug)}`, { method: 'DELETE' }); },
  saveBenefitPackage(body: Record<string, unknown>): Promise<{ packages: BenefitPackage[] }> { return adminRequest('/api/admin/benefit-packages', { method: 'POST', body }); },
  deleteBenefitPackage(slug: string): Promise<{ packages: BenefitPackage[] }> { return adminRequest(`/api/admin/benefit-packages?slug=${encodeURIComponent(slug)}`, { method: 'DELETE' }); },
  createPromo(body: Record<string, unknown>): Promise<unknown> { return adminRequest('/api/admin/promos', { method: 'POST', body }); },
  deactivatePromo(code: string): Promise<unknown> { return adminRequest(`/api/admin/promos?code=${encodeURIComponent(code)}`, { method: 'DELETE' }); },
  adjustCredits(userId: string, creditType: string, delta: number): Promise<{ left: number }> {
    return adminRequest(`/api/admin/users/${encodeURIComponent(userId)}/action`, { method: 'POST', body: { action: 'adjust_credits', credit_type: creditType, delta } });
  },
  getUserInvoices(userId: string): Promise<{ invoices: AdminInvoice[]; billing: Record<string, string> }> {
    return adminRequest(`/api/admin/users/${encodeURIComponent(userId)}/invoices`);
  },
  resendInvoice(userId: string, invoiceId: string, email?: string): Promise<{ email: string; method: string }> {
    return adminRequest(`/api/admin/users/${encodeURIComponent(userId)}/invoices/${encodeURIComponent(invoiceId)}/resend`, { method: 'POST', body: email ? { email } : {} });
  },
  setFounding(userId: string, founding: boolean): Promise<unknown> {
    return adminRequest(`/api/admin/users/${encodeURIComponent(userId)}/action`, { method: 'POST', body: { action: 'set_founding', founding } });
  },
  getOverview(): Promise<AdminOverview> {
    return adminRequest<AdminOverview>('/api/admin/overview');
  },

  async getPricing(): Promise<AdminPricingItem[]> {
    const data = await adminRequest<{ pricing: AdminPricingItem[] }>('/api/admin/pricing');
    return Array.isArray(data?.pricing) ? data.pricing : [];
  },

  updatePricing(item: {
    product_id: string;
    label: string;
    amount_cents: number;
    active: boolean;
    tagline?: string;
    description?: string;
    duration_text?: string;
    benefits?: string[];
    tracked_benefits?: TrackedBenefit[];
    annual_months_free?: number;
    annual_enabled?: boolean;
    sort_order?: number;
  }): Promise<unknown> {
    return adminRequest('/api/admin/pricing', { method: 'PUT', body: item });
  },

  async getUsers(query: string): Promise<{ users: AdminUser[]; plan_benefits: TrackedBenefit[] }> {
    const q = query.trim();
    const path = q ? `/api/admin/users?q=${encodeURIComponent(q)}` : '/api/admin/users';
    const data = await adminRequest<{ users: AdminUser[]; plan_benefits?: TrackedBenefit[] }>(path);
    return { users: Array.isArray(data?.users) ? data.users : [], plan_benefits: data?.plan_benefits || [] };
  },

  userAction(userId: string, action: AdminUserAction, plan?: string): Promise<unknown> {
    return adminRequest(`/api/admin/users/${encodeURIComponent(userId)}/action`, {
      method: 'POST',
      body: plan ? { action, plan } : { action },
    });
  },

  async getContent(type: AdminContentType): Promise<AdminContentItem[]> {
    const data = await adminRequest<{ items: AdminContentItem[] }>(
      `/api/admin/content?type=${encodeURIComponent(type)}`
    );
    return Array.isArray(data?.items) ? data.items : [];
  },

  contentAction(type: AdminContentType, id: string | number, action: string, extra?: { days?: number; title?: string; price?: number }): Promise<unknown> {
    return adminRequest('/api/admin/content/action', {
      method: 'POST',
      body: { type, id, action, ...(extra || {}) },
    });
  },

  setPlans(userId: string, plans: { premium_tier: string; business_tier: string; provider_plan: string; provider_verified: boolean; supplier_type?: string; supplier_verified?: boolean }): Promise<unknown> {
    return adminRequest(`/api/admin/users/${encodeURIComponent(userId)}/action`, {
      method: 'POST',
      body: { action: 'set_plans', ...plans },
    });
  },

  async getVerifications(): Promise<AdminProvider[]> {
    const data = await adminRequest<{ providers: AdminProvider[] }>('/api/admin/verifications');
    return Array.isArray(data?.providers) ? data.providers : [];
  },

  async getSettings(): Promise<AdminSettings> {
    return normalizeSettings(await adminRequest('/api/admin/settings'));
  },

  updateSetting(key: 'registration_open' | 'maintenance_banner', value: boolean | string | null): Promise<unknown> {
    return adminRequest('/api/admin/settings', { method: 'PUT', body: { key, value } });
  },

  async getAudit(): Promise<AdminAuditEntry[]> {
    const data = await adminRequest<{ entries: AdminAuditEntry[] }>('/api/admin/audit');
    return Array.isArray(data?.entries) ? data.entries : [];
  },

  bulkUsers(ids: string[], action: string, plan?: string): Promise<{ done: number; skipped: number }> {
    return adminRequest('/api/admin/users/bulk', { method: 'POST', body: { ids, action, plan } });
  },
  bulkContent(type: AdminContentType, ids: string[], action: string): Promise<{ done: number; total: number }> {
    return adminRequest('/api/admin/content/bulk', { method: 'POST', body: { type, ids, action } });
  },
  getHealth(): Promise<any> { return adminRequest('/api/admin/health'); },
  async getAuditSearch(q: string): Promise<AdminAuditEntry[]> {
    const data = await adminRequest<{ entries: AdminAuditEntry[] }>(`/api/admin/audit?q=${encodeURIComponent(q)}`);
    return Array.isArray(data?.entries) ? data.entries : [];
  },
  wipeTestData(): Promise<AdminWipeResult> {
    return adminRequest<AdminWipeResult>('/api/admin/wipe', {
      method: 'POST',
      body: { confirm: 'WIPE' },
    });
  },
};
