import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Ban,
  Crown,
  Euro,
  FileText,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Rocket,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { PlanCard } from './PlanCard';
import { groupPlans, sortPlans, planTypeGroupLabel } from '../utils/planOrdering';
import { AutoGrowTextarea } from './AutoGrowTextarea';
import { supabase } from '../services/supabaseClient';
import { SessionExpiredError } from '../services/sessionToken';
import {
  AdminApiError,
  adminService,
  type AdminAuditEntry,
  type AdminContentItem,
  type AdminContentType,
  type AdminOverview,
  type AdminPricingItem,
  type AdminProvider,
  type AdminSettings,
  type AdminUser,
  type AdminUserAction,
  type TrackedBenefit,
  type LabelCount,
} from '../services/adminService';

type TabId = 'overview' | 'prices' | 'users' | 'content' | 'verifications' | 'reviews' | 'system' | 'audit';
type Gate = 'checking' | 'ok' | 'denied' | 'signed-out';

const TABS: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'prices', label: 'Prices', icon: <Euro className="w-4 h-4" /> },
  { id: 'users', label: 'Users', icon: <Users className="w-4 h-4" /> },
  { id: 'content', label: 'Content', icon: <FileText className="w-4 h-4" /> },
  { id: 'verifications', label: 'Verifications', icon: <BadgeCheck className="w-4 h-4" /> },
  { id: 'reviews', label: 'Reviews', icon: <Star className="w-4 h-4" /> },
  { id: 'system', label: 'System', icon: <Settings className="w-4 h-4" /> },
  { id: 'audit', label: 'Audit log', icon: <ScrollText className="w-4 h-4" /> },
];

const CONTENT_TYPES: { id: AdminContentType; label: string }[] = [
  { id: 'posts', label: 'Posts' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'classifieds', label: 'Classifieds' },
  { id: 'courses', label: 'Courses' },
  { id: 'stolen', label: 'Stolen alerts' },
];

// Grantable plans by group. Values are the tier ids stored on profiles;
// labels are what Declan sees. Premium = premium_tier, Business =
// business_tier, Provider = provider_plan (course listing).
const PLAN_GROUPS: { label: string; action: 'grant_premium' | 'grant_business' | 'grant_provider'; plans: { value: string; label: string }[] }[] = [
  { label: 'Premium plans', action: 'grant_premium', plans: [
    { value: 'apprentice_sponsor', label: 'Supporter' },
    { value: 'master_contractor', label: 'Master Contractor' },
  ] },
  { label: 'Business plans', action: 'grant_business', plans: [
    { value: 'employer_pro', label: 'Employer Pro' },
    { value: 'manufacturer_showcase', label: 'Manufacturer Showcase' },
  ] },
  { label: 'Training provider plans', action: 'grant_provider', plans: [
    { value: 'provider_public', label: 'Training Provider — Public / Reduced Rate' },
    { value: 'provider_private', label: 'Training Provider — Private' },
  ] },
];
const ALL_GRANT_PLANS = PLAN_GROUPS.flatMap((g) => g.plans);
const OFFER_PRODUCT_OPTIONS = [
  { id: 'bus_tier_2', label: 'Employer Pro' }, { id: 'bus_tier_3', label: 'Manufacturer Showcase' },
  { id: 'provider_public', label: 'Provider — Public/Reduced' }, { id: 'provider_private', label: 'Provider — Private' },
  { id: 'apprentice_sponsor', label: 'Supporter' }, { id: 'master_contractor', label: 'Master Contractor' },
];
const planLabel = (value: string | null | undefined): string =>
  ALL_GRANT_PLANS.find((p) => p.value === value)?.label || (value ? value.replace(/_/g, ' ') : 'none');

// Professional names for tracked benefit types — internal codes
// (job_basic, class_boost, badge…) are never shown in admin or the app.
const BENEFIT_TYPE_LABELS: Record<string, string> = {
  job_basic: 'Free Basic job postings',
  job_priority: 'Free Priority job listings',
  ad_standard: 'Free Standard feed ads',
  ad_featured: 'Free Featured feed ads',
  class_boost: 'Free classified boosts',
  course_unlimited: 'Unlimited course listings',
  course_monthly: 'Course listings per month',
  stolen_regional: 'Free regional stolen-gear alerts',
  search_priority: 'Featured placement in people search (days)',
  extra_photos: 'Extra photos per classified listing',
  profile_views: 'Profile view count',
  verified_badge: 'Verified badge after admin verification',
  badge: 'Profile badge',
  none: 'No tracked benefit',
};
const benefitTypeLabel = (type: string | null | undefined): string =>
  BENEFIT_TYPE_LABELS[type || ''] || 'Included benefit';
const benefitRuleText = (type: string, quantity: number, period: string): string =>
  ['course_unlimited', 'profile_views', 'verified_badge', 'badge', 'none'].includes(type)
    ? benefitTypeLabel(type)
    : `${quantity} × ${benefitTypeLabel(type).toLowerCase()} per ${period === 'year' ? 'year' : period === 'once' ? 'once' : 'month'}`;
const humanize = (value: string | null | undefined): string =>
  value ? value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '';

function errMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function formatMoneyCents(cents: number, currency = 'EUR'): string {
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `€${(cents / 100).toFixed(2)}`;
  }
}

function textValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** Editable price row: amount kept as a euro string while typing. */
interface PriceRow extends AdminPricingItem {
  amountEuros: string;
  /** Benefit lines as typed (one per line) — exactly what users see. */
  benefitsText: string;
}

interface ConfirmState {
  title: string;
  body: string;
  confirmLabel: string;
  /** When set, the admin must type this exact word to confirm. */
  typed?: string;
  action: () => Promise<void>;
}

const Breakdown: React.FC<{ title: string; items: LabelCount[] }> = ({ title, items }) => {
  const { isDark } = useTheme();
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className={`rounded-2xl border p-4 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'}`}>
      <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-3">{title}</h3>
      {items.length === 0 ? (
        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>No data yet.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.label} className="text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold truncate">{item.label || 'Unknown'}</span>
                <span className="font-mono font-bold shrink-0">{item.count}</span>
              </div>
              <div className={`h-1.5 rounded-full mt-1 ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                <div
                  className="h-1.5 rounded-full bg-amber-500"
                  style={{ width: `${Math.max(2, Math.round((item.count / max) * 100))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const SignupsChart: React.FC<{ data: { date: string; count: number }[] }> = ({ data }) => {
  const { isDark } = useTheme();
  if (data.length === 0) {
    return <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>No signups recorded yet.</p>;
  }
  const max = Math.max(1, ...data.map((d) => d.count));
  const barSlot = 36;
  const width = Math.max(360, data.length * barSlot);
  const height = 200;
  const baseline = 140;
  const chartHeight = 110;
  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        aria-label={`Signups by day, peak ${max} in one day`}
        className="max-w-none"
      >
        <line x1="0" y1={baseline} x2={width} y2={baseline} stroke={isDark ? '#334155' : '#cbd5e1'} strokeWidth="1" />
        {data.map((d, i) => {
          const h = Math.max(d.count > 0 ? 3 : 0, Math.round((d.count / max) * chartHeight));
          const x = i * barSlot + 6;
          const label = d.date ? d.date.slice(5) : '';
          return (
            <g key={`${d.date}-${i}`}>
              <rect x={x} y={baseline - h} width={barSlot - 12} height={h} rx="3" fill="#f59e0b">
                <title>{`${d.date}: ${d.count} signup${d.count === 1 ? '' : 's'}`}</title>
              </rect>
              <text x={x + (barSlot - 12) / 2} y={baseline - h - 4} textAnchor="middle" fontSize="10" fill={isDark ? '#e2e8f0' : '#334155'}>
                {d.count}
              </text>
              <text
                x={x + (barSlot - 12) / 2}
                y={baseline + 12}
                textAnchor="end"
                fontSize="9"
                fill={isDark ? '#94a3b8' : '#64748b'}
                transform={`rotate(-35 ${x + (barSlot - 12) / 2} ${baseline + 12})`}
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const priceCategory = (id: string): string =>
  id.startsWith('job_') ? 'Jobs' : id.startsWith('class_') ? 'Classifieds' : id.startsWith('ad_') ? 'Ads' : ['homeowner_free','bus_tier_2','bus_tier_3','apprentice_sponsor','master_contractor','provider_public','provider_private'].includes(id) ? 'Subscriptions' : 'Other';

export const AdminDashboard: React.FC<{ isAuthenticated: boolean }> = ({ isAuthenticated }) => {
  const { isDark } = useTheme();
  const [tab, setTab] = useState<TabId>('overview');
  const [gate, setGate] = useState<Gate>(isAuthenticated ? 'checking' : 'signed-out');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Overview
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Prices
  const [priceRows, setPriceRows] = useState<PriceRow[] | null>(null);
  // Plan names come from the pricing table (what users see); static labels
  // are only a fallback before prices load.
  const livePlanLabel = (value: string | null | undefined): string => {
    const productId = value === 'employer_pro' ? 'bus_tier_2' : value === 'manufacturer_showcase' ? 'bus_tier_3' : value;
    return (priceRows || []).find((r) => r.product_id === productId)?.label || planLabel(value);
  };
  const [pricesLoading, setPricesLoading] = useState(false);
  const [pricesError, setPricesError] = useState<string | null>(null);

  // Users
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [planBenefits, setPlanBenefits] = useState<TrackedBenefit[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [planByUser, setPlanByUser] = useState<Record<string, string>>({});
  const [openUser, setOpenUser] = useState<string | null>(null);
  const [priceQuery, setPriceQuery] = useState('');
  const [openPriceGroups, setOpenPriceGroups] = useState<Record<string, boolean>>({ Subscriptions: true });
  const [savedWas, setSavedWas] = useState<Record<string, number>>({});
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<Record<string, { premium_tier: string; business_tier: string; provider_plan: string; provider_verified: boolean; supplier_type: string; supplier_verified: boolean }>>({});
  const [openContent, setOpenContent] = useState<string | null>(null);
  const [contentEdit, setContentEdit] = useState<Record<string, { title: string; price: string }>>({});
  const [userInvoices, setUserInvoices] = useState<Record<string, any[] | 'loading'>>({});

  // Content
  const [contentType, setContentType] = useState<AdminContentType>('posts');
  const [contentItems, setContentItems] = useState<AdminContentItem[] | null>(null);
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);

  // Verifications
  const [providers, setProviders] = useState<AdminProvider[] | null>(null);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [providersError, setProvidersError] = useState<string | null>(null);
  const [adminReviews, setAdminReviews] = useState<any[] | null>(null);
  const loadAdminReviews = async () => {
    const { data, error } = await supabase.rpc('admin_list_reviews');
    if (error) { setNotice(error.message); return; }
    setAdminReviews(data || []);
  };
  const moderateReview = async (id: string, action: string) => {
    const { data, error } = await supabase.rpc('admin_moderate_review', { p_id: id, p_action: action });
    if (error || !data) { setNotice(error?.message || 'Moderation failed.'); return; }
    setNotice(`Review ${action.replace('_', ' ')} done.`);
    await loadAdminReviews();
  };

  // System
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [bannerDraft, setBannerDraft] = useState('');
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [wipeText, setWipeText] = useState('');
  const [wipeResult, setWipeResult] = useState<Record<string, unknown> | null>(null);
  const [offers, setOffers] = useState<any>(null);
  const [promoDraft, setPromoDraft] = useState({ code: '', percent_off: '50', free_month: false, max_uses: '', expires_at: '' });
  const [newPlan, setNewPlan] = useState({ name: '', banner_text: '', percent: '25', months: '6', places: '50' });
  const [newPkg, setNewPkg] = useState({ name: '', description: '', credit_type: 'job_basic', quantity: '1', period: 'month', duration_months: '0', applies_to: ['bus_tier_2'] as string[] });

  // Audit
  const [audit, setAudit] = useState<AdminAuditEntry[] | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [userFilter, setUserFilter] = useState('all');
  const [userSort, setUserSort] = useState('newest');
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [contentQuery, setContentQuery] = useState('');
  const [contentStatus, setContentStatus] = useState('all');
  const [selectedContent, setSelectedContent] = useState<string[]>([]);
  const [auditQuery, setAuditQuery] = useState('');
  const [health, setHealth] = useState<any>(null);
  const [verifyFilter, setVerifyFilter] = useState('pending');
  const [showPricePreview, setShowPricePreview] = useState(true);

  const card = `rounded-2xl border p-4 sm:p-5 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'}`;
  const inputBase = `min-h-[44px] px-3 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-amber-500 ${
    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
  }`;
  const input = `w-full ${inputBase}`;
  const btn = `inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
    isDark ? 'bg-slate-800 border-slate-700 text-slate-200 hover:border-amber-500/60' : 'bg-slate-100 border-slate-300 text-slate-800 hover:border-amber-500'
  }`;
  const primaryBtn =
    'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-400 text-slate-950 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  const dangerBtn =
    'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(t);
  }, [notice]);

  const openConfirm = (state: ConfirmState) => {
    setConfirm(state);
    setConfirmText('');
    setConfirmError(null);
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setConfirmBusy(true);
    setConfirmError(null);
    try {
      await confirm.action();
      setConfirm(null);
    } catch (err) {
      setConfirmError(errMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  };

  const loadOverview = async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await adminService.getOverview();
      setOverview(data);
      setGate('ok');
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 403) {
        setGate('denied');
      } else if (err instanceof SessionExpiredError || (err instanceof AdminApiError && err.status === 401)) {
        setGate('signed-out');
      } else {
        // Non-auth failure: still let the admin into the other tabs.
        setGate('ok');
        setOverviewError(errMessage(err));
      }
    } finally {
      setOverviewLoading(false);
    }
  };

  const loadPrices = async () => {
    setPricesLoading(true);
    setPricesError(null);
    try {
      const pricing = await adminService.getPricing();
      setPriceRows(pricing.map((p) => ({ ...p, amountEuros: (p.amount_cents / 100).toFixed(2), benefitsText: (p.benefits || []).join('\n') })));
    } catch (err) {
      setPricesError(errMessage(err));
    } finally {
      setPricesLoading(false);
    }
  };

  const loadUsers = async (query: string) => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const r = await adminService.getUsers(query); setUsers(r.users); setPlanBenefits(r.plan_benefits);
    } catch (err) {
      setUsersError(errMessage(err));
    } finally {
      setUsersLoading(false);
    }
  };

  const loadContent = async (type: AdminContentType) => {
    setContentLoading(true);
    setContentError(null);
    try {
      setContentItems(await adminService.getContent(type));
    } catch (err) {
      setContentError(errMessage(err));
      setContentItems([]);
    } finally {
      setContentLoading(false);
    }
  };

  const loadProviders = async () => {
    setProvidersLoading(true);
    setProvidersError(null);
    try {
      setProviders(await adminService.getVerifications());
    } catch (err) {
      setProvidersError(errMessage(err));
    } finally {
      setProvidersLoading(false);
    }
  };

  const loadSettings = async () => {
    setSettingsLoading(true);
    setSettingsError(null);
    try {
      const s = await adminService.getSettings();
      setSettings(s);
      setBannerDraft(s.maintenance_banner || '');
      try { setOffers(await adminService.getOffers()); } catch { /* offers optional */ }
      try { setHealth(await adminService.getHealth()); } catch { setHealth(null); }
    } catch (err) {
      setSettingsError(errMessage(err));
    } finally {
      setSettingsLoading(false);
    }
  };

  const loadAudit = async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      setAudit(await adminService.getAudit());
    } catch (err) {
      setAuditError(errMessage(err));
    } finally {
      setAuditLoading(false);
    }
  };

  // Gate check: the overview call doubles as the admin check
  // (403 = signed in but not an admin, session error = signed out).
  useEffect(() => {
    if (!isAuthenticated) {
      setGate('signed-out');
      return;
    }
    void loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Lazy-load each section the first time its tab is opened.
  useEffect(() => {
    if (gate !== 'ok') return;
    if (tab === 'prices' && priceRows === null && !pricesLoading) void loadPrices();
    if (tab === 'users' && users === null && !usersLoading) void loadUsers('');
    if (tab === 'verifications' && providers === null && !providersLoading) void loadProviders();
    if (tab === 'system' && settings === null && !settingsLoading) void loadSettings();
    if (tab === 'audit' && audit === null && !auditLoading) void loadAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, gate]);

  useEffect(() => {
    if (gate === 'ok' && tab === 'content') void loadContent(contentType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, gate, contentType]);

  // Swap sort_order with the neighbouring plan in the same type group.
  // Price stays the primary order; sort_order breaks equal-price ties.
  const movePlanSort = (row: PriceRow, dir: -1 | 1) => {
    const subs = sortPlans((priceRows || []).filter((r) => priceCategory(r.product_id) === 'Subscriptions'),
      (r) => ({ productId: r.product_id, price: r.amount_cents, sortOrder: r.sort_order, name: r.label }));
    const i = subs.findIndex((r) => r.product_id === row.product_id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= subs.length) return;
    const other = subs[j];
    if (planTypeGroupLabel(other.product_id) !== planTypeGroupLabel(row.product_id)) return;
    const a = row.sort_order ?? 0; const b = other.sort_order ?? 0;
    setPriceRows((rows) => (rows || []).map((r) =>
      r.product_id === row.product_id ? { ...r, sort_order: a === b ? b + dir : b }
      : r.product_id === other.product_id ? { ...r, sort_order: a } : r));
    setNotice(`Display order updated for ${row.label} — Save each plan to publish. Plans stay grouped by type, cheapest first; display order breaks price ties.`);
  };

  const savePrice = async (row: PriceRow) => {
    const euros = Number(row.amountEuros);
    if (!row.label.trim()) {
      setPricesError(`Label for ${row.product_id} cannot be empty.`);
      return;
    }
    if (!Number.isFinite(euros) || euros < 0) {
      setPricesError(`Amount for ${row.product_id} must be €0 or more.`);
      return;
    }
    setBusy(`price:${row.product_id}`);
    setPricesError(null);
    try {
      await adminService.updatePricing({
        product_id: row.product_id,
        label: row.label.trim(),
        amount_cents: Math.round(euros * 100),
        active: row.active,
        tagline: row.tagline || '',
        description: row.description || '',
        duration_text: row.duration_text || '',
        benefits: row.benefitsText.split('\n').map(b => b.trim()).filter(Boolean),
        tracked_benefits: row.tracked_benefits || [],
        annual_months_free: row.annual_months_free ?? 2,
        annual_enabled: row.annual_enabled !== false,
        sort_order: row.sort_order ?? 0,
      });
      setSavedWas((prev) => ({ ...prev, [row.product_id]: row.amount_cents }));
      setNotice(`Saved ${row.label.trim()} at ${formatMoneyCents(Math.round(euros * 100), row.currency || 'EUR')} (was ${formatMoneyCents(row.amount_cents, row.currency || 'EUR')}).`);
      await loadPrices();
    } catch (err) {
      setPricesError(errMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const runUserAction = async (user: AdminUser, action: AdminUserAction) => {
    const selectedPlan = planByUser[user.id] || 'master_contractor';
    const group = PLAN_GROUPS.find((g) => g.action === action);
    const plan = group?.plans.some((p) => p.value === selectedPlan) ? selectedPlan : group?.plans[0]?.value;
    setBusy(`user:${user.id}:${action}`);
    setUsersError(null);
    try {
      await adminService.userAction(user.id, action, plan);
      setNotice(`${action.replace(/_/g, ' ')} applied to ${user.name || user.email || user.id}.`);
      await loadUsers(userQuery);
      if (action === 'verify_provider' || action === 'reject_provider') setProviders(null);
    } catch (err) {
      setUsersError(errMessage(err));
      throw err;
    } finally {
      setBusy(null);
    }
  };

  const userSummary = (user: AdminUser): string => {
    const parts: string[] = [];
    if (user.business_tier && user.business_tier !== 'standard') parts.push(`${livePlanLabel(user.business_tier)} (business)`);
    if (user.premium_tier && user.premium_tier !== 'none') parts.push(`${livePlanLabel(user.premium_tier)} (premium)`);
    if (user.provider_plan && user.provider_plan !== 'none') parts.push(`${livePlanLabel(user.provider_plan)}${user.provider_status === 'verified' ? ' (verified)' : ' (verification pending)'}`);
    if (user.supplier_type) parts.push(`${user.company_name || user.name || 'Supplier'} — ${user.supplier_type}${user.supplier_status==='verified'?' (verified supplier)':' (supplier verification pending)'}`);
    if (user.is_founding) parts.push('Founding member');
    return parts.length ? parts.join(' + ') : 'Free user';
  };

  const savePlans = async (user: AdminUser) => {
    const draft = planDraft[user.id] || { premium_tier: user.premium_tier || 'none', business_tier: user.business_tier || 'standard', provider_plan: user.provider_plan || 'none', provider_verified: user.provider_status === 'verified', supplier_type: user.supplier_type || 'none', supplier_verified: user.supplier_status === 'verified' };
    setBusy(`user:${user.id}:set_plans`);
    try {
      await adminService.setPlans(user.id, draft);
      setNotice(`Plans updated for ${user.name || user.email}.`);
      await loadUsers(userQuery); setProviders(null);
    } catch (err) { setUsersError(errMessage(err)); } finally { setBusy(null); }
  };

  const runContentAction = async (item: AdminContentItem, action: string, extra?: { days?: number; title?: string; price?: number }) => {
    setBusy(`content:${String(item.id)}:${action}`);
    setContentError(null);
    try {
      await adminService.contentAction(contentType, item.id, action, extra);
      setNotice(`Content ${action} done.`);
      await loadContent(contentType);
    } catch (err) {
      setContentError(errMessage(err));
      throw err;
    } finally {
      setBusy(null);
    }
  };

  const runProviderAction = async (provider: AdminProvider, action: 'verify_provider' | 'invoice_paid_provider' | 'reject_provider' | 'revoke_verification' | 'verify_supplier' | 'reject_supplier' | 'revoke_supplier_verification') => {
    setBusy(`provider:${provider.id}:${action}`);
    setProvidersError(null);
    try {
      const result = await adminService.userAction(provider.id, action);
      const who = provider.name || provider.email || provider.id;
      const expiry = (result as { user?: { provider_expires_at?: string | null } } | null)?.user?.provider_expires_at;
      const messages: Record<typeof action, string> = {
        verify_provider: `Verified ${who}.`,
        invoice_paid_provider: `Invoice/PO marked paid for ${who} — provider plan active${expiry ? ` until ${formatDate(expiry)}` : ' for 12 months'}. Verification unchanged.`,
        reject_provider: `Rejected ${who} as a provider.`,
        revoke_verification: `Verification revoked for ${who}.`,
        verify_supplier: `Supplier verified: ${who}.`,
        reject_supplier: `Supplier rejected: ${who}.`,
        revoke_supplier_verification: `Supplier verification revoked for ${who}.`,
      };
      setNotice(messages[action]);
      await loadProviders();
      setUsers(null);
    } catch (err) {
      setProvidersError(errMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const toggleRegistration = async () => {
    if (!settings) return;
    const next = !settings.registration_open;
    setBusy('settings:registration');
    setSettingsError(null);
    try {
      await adminService.updateSetting('registration_open', next);
      setSettings({ ...settings, registration_open: next });
      setNotice(next ? 'Registration is now open.' : 'Registration is now closed.');
    } catch (err) {
      setSettingsError(errMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const saveBanner = async () => {
    if (!settings) return;
    const value = bannerDraft.trim() ? bannerDraft.trim() : null;
    setBusy('settings:banner');
    setSettingsError(null);
    try {
      await adminService.updateSetting('maintenance_banner', value);
      setSettings({ ...settings, maintenance_banner: value });
      setNotice(value ? 'Maintenance banner saved.' : 'Maintenance banner cleared.');
    } catch (err) {
      setSettingsError(errMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const runWipe = async () => {
    setBusy('system:wipe');
    setSettingsError(null);
    try {
      const result = await adminService.wipeTestData();
      setWipeResult(result?.deleted || {});
      setWipeText('');
      setNotice('Test-data wipe complete.');
      // Counts and lists are stale now; force reloads.
      setUsers(null);
      setProviders(null);
      setAudit(null);
      setContentItems(null);
      void loadOverview();
    } catch (err) {
      setSettingsError(errMessage(err));
      throw err;
    } finally {
      setBusy(null);
    }
  };

  const shell = (children: React.ReactNode) => (
    <div className={`min-h-screen font-sans ${isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'}`}>
      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-4">{children}</div>
    </div>
  );

  const header = (
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">Crafted Admin</h1>
          <p className={`text-xs ${muted}`}>Platform overview, pricing, users, content and system controls.</p>
        </div>
      </div>
      <a href="/" className={btn}>
        <ArrowLeft className="w-4 h-4" /> Back to app
      </a>
    </div>
  );

  if (gate === 'checking') {
    return shell(
      <>
        {header}
        <div className={`${card} flex items-center gap-3 text-sm`}>
          <RefreshCw className="w-5 h-5 animate-spin text-amber-500" />
          Checking admin access…
        </div>
      </>
    );
  }

  if (gate === 'signed-out') {
    return shell(
      <>
        {header}
        <div className={`${card} text-center space-y-3 py-10`}>
          <Lock className="w-10 h-10 mx-auto text-amber-500" />
          <h2 className="text-lg font-black">Sign in required</h2>
          <p className={`text-sm ${muted}`}>Sign in with an admin account to open the dashboard.</p>
          <a href="/" className={primaryBtn}>Go to sign in</a>
        </div>
      </>
    );
  }

  if (gate === 'denied') {
    return shell(
      <>
        {header}
        <div className={`${card} text-center space-y-3 py-10`}>
          <Ban className="w-10 h-10 mx-auto text-red-500" />
          <h2 className="text-lg font-black">Access denied</h2>
          <p className={`text-sm ${muted}`}>This account is not an admin, so the dashboard is unavailable.</p>
          <a href="/" className={primaryBtn}>Back to app</a>
        </div>
      </>
    );
  }

  const loadingBox = (label: string) => (
    <div className={`${card} flex items-center gap-3 text-sm`}>
      <RefreshCw className="w-5 h-5 animate-spin text-amber-500" /> {label}
    </div>
  );

  const errorBox = (message: string, retry: () => void) => (
    <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm space-y-3">
      <p className="flex items-start gap-2 font-semibold text-red-500">
        <AlertTriangle className="w-5 h-5 shrink-0" /> {message}
      </p>
      <button type="button" onClick={retry} className={btn}>
        <RefreshCw className="w-4 h-4" /> Try again
      </button>
    </div>
  );

  const downloadCsv = (name: string, rows: Record<string, unknown>[]) => {
    if (!rows.length) { setNotice('Nothing to export.'); return; }
    const cols = Object.keys(rows[0]);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const blob = new Blob([[cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
  };
  const visibleUsers = (users || []).filter(u => {
    const f = userFilter;
    if (f === 'all') return true;
    if (f === 'paying') return [u.premium_tier, u.business_tier, u.provider_plan].some(x => x && !['none','standard'].includes(x));
    if (f === 'free') return ![u.premium_tier, u.business_tier, u.provider_plan].some(x => x && !['none','standard'].includes(x));
    if (f === 'supplier') return !!u.supplier_type;
    if (f === 'provider') return !!u.provider_plan && u.provider_plan !== 'none';
    if (f === 'suspended') return u.is_suspended;
    if (f === 'founding') return !!u.is_founding;
    return [u.premium_tier, u.business_tier, u.provider_plan, u.trade, u.county].includes(f);
  }).sort((a,b) => userSort==='name' ? String(a.name).localeCompare(String(b.name)) : userSort==='oldest' ? String(a.created_at).localeCompare(String(b.created_at)) : String(b.created_at).localeCompare(String(a.created_at)));
  const visibleContent = (contentItems || []).filter(i => {
    const q = contentQuery.trim().toLowerCase();
    const matchQ = !q || JSON.stringify(i).toLowerCase().includes(q);
    const st = String(i.status || '');
    const matchS = contentStatus==='all' || (contentStatus==='draft' ? st==='draft' : contentStatus==='boosted' ? (i.is_boosted===true||i.is_featured===true) : st===contentStatus || (contentStatus==='active' && ['active','ACTIVE_ALERT'].includes(st)));
    return matchQ && matchS;
  });
  const counts = overview?.counts;
  const statCards: { label: string; value: number | undefined }[] = [
    { label: 'Users', value: counts?.users },
    { label: 'New users (7d)', value: counts?.users7d },
    { label: 'New users (30d)', value: counts?.users30d },
    { label: 'Posts', value: counts?.posts },
    { label: 'Jobs', value: counts?.jobs },
    { label: 'Classifieds', value: counts?.classifieds },
    { label: 'Courses', value: counts?.courses },
    { label: 'Messages', value: counts?.messages },
    { label: 'Stolen alerts', value: counts?.stolenAlerts },
    { label: 'Conversations', value: counts?.conversations },
    { label: 'Paying users', value: counts?.payingUsers },
    { label: 'Pending verifications', value: counts?.pendingVerifications },
    { label: 'Suspended', value: counts?.suspended },
  ];

  const contentTitle = (item: AdminContentItem): string => {
    for (const key of ['title', 'name', 'item_title', 'content', 'description', 'provider_name', 'employer_name']) {
      const v = item[key];
      if (typeof v === 'string' && v.trim()) return v.length > 140 ? `${v.slice(0, 140)}…` : v;
    }
    return `Item ${String(item.id)}`;
  };

  const contentMeta = (item: AdminContentItem): string[] => {
    const parts: string[] = [];
    const owner = item.owner_name || item.seller_name || item.employer_name || item.provider_name || item.user_name;
    if (typeof owner === 'string' && owner.trim()) parts.push(`By ${owner}`);
    if (typeof item.status === 'string' && item.status.trim()) parts.push(`Status: ${humanize(item.status)}`);
    if (typeof item.created_at === 'string') parts.push(formatDate(item.created_at));
    for (const key of ['tier', 'trade', 'category', 'town', 'county', 'provider_name', 'employer_name', 'seller_name', 'user_name']) {
      const v = item[key];
      if (typeof v === 'string' && v.trim()) parts.push(v);
    }
    if (item.is_boosted === true) parts.push('Boosted');
    if (typeof item.sightings_count === 'number') parts.push(`👀 ${item.sightings_count} sighting${item.sightings_count === 1 ? '' : 's'}`);
    if (typeof item.notified_count === 'number') parts.push(`${item.notified_count} notified`);
    if (typeof item.theft_location_town === 'string' && item.theft_location_town) parts.push(item.theft_location_town);
    parts.push(`ID ${String(item.id)}`);
    return [...new Set(parts)];
  };

  return shell(
    <>
      {header}

      {notice && (
        <div role="status" className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-3 right-3 sm:left-auto sm:right-4 z-[90] shadow-2xl rounded-2xl border border-emerald-500/40 bg-emerald-500/10 backdrop-blur px-4 py-3 text-sm font-semibold text-emerald-600 dark:text-emerald-400 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="min-h-[44px] px-2 font-black cursor-pointer" aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      <nav aria-label="Admin sections" className={`sticky top-2 z-40 grid grid-cols-4 sm:grid-cols-7 gap-1.5 p-1.5 rounded-2xl border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'}`}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
            className={`flex min-h-[44px] flex-col sm:flex-row items-center justify-center gap-1 px-1 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold text-center transition cursor-pointer ${
              tab === t.id
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : isDark
                  ? 'text-slate-400 hover:text-white bg-slate-800/60 hover:bg-slate-800'
                  : 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-black">Overview</h2>
            <button type="button" onClick={() => void loadOverview()} disabled={overviewLoading} className={btn}>
              <RefreshCw className={`w-4 h-4 ${overviewLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          {overviewError && errorBox(overviewError, () => void loadOverview())}
          {overviewLoading && !overview ? (
            loadingBox('Loading overview…')
          ) : overview ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {statCards.map((s) => (
                  <div key={s.label} className={card}>
                    <div className={`text-[11px] font-bold uppercase tracking-wider ${muted}`}>{s.label}</div>
                    <div className="text-2xl font-black mt-1">{s.value ?? '—'}</div>
                  </div>
                ))}
              </div>

              {overview.kpis && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: 'MRR estimate', value: formatMoneyCents(overview.kpis.mrrCents), sub: 'Active plans × current price' },
                    { label: 'ARR estimate', value: formatMoneyCents(overview.kpis.arrCents), sub: 'MRR × 12' },
                    { label: 'Revenue (30d, approx.)', value: formatMoneyCents(overview.kpis.revenue30Cents), sub: `Stripe ${overview.kpis.stripeMode} mode` },
                    { label: 'Founding claimed', value: `${overview.kpis.founding.claimed} / ${overview.kpis.founding.places}`, sub: `${overview.kpis.founding.left} places left` },
                  ].map(k => (
                    <div key={k.label} className={card}><div className={`text-[11px] font-bold uppercase tracking-wider ${muted}`}>{k.label}</div>
                    <div className="text-2xl font-black mt-1 text-amber-500">{k.value}</div><div className={`text-[11px] ${muted}`}>{k.sub}</div></div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Breakdown title="Active plans by type" items={(overview.kpis?.activePlans || []).map(x => ({ label: livePlanLabel(x.label), count: x.count }))} />
                <div className={card}>
                  <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-3">Recent activity</h3>
                  {(overview.recentActivity || []).length === 0 ? <p className={`text-xs ${muted}`}>No activity yet.</p> : (
                    <ul className="space-y-2">{(overview.recentActivity || []).map((a, i) => (
                      <li key={i} className="text-xs flex justify-between gap-3"><span className="min-w-0"><strong>{a.kind === 'payment' ? '💶' : '👋'} {a.label}</strong>{a.detail ? <span className={muted}> · {a.detail}</span> : null}</span>
                      <span className={`shrink-0 ${muted}`}>{a.at ? new Date(a.at).toLocaleDateString('en-IE') : ''}</span></li>))}</ul>)}
                </div>
              </div>
              <div className={card}>
                <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-3">Signups by day (30 days)</h3>
                <SignupsChart data={overview.signupsByDay || []} />
              </div>

              <div className={card}>
                <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-3">Revenue by day (approx., entitlements × current price)</h3>
                <SignupsChart data={(overview.revenueByDay || []).map(d => ({ date: d.date, count: Math.round(d.amountCents / 100) }))} />
                <p className={`text-[11px] ${muted}`}>Bars show € per day. Includes test-mode payments while Stripe is in test mode.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Breakdown title="Users by trade" items={overview.byTrade || []} />
                <Breakdown title="Users by status" items={overview.byStatus || []} />
                <Breakdown title="Users by county" items={overview.byCounty || []} />
              </div>

              <div className={card}>
                <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-1">Revenue by product</h3>
                <p className={`text-[11px] mb-3 ${muted}`}>Approximate: paid entitlements × current price. Includes Stripe test-mode payments while in test mode; not a Stripe ledger.</p>
                {(overview.revenueByProduct || []).length === 0 ? (
                  <p className={`text-xs ${muted}`}>No revenue recorded yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {overview.revenueByProduct.map((r) => (
                      <li key={r.productId} className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'}`}>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm break-words">{r.label}</div>
                          <div className={`text-[11px] ${muted}`}>{r.count} sale{r.count === 1 ? '' : 's'}</div>
                        </div>
                        <div className="font-mono font-black shrink-0">{formatMoneyCents(r.amountCents)}</div>
                      </li>
                    ))}
                    <li className="flex items-center justify-between gap-3 px-3 py-1 font-black text-sm">
                      <span>Total (approx.)</span>
                      <span className="font-mono">{formatMoneyCents(overview.revenueByProduct.reduce((a, r) => a + r.amountCents, 0))}</span>
                    </li>
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {tab === 'prices' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-base font-black">Prices &amp; offerings</h2>
              <p className={`text-xs ${muted}`}>
                Name, price, tagline, description and benefit lines are exactly what users see — on the Subscriptions page, Courses provider cards, ad/job/classified pickers and checkout. This is the single source for plan copy. Price changes apply to new purchases only — existing subscriptions keep their current price.
              </p>
            </div>
            <button type="button" onClick={() => void loadPrices()} disabled={pricesLoading} className={btn}>
              <RefreshCw className={`w-4 h-4 ${pricesLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          {pricesError && errorBox(pricesError, () => void loadPrices())}
          <div className="flex gap-2 flex-wrap">
            <input value={priceQuery} onChange={(e) => setPriceQuery(e.target.value)} placeholder="Search prices…" aria-label="Search prices" className={`${input} flex-1 min-w-[min(180px,100%)]`} />
            <button type="button" className={btn} aria-expanded={showPricePreview} onClick={() => setShowPricePreview(!showPricePreview)}>{showPricePreview ? 'Hide user preview' : '👁 Preview as user sees it'}</button>
          </div>
          <p className={`text-[11px] ${muted}`}>How it works: edit name/tagline/description/benefits, Save, and users see the new wording immediately — the preview below is the exact card from the app, updating as you type. Benefit lines (one per line) should match the tracked benefits/packages actually granted. Inactive = cannot be bought. Annual = monthly × (12 − months free). Offers/discounts live in System and never stack with promo codes. Subscription plans are grouped by type — Homeowner, Tradesperson, Employer, Supplier / Manufacturer, Training Provider — cheapest first in each group, here and on the user Subscriptions page.</p>
          {showPricePreview && (
            <div className={card}><h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-1">Preview as user sees it — Subscriptions page</h3>
              <p className={`text-[11px] mb-3 ${muted}`}>The exact plan cards from Profile → Subscriptions, using your unsaved edits. Save to publish.</p>
              {groupPlans((priceRows || []).filter(r => priceCategory(r.product_id) === 'Subscriptions'),
                (r) => ({ productId: r.product_id, price: Number(r.amountEuros) || 0, sortOrder: r.sort_order, name: r.label })).map((group) => (
                <div key={group.id} className="mb-4">
                  <h4 className={`text-xs font-black uppercase tracking-wider mb-2 ${muted}`}>{group.label}</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {group.items.map(r => (
                  <PlanCard key={r.product_id} isDark={isDark}
                    name={r.label}
                    tagline={r.tagline || ''}
                    description={r.description || ''}
                    benefits={r.benefitsText.split('\n').map(b => b.trim()).filter(Boolean)}
                    priceText={`€${(Number(r.amountEuros) || 0).toFixed(2)}`}
                    priceSuffix={`/ month${r.annual_enabled !== false ? ` · €${((Number(r.amountEuros) || 0) * (12 - (r.annual_months_free ?? 2))).toFixed(2)}/year (${r.annual_months_free ?? 2} months free)` : ''}`}
                    inactive={!r.active}
                    current={r.product_id === 'homeowner_free'}
                    actionLabel={r.product_id === 'homeowner_free' ? '✓ Current plan — free, no upgrade required' : `Upgrade via Stripe (€${(Number(r.amountEuros) || 0).toFixed(2)}/mo)`}
                    actionDisabled
                  />))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {pricesLoading && priceRows === null ? (
            loadingBox('Loading prices…')
          ) : priceRows && priceRows.length === 0 ? (
            <div className={card}><p className={`text-sm ${muted}`}>No priced products found.</p></div>
          ) : (
            <div className="space-y-3">
              {['Subscriptions','Ads','Jobs','Classifieds','Other'].map((group) => {
                const filtered = (priceRows || []).filter((r) => priceCategory(r.product_id) === group && (!priceQuery.trim() || `${r.label} ${r.product_id}`.toLowerCase().includes(priceQuery.trim().toLowerCase())));
                const rows = group === 'Subscriptions'
                  ? sortPlans(filtered, (r) => ({ productId: r.product_id, price: r.amount_cents, sortOrder: r.sort_order, name: r.label }))
                  : [...filtered].sort((a, b) => a.amount_cents - b.amount_cents || a.label.localeCompare(b.label));
                if (rows.length === 0) return null;
                const open = priceQuery.trim() ? true : openPriceGroups[group] === true;
                return (
                  <div key={group} className="space-y-3">
                    <button type="button" aria-expanded={open} onClick={() => setOpenPriceGroups((prev) => ({ ...prev, [group]: !open }))} className={btn + ' w-full justify-between'}>
                      <span>{group} ({rows.length})</span><span>{open ? '▾' : '▸'}</span>
                    </button>
                    {open && rows.map((row, rowIndex) => (
                <React.Fragment key={row.product_id}>
                {group === 'Subscriptions' && (rowIndex === 0 || planTypeGroupLabel(rows[rowIndex - 1].product_id) !== planTypeGroupLabel(row.product_id)) && (
                  <h3 className={`text-xs font-black uppercase tracking-wider pt-2 ${muted}`}>{planTypeGroupLabel(row.product_id)}</h3>
                )}
                <div className={card}>
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                    <span className="font-mono text-xs font-bold text-amber-500">{row.label}</span>
                    <span className={`text-[11px] ${muted}`}>
                      {row.currency || 'EUR'}
                      {row.interval ? ` · per ${row.interval}` : ' · one-off'}
                      {row.vat_inclusive ? ' · VAT inclusive' : ' · VAT exclusive'}{savedWas[row.product_id] !== undefined && savedWas[row.product_id] !== row.amount_cents ? ` · was ${formatMoneyCents(savedWas[row.product_id], row.currency || 'EUR')}` : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px_auto_auto] gap-3 items-end">
                    <label className="block">
                      <span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Name shown to users</span>
                      <AutoGrowTextarea
                        value={row.label}
                        onChange={(e) =>
                          setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, label: e.target.value } : r)))
                        }
                        className={`${input} min-h-[52px] text-base`}
                      />
                    </label>
                    <label className="block">
                      <span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Amount (€)</span>
                      <input
                        value={row.amountEuros}
                        inputMode="decimal"
                        onChange={(e) =>
                          setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, amountEuros: e.target.value } : r)))
                        }
                        className={`${input} min-h-[52px] text-base font-bold`}
                      />
                    </label>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={row.active}
                      aria-label={`${row.label} active`}
                      onClick={() =>
                        setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, active: !r.active } : r)))
                      }
                      className={
                        row.active
                          ? 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer bg-emerald-500/15 border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
                          : btn
                      }
                    >
                      {row.active ? 'Active' : 'Inactive'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void savePrice(row)}
                      disabled={busy === `price:${row.product_id}`}
                      className={primaryBtn}
                    >
                      {busy === `price:${row.product_id}` ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                    <label className="block"><span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Duration shown</span>
                      <input value={row.duration_text || ''} placeholder="e.g. Per month / 7 days"
                        onChange={(e) => setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, duration_text: e.target.value } : r)))} className={input} /></label>
                    <label className="block"><span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Tagline</span>
                      <AutoGrowTextarea value={row.tagline || ''} placeholder="One line explaining who it's for"
                        onChange={(e) => setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, tagline: e.target.value } : r)))} className={input} /></label>
                    <label className="block sm:col-span-2"><span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Description shown to users</span>
                      <AutoGrowTextarea value={row.description || ''} placeholder="A sentence or two explaining the plan, exactly as users read it"
                        onChange={(e) => setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, description: e.target.value } : r)))} className={input} /></label>
                    <label className="block sm:col-span-2"><span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Benefit lines shown to users (one per line)</span>
                      <AutoGrowTextarea value={row.benefitsText} placeholder={"e.g. 1 free classified boost every month\nSee how many times your profile was viewed"}
                        onChange={(e) => setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, benefitsText: e.target.value } : r)))} className={input} />
                      <span className={`block text-[11px] mt-1 ${muted}`}>Shown verbatim with a tick on the plan card. Keep them matching the tracked benefits / benefit packages actually granted below.</span></label>
                    {priceCategory(row.product_id) === 'Subscriptions' && (
                      <div className="sm:col-span-2 flex flex-wrap items-end gap-3">
                        <label className="block">
                          <span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Annual: months free (2 = pay 10× monthly)</span>
                          <input type="number" min={0} max={11} value={row.annual_months_free ?? 2} aria-label={`Annual months free for ${row.label}`} className={`${input} w-28`}
                            onChange={(e) => setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, annual_months_free: Math.min(11, Math.max(0, Number(e.target.value) || 0)) } : r)))} />
                        </label>
                        <label className="flex items-center gap-2 text-xs font-bold min-h-[44px]">
                          <input type="checkbox" checked={row.annual_enabled !== false} className="w-5 h-5"
                            onChange={(e) => setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, annual_enabled: e.target.checked } : r)))} />
                          Annual billing offered
                        </label>
                        <label className="block">
                          <span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Display order (price ties)</span>
                          <span className="flex items-center gap-1">
                            <button type="button" aria-label={`Move ${row.label} up`} className={btn} onClick={() => movePlanSort(row, -1)}>↑</button>
                            <input type="number" min={0} max={10000} value={row.sort_order ?? 0} aria-label={`Display order for ${row.label}`} className={`${input} w-20`}
                              onChange={(e) => setPriceRows((rows) => (rows || []).map((r) => (r.product_id === row.product_id ? { ...r, sort_order: Math.min(10000, Math.max(0, Number(e.target.value) || 0)) } : r)))} />
                            <button type="button" aria-label={`Move ${row.label} down`} className={btn} onClick={() => movePlanSort(row, 1)}>↓</button>
                          </span>
                        </label>
                        <span className={`text-[11px] ${muted}`}>Annual price shown to users: €{((Number(row.amountEuros) || 0) * (12 - (row.annual_months_free ?? 2))).toFixed(2)}/year. Credits still granted monthly.</span>
                      </div>
                    )}
                    <div className="sm:col-span-2 space-y-2">
                      <span className={`block text-[11px] font-bold uppercase tracking-wider pt-2 ${muted}`}>Tracked benefits — actually granted &amp; counted</span>
                      <p className={`text-[11px] ${muted}`}>These rules drive credits on payment/renewal. Changing quantity applies from the next grant.</p>
                      {(row.tracked_benefits || []).map((tb, i) => (
                        <div key={i} className="flex flex-wrap gap-2 items-center">
                          <select value={tb.benefit_type} aria-label="Tracked benefit type" className={`${inputBase} min-h-[44px] flex-1 min-w-[min(160px,100%)]`}
                            onChange={(e)=>setPriceRows((rows)=>(rows||[]).map(r=>r.product_id===row.product_id?{...r,tracked_benefits:(r.tracked_benefits||[]).map((x,j)=>j===i?{...x,benefit_type:e.target.value}:x)}:r))}>
                            <option value="job_basic">Free Basic job postings</option>
                            <option value="ad_standard">Free Standard feed ads</option>
                            <option value="class_boost">Free classified boosts</option>
                            <option value="course_unlimited">Unlimited course listings</option><option value="course_monthly">Course listings per month</option>
                            <option value="stolen_regional">Free regional stolen-gear alerts</option><option value="job_priority">Free Priority job listings</option><option value="ad_featured">Free Featured ads</option><option value="search_priority">Featured placement in people search (days)</option><option value="extra_photos">Extra photos per classified listing</option><option value="profile_views">Profile view count</option><option value="verified_badge">Verified badge after admin verification</option><option value="badge">Profile badge</option>
                            <option value="none">No tracked benefit</option>
                          </select>
                          {!['course_unlimited','profile_views','verified_badge','badge','none'].includes(tb.benefit_type) && <input type="number" min={0} max={1000} value={tb.quantity} aria-label="Quantity per period" className={`${input} w-24`}
                            onChange={(e)=>setPriceRows((rows)=>(rows||[]).map(r=>r.product_id===row.product_id?{...r,tracked_benefits:(r.tracked_benefits||[]).map((x,j)=>j===i?{...x,quantity:Number(e.target.value)||0}:x)}:r))} />}
                          <select value={tb.period} aria-label="Benefit period" className={`${inputBase} min-h-[44px]`}
                            onChange={(e)=>setPriceRows((rows)=>(rows||[]).map(r=>r.product_id===row.product_id?{...r,tracked_benefits:(r.tracked_benefits||[]).map((x,j)=>j===i?{...x,period:e.target.value}:x)}:r))}>
                            <option value="month">per month</option><option value="year">per year</option><option value="once">once</option>
                          </select>
                          <button type="button" aria-label="Remove tracked benefit" className={btn} onClick={() => setPriceRows((rows)=>(rows||[]).map(r=>r.product_id===row.product_id?{...r,tracked_benefits:(r.tracked_benefits||[]).filter((_,j)=>j!==i)}:r))}>✕</button>
                        </div>
                      ))}
                      <button type="button" className={btn} onClick={() => setPriceRows((rows)=>(rows||[]).map(r=>r.product_id===row.product_id?{...r,tracked_benefits:[...(r.tracked_benefits||[]),{benefit_type:'none',quantity:0,period:'month'}]}:r))}>+ Add tracked benefit</button>
                    </div>
                  </div>
                </div>
                </React.Fragment>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <h2 className="text-base font-black">Users</h2>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void loadUsers(userQuery);
            }}
          >
            <input
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Search name, email, trade or town…"
              aria-label="Search users"
              className={input}
            />
            <button type="submit" disabled={usersLoading} className={`${primaryBtn} shrink-0`}>
              <Search className="w-4 h-4" /> Search
            </button>
          </form>
          <div className="flex gap-2 flex-wrap items-center">
            <select value={userFilter} onChange={e=>setUserFilter(e.target.value)} aria-label="Filter users" className={`${inputBase} min-h-[48px] flex-1 min-w-[min(150px,100%)]`}>
              <option value="all">All users</option><option value="paying">Paying</option><option value="free">Free</option>
              <option value="supplier">Suppliers</option><option value="provider">Providers</option><option value="founding">Founding</option><option value="suspended">Suspended</option>
              {[...new Set((users||[]).map(u=>u.trade).filter(Boolean))].map(t=><option key={t} value={t!}>Trade: {t}</option>)}
              {[...new Set((users||[]).map(u=>u.county).filter(Boolean))].map(t=><option key={t} value={t!}>County: {t}</option>)}
            </select>
            <select value={userSort} onChange={e=>setUserSort(e.target.value)} aria-label="Sort users" className={`${inputBase} min-h-[48px]`}>
              <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option>
            </select>
            <button type="button" className={btn} onClick={() => downloadCsv('crafted-users.csv', visibleUsers.map(u => ({ name:u.name, email:u.email, trade:u.trade, town:u.town, county:u.county, status:u.trade_status, premium:u.premium_tier, business:u.business_tier, provider:u.provider_plan, supplier:u.supplier_type, founding:u.is_founding?'yes':'', suspended:u.is_suspended?'yes':'', joined:u.created_at })))}>⬇ Export CSV ({visibleUsers.length})</button>
          </div>
          {selectedUsers.length > 0 && (
            <div className={`${card} flex flex-wrap gap-2 items-center`}>
              <strong className="text-sm">{selectedUsers.length} selected</strong>
              {([['suspend','Suspend'],['unsuspend','Unsuspend'],['grant_premium','Grant Master'],['grant_business','Grant Employer Pro'],['revoke_premium','Revoke premium'],['revoke_business','Revoke business']] as const).map(([action,label]) => (
                <button key={action} type="button" className={action==='suspend'?dangerBtn:btn} disabled={busy!==null}
                  onClick={() => openConfirm({ title: `${label} ${selectedUsers.length} users?`, body: 'Admins and your own account are skipped automatically.', confirmLabel: label,
                    action: async () => { const r = await adminService.bulkUsers(selectedUsers, action, action==='grant_premium'?'master_contractor':action==='grant_business'?'employer_pro':undefined);
                      setNotice(`${label}: ${r.done} done${r.skipped?`, ${r.skipped} skipped`:''}.`); setSelectedUsers([]); await loadUsers(userQuery); } })}>{label}</button>
              ))}
              <button type="button" className={btn} onClick={()=>setSelectedUsers([])}>Clear</button>
            </div>
          )}
          {usersError && errorBox(usersError, () => void loadUsers(userQuery))}
          {usersLoading && users === null ? (
            loadingBox('Loading users…')
          ) : users && users.length === 0 ? (
            <div className={card}><p className={`text-sm ${muted}`}>No users match that search.</p></div>
          ) : (
            <div className="space-y-3">
              {visibleUsers.map((user) => {
                const selectedPlan = planByUser[user.id] || 'master_contractor';
                const userBusy = busy !== null && busy.startsWith(`user:${user.id}:`);
                return (
                  <div key={user.id} className={card}>
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="font-black flex items-center gap-2 flex-wrap">
                          {user.name || 'Unnamed user'}
                          {user.is_admin && (
                            <span className="bg-amber-500 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full">ADMIN</span>
                          )}
                          {user.is_suspended && (
                            <span className="bg-red-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full">SUSPENDED</span>
                          )}
                        </div>
                        <div className={`text-xs mt-0.5 break-all ${muted}`}>{user.email || 'No email'}</div>
                        <div className={`text-xs mt-1 ${muted}`}>
                          {[user.trade, user.town, user.county, humanize(user.trade_status)].filter(Boolean).join(' · ') || 'No profile details'}
                        </div>
                        <div className="text-sm font-bold mt-1 text-amber-500">{userSummary(user)}</div>
                        <div className={`text-[11px] mt-0.5 ${muted}`}>{humanize(user.trade_status) || 'Tradesperson'} · Joined {formatDate(user.created_at)}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1 text-[11px] font-bold min-h-[44px] cursor-pointer">
                          <input type="checkbox" className="w-5 h-5" checked={selectedUsers.includes(user.id)} aria-label={`Select ${user.name || user.id}`}
                            onChange={e=>setSelectedUsers(prev=>e.target.checked?[...prev,user.id]:prev.filter(x=>x!==user.id))} /> Select
                        </label>
                        <button type="button" aria-expanded={openUser === user.id} onClick={() => setOpenUser(openUser === user.id ? null : user.id)} className={btn}>
                          {openUser === user.id ? 'Close' : 'Manage'}
                        </button>
                      </div>
                    </div>
                    {openUser === user.id && (
                    <>
                    {(() => {
                      const draft = planDraft[user.id] || { premium_tier: user.premium_tier || 'none', business_tier: user.business_tier || 'standard', provider_plan: user.provider_plan || 'none', provider_verified: user.provider_status === 'verified', supplier_type: user.supplier_type || 'none', supplier_verified: user.supplier_status === 'verified' };
                      const setDraft = (patch: Partial<typeof draft>) => setPlanDraft((prev) => ({ ...prev, [user.id]: { ...draft, ...patch } }));
                      const sel = (label: string, value: string, onChange: (v: string) => void, options: [string, string][]) => (
                        <label className="block flex-1 min-w-[min(150px,100%)]">
                          <span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>{label}</span>
                          <select value={value} onChange={(e) => onChange(e.target.value)} className={`${inputBase} w-full min-h-[48px]`} aria-label={`${label} for ${user.name || user.id}`}>
                            {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                          </select>
                        </label>
                      );
                      return (
                        <div className="mt-3 space-y-3">
                          <p className={`text-[11px] ${muted}`}>Set plans directly — free, no Stripe charge. Save applies all three.</p>
                          <div className="flex flex-wrap gap-3">
                            {sel('Premium plan', draft.premium_tier, (v) => setDraft({ premium_tier: v }), [['none','None'],['apprentice_sponsor','Supporter'],['master_contractor','Master Contractor']])}
                            {sel('Business plan', draft.business_tier === 'provider_public' || draft.business_tier === 'provider_private' ? 'standard' : draft.business_tier, (v) => setDraft({ business_tier: v }), [['standard','Standard'],['employer_pro','Employer Pro'],['manufacturer_showcase','Manufacturer Showcase']])}
                            {sel('Provider plan', draft.provider_plan, (v) => setDraft({ provider_plan: v }), [['none','None'],['provider_public','Public / Reduced Rate'],['provider_private','Private']])}
                            {sel('Supplier type', draft.supplier_type, (v) => setDraft({ supplier_type: v }), [['none','Not a supplier'],['supplier','Supplier'],['manufacturer','Manufacturer'],['wholesaler','Wholesaler']])}
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="flex items-center gap-2 text-xs font-bold min-h-[44px]">
                              <input type="checkbox" checked={draft.provider_verified} disabled={draft.provider_plan === 'none'} onChange={(e) => setDraft({ provider_verified: e.target.checked })} className="w-5 h-5" />
                              Provider verified
                            </label>
                            <label className="flex items-center gap-2 text-xs font-bold min-h-[44px]">
                              <input type="checkbox" checked={draft.supplier_verified} disabled={draft.supplier_type === 'none'} onChange={(e) => setDraft({ supplier_verified: e.target.checked })} className="w-5 h-5" />
                              Supplier verified
                            </label>
                            <button type="button" disabled={userBusy} onClick={() => void savePlans(user)} className={primaryBtn}>Save plans</button>
                            <button type="button" disabled={userBusy} onClick={async () => { setBusy(`user:${user.id}:founding`); try { await adminService.setFounding(user.id, !user.is_founding); setNotice(user.is_founding ? 'Founding removed.' : 'Marked founding — place reserved.'); await loadUsers(userQuery); } catch (e) { setUsersError(errMessage(e)); } finally { setBusy(null); } }} className={btn}>{user.is_founding ? 'Remove founding' : 'Mark founding (reserve place)'}</button>
                            <div className="w-full mt-2">
                              <p className={`text-[11px] font-bold uppercase mb-1 ${muted}`}>Included credits left vs plan rules</p>
                              <p className={`text-[11px] mb-1 ${muted}`}>{(() => { const ids = [user.business_tier==='employer_pro'?'bus_tier_2':user.business_tier==='manufacturer_showcase'?'bus_tier_3':null, user.premium_tier, user.provider_plan].filter(Boolean); const rules = planBenefits.filter(b=>ids.includes(b.product_id||'')); return rules.length ? 'Plan grants: ' + rules.map(r=>benefitRuleText(r.benefit_type, r.quantity, r.period)).join(', ') : 'No tracked benefit rules for current plans.'; })()}</p>
                              {([['job_basic','Basic job postings'],['job_priority','Priority jobs'],['ad_standard','Standard feed ads'],['ad_featured','Featured ads'],['class_boost','Classified boosts'],['stolen_regional','Regional stolen alerts']] as const).map(([type,label]) => (
                                <div key={type} className="flex items-center gap-2 py-1">
                                  <span className="text-xs font-bold flex-1">{label}: {(user.credits as any)?.[type] ?? 0}</span>
                                  <button type="button" disabled={userBusy} className={btn} onClick={async () => { try { await adminService.adjustCredits(user.id, type, 1); setNotice(`+1 ${label} credit granted.`); await loadUsers(userQuery); } catch (e) { setUsersError(errMessage(e)); } }}>+1</button>
                                  <button type="button" disabled={userBusy} className={btn} onClick={async () => { try { await adminService.adjustCredits(user.id, type, -1); setNotice(`1 ${label} credit removed.`); await loadUsers(userQuery); } catch (e) { setUsersError(errMessage(e)); } }}>−1</button>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                    <div className="mt-3">
                      <button type="button" className={btn} disabled={userInvoices[user.id] === 'loading'}
                        onClick={async () => { setUserInvoices((p) => ({ ...p, [user.id]: 'loading' })); try { const r = await adminService.getUserInvoices(user.id); setUserInvoices((p) => ({ ...p, [user.id]: r.invoices })); } catch (e) { setUsersError(errMessage(e)); setUserInvoices((p) => ({ ...p, [user.id]: [] })); } }}>
                        {userInvoices[user.id] === 'loading' ? 'Loading invoices…' : '🧾 View invoices / receipts'}
                      </button>
                      {Array.isArray(userInvoices[user.id]) && (
                        <div className="mt-2 space-y-2">
                          {(userInvoices[user.id] as any[]).length === 0 && <p className={`text-xs ${muted}`}>No Stripe invoices for this user yet. (Provider invoice/PO payments are marked paid in Verifications.)</p>}
                          {(userInvoices[user.id] as any[]).map((inv) => (
                            <div key={inv.id} className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="flex-1 min-w-[min(160px,100%)]"><strong>{inv.description}</strong> · {inv.number || ''} {inv.date ? new Date(inv.date).toLocaleDateString('en-IE') : ''} · {inv.status}</span>
                              <span className="font-mono font-black">€{(inv.amountCents / 100).toFixed(2)}</span>
                              {inv.pdfUrl && <a href={inv.pdfUrl} target="_blank" rel="noreferrer" className={btn}>⬇ PDF</a>}
                              {(inv.hostedUrl || inv.receiptUrl) && <a href={inv.hostedUrl || inv.receiptUrl} target="_blank" rel="noreferrer" className={btn}>View</a>}
                              <button type="button" className={btn} disabled={userBusy}
                                onClick={async () => { try { const r = await adminService.resendInvoice(user.id, inv.id); setNotice(`Invoice/receipt resent to ${r.email}.`); } catch (e) { setUsersError(errMessage(e)); } }}>
                                ✉ Resend receipt
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {!user.is_admin && (user.is_suspended ? (
                        <button type="button" disabled={userBusy} onClick={() => void runUserAction(user, 'unsuspend').catch(() => undefined)} className={btn}>Unsuspend</button>
                      ) : (
                        <button type="button" disabled={userBusy} onClick={() => openConfirm({ title: 'Suspend user?', body: `${user.name || user.email || user.id} will be suspended until unsuspended.`, confirmLabel: 'Suspend', action: () => runUserAction(user, 'suspend') })} className={btn}>
                          <Ban className="w-4 h-4" /> Suspend
                        </button>
                      ))}
                      {!user.is_admin && (
                      <div className={`w-full border-t pt-3 mt-1 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                      <button
                        type="button"
                        disabled={userBusy}
                        onClick={() =>
                          openConfirm({
                            title: 'Delete user permanently?',
                            body: `This permanently deletes ${user.name || user.email || user.id} and cannot be undone. Type DELETE to confirm.`,
                            confirmLabel: 'Delete user',
                            typed: 'DELETE',
                            action: () => runUserAction(user, 'delete'),
                          })
                        }
                        className={dangerBtn}
                      >
                        <Trash2 className="w-4 h-4" /> Delete
                      </button>
                      </div>
                      )}
                    </div>
                    </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'content' && (
        <div className="space-y-4">
          <h2 className="text-base font-black">Content moderation</h2>
          <div className="flex gap-2 flex-wrap" role="group" aria-label="Content type">
            {CONTENT_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => { setContentType(t.id); setSelectedContent([]); }}
                aria-pressed={contentType === t.id}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  contentType === t.id
                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                    : isDark
                      ? 'bg-slate-800 border-slate-700 text-slate-300'
                      : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                {t.label}
              </button>
            ))}
            <button type="button" onClick={() => void loadContent(contentType)} disabled={contentLoading} className={btn}>
              <RefreshCw className={`w-4 h-4 ${contentLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          <div className="flex gap-2 flex-wrap">
            <input value={contentQuery} onChange={e=>setContentQuery(e.target.value)} placeholder="Search title, owner, town…" aria-label="Search content" className={`${input} flex-1 min-w-[min(180px,100%)]`} />
            <select value={contentStatus} onChange={e=>setContentStatus(e.target.value)} aria-label="Filter content status" className={`${inputBase} min-h-[48px]`}>
              <option value="all">All statuses</option><option value="active">Active / published</option><option value="draft">Draft</option><option value="boosted">Boosted / featured</option>
            </select>
          </div>
          <p className={`text-[11px] ${muted}`}>{visibleContent.length} shown. Boost = pinned/featured 7 days free (manual repair if a payment failed). Draft = hidden from users.</p>
          {selectedContent.length > 0 && (
            <div className={`${card} flex flex-wrap gap-2 items-center`}><strong className="text-sm">{selectedContent.length} selected</strong>
              {([['boost','Boost 7d'],['unboost','Unboost'],['activate','Publish'],['draft','Mark draft'],['remove','Delete']] as const).map(([action,label])=>(
                <button key={action} type="button" className={action==='remove'?dangerBtn:btn} disabled={busy!==null}
                  onClick={()=>openConfirm({title:`${label} ${selectedContent.length} items?`,body:action==='remove'?'This permanently deletes the selected items.':'Applies to all selected items.',confirmLabel:label,
                    action:async()=>{const r=await adminService.bulkContent(contentType,selectedContent,action);setNotice(`${label}: ${r.done}/${r.total} done.`);setSelectedContent([]);await loadContent(contentType);}})}>{label}</button>))}
              <button type="button" className={btn} onClick={()=>setSelectedContent([])}>Clear</button>
            </div>
          )}
          {contentError && errorBox(contentError, () => void loadContent(contentType))}
          {contentLoading && contentItems === null ? (
            loadingBox('Loading content…')
          ) : contentItems && contentItems.length === 0 ? (
            <div className={card}><p className={`text-sm ${muted}`}>Nothing here.</p></div>
          ) : (
            <div className="space-y-3">
              {visibleContent.map((item) => {
                const id = String(item.id);
                const open = openContent === id;
                const boosted = item.is_boosted === true || item.is_featured === true;
                const isDraft = item.status === 'draft';
                const priceVal = item.price_euros ?? item.cost_amount ?? item.rate_amount;
                const edit = contentEdit[id] || { title: contentTitle(item), price: priceVal !== undefined && priceVal !== null ? String(priceVal) : '' };
                const act = (a: string, extra?: { days?: number; title?: string; price?: number }) => void runContentAction(item, a, extra).catch(() => undefined);
                return (
                <div key={id} className={card}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-bold text-sm break-words">{contentTitle(item)}{boosted ? ' 🚀' : ''}{isDraft ? ' (draft)' : ''}</div>
                      <div className={`text-[11px] mt-1 ${muted}`}>{contentMeta(item).join(' · ')}{(item.expires_at || item.boost_expires_at) ? ` · Expires ${formatDate(String(item.expires_at || item.boost_expires_at))}` : ''}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="flex items-center gap-1 text-[11px] font-bold min-h-[44px] cursor-pointer">
                        <input type="checkbox" className="w-5 h-5" checked={selectedContent.includes(id)} aria-label="Select item"
                          onChange={e=>setSelectedContent(prev=>e.target.checked?[...prev,id]:prev.filter(x=>x!==id))} /> Select
                      </label>
                      <button type="button" aria-expanded={open} onClick={() => setOpenContent(open ? null : id)} className={btn}>{open ? 'Close' : 'Manage'}</button>
                    </div>
                  </div>
                  {open && (
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {boosted
                          ? <button type="button" onClick={() => act('unboost')} className={btn}>Unboost</button>
                          : <button type="button" onClick={() => act('boost')} className={btn}><Rocket className="w-4 h-4" /> Boost now (7 days)</button>}
                        {isDraft
                          ? <button type="button" onClick={() => act('activate')} className={btn}>Activate / Publish</button>
                          : <button type="button" onClick={() => act('draft')} className={btn}>Mark draft</button>}
                        <button type="button" onClick={() => act('extend', { days: 7 })} className={btn}>Extend expiry +7d</button>
                        <button type="button" onClick={() => act('extend', { days: 30 })} className={btn}>Extend expiry +30d</button>
                      </div>
                      <div className="flex flex-wrap gap-2 items-end">
                        <label className="block flex-1 min-w-[min(180px,100%)]">
                          <span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Title</span>
                          <input value={edit.title} onChange={(e) => setContentEdit((prev) => ({ ...prev, [id]: { ...edit, title: e.target.value } }))} className={input} />
                        </label>
                        {contentType !== 'posts' && contentType !== 'stolen' && (
                          <label className="block w-32">
                            <span className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${muted}`}>Price (€)</span>
                            <input value={edit.price} inputMode="decimal" onChange={(e) => setContentEdit((prev) => ({ ...prev, [id]: { ...edit, price: e.target.value } }))} className={input} />
                          </label>
                        )}
                        <button type="button" onClick={() => act('edit', { title: edit.title, price: edit.price === '' ? undefined : Number(edit.price) })} className={primaryBtn}>Save edit</button>
                      </div>
                      <div className={`border-t pt-3 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                        <button type="button" onClick={() => { if (confirmRemoveId === id) { setConfirmRemoveId(null); act('remove'); } else setConfirmRemoveId(id); }} className={dangerBtn}>
                          <Trash2 className="w-4 h-4" /> {confirmRemoveId === id ? 'Tap again to confirm delete' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'reviews' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-black">Review moderation</h2>
            <button type="button" onClick={() => void loadAdminReviews()} className={btn}>
              <RefreshCw className="w-4 h-4" /> Load / refresh
            </button>
          </div>
          <p className={`text-[11px] ${muted}`}>Reported reviews first. Hide removes a review from profiles and the directory; restore brings it back; dismiss clears the report.</p>
          {adminReviews === null && <div className={card}><p className={`text-sm ${muted}`}>Tap Load / refresh.</p></div>}
          {adminReviews?.length === 0 && <div className={card}><p className={`text-sm ${muted}`}>No reviews yet.</p></div>}
          {(adminReviews || []).map((r) => (
            <div key={r.id} className={card}>
              <div className="font-black flex items-center gap-2 flex-wrap">
                <span className="text-amber-500">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span>
                {r.reviewer_name || 'Customer'}
                {r.reported_at && <span className="bg-red-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full">REPORTED</span>}
                {r.is_hidden && <span className="bg-slate-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full">HIDDEN</span>}
              </div>
              {r.body && <p className={`text-sm mt-1 ${muted}`}>{r.body}</p>}
              {r.owner_reply && <p className={`text-xs mt-1 ${muted}`}><b>Owner reply:</b> {r.owner_reply}</p>}
              {r.reported_at && <p className="text-xs mt-1 text-red-500">Report: {r.report_reason || 'no reason given'}</p>}
              <div className="flex flex-wrap gap-2 mt-3">
                {!r.is_hidden && <button type="button" className={dangerBtn} onClick={() => void moderateReview(r.id, 'hide')}>Hide review</button>}
                {r.is_hidden && <button type="button" className={primaryBtn} onClick={() => void moderateReview(r.id, 'restore')}>Restore review</button>}
                {r.reported_at && !r.is_hidden && <button type="button" className={btn} onClick={() => void moderateReview(r.id, 'dismiss_report')}>Dismiss report</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {tab === 'verifications' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-black">Provider & supplier verifications</h2>
            <button type="button" onClick={() => void loadProviders()} disabled={providersLoading} className={btn}>
              <RefreshCw className={`w-4 h-4 ${providersLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          <div className="flex gap-2 flex-wrap" role="group" aria-label="Verification filter">
            {([['pending','⏳ Pending'],['verified','✅ Verified'],['all','All']] as const).map(([v,l]) => (
              <button key={v} type="button" aria-pressed={verifyFilter===v} onClick={()=>setVerifyFilter(v)}
                className={verifyFilter===v ? primaryBtn : btn}>{l} ({(providers||[]).filter(x=>v==='all'||(v==='pending'?(x.provider_status==='pending_verification'||x.supplier_status==='pending_verification'):(x.provider_status==='verified'||x.supplier_status==='verified'))).length})</button>
            ))}
          </div>
          <p className={`text-[11px] ${muted}`}>Approve = verified badge + reduced provider rate unlocked. Invoice/PO paid = 12 months active without card (public bodies). Reject removes provider plan.</p>
          {providersError && errorBox(providersError, () => void loadProviders())}
          {providersLoading && providers === null ? (
            loadingBox('Loading pending providers…')
          ) : providers && providers.length === 0 ? (
            <div className={card}><p className={`text-sm ${muted}`}>No providers or suppliers waiting for verification.</p></div>
          ) : (
            <div className="space-y-3">
              {(providers || []).filter(x=>verifyFilter==='all'||(verifyFilter==='pending'?(x.provider_status==='pending_verification'||x.supplier_status==='pending_verification'):(x.provider_status==='verified'||x.supplier_status==='verified'))).map((provider) => (
                <div key={provider.id} className={card}>
                  <div className="font-black flex items-center gap-2 flex-wrap">{provider.name || 'Unnamed provider'}
                    {(provider.provider_status === 'verified' || provider.supplier_status === 'verified') && <span className="bg-emerald-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full">VERIFIED</span>}
                  </div>
                  <div className={`text-xs mt-0.5 break-all ${muted}`}>{provider.email || 'No email'}</div>
                  <div className={`text-xs mt-1 ${muted}`}>
                    {[provider.trade, provider.town, provider.county].filter(Boolean).join(' · ') || 'No profile details'}
                  </div>
                  <div className={`text-[11px] mt-1 ${muted}`}>
                    {provider.supplier_type ? <>Supplier: {provider.company_name || provider.name} · {humanize(provider.supplier_type)} · Status: {humanize(provider.supplier_status) || 'Pending'}{provider.website ? <> · {provider.website}</> : null} · </> : <>Plan: {livePlanLabel(provider.provider_plan === 'none' ? null : provider.provider_plan)} · Verification: {humanize(provider.provider_status) || 'Pending'} · {provider.provider_expires_at && new Date(provider.provider_expires_at).getTime() > Date.now() ? <>✅ Plan active until {formatDate(provider.provider_expires_at)}{provider.provider_billing_method ? ` (${humanize(provider.provider_billing_method)})` : ''} · </> : <>Plan not active · </>}</>}{provider.provider_org_name ? <>Org: {provider.provider_org_name} · {humanize(provider.training_provider_category as string)} · Domain: {provider.provider_email_domain || '—'}{provider.provider_verification_details ? <> · {provider.provider_verification_details}</> : null} · Billing: {humanize(provider.provider_billing_method as string) || 'None'} · </> : null}Applied{' '}
                    {formatDate(provider.created_at)}
                  </div>
                  <div className="flex flex-wrap gap-2 mt-3">
                    {provider.supplier_type && provider.supplier_status !== 'verified' ? (<>
                      <button type="button" disabled={busy !== null && busy.startsWith(`provider:${provider.id}:`)} onClick={() => void runProviderAction(provider, 'verify_supplier')} className={primaryBtn}><BadgeCheck className="w-4 h-4" /> Approve supplier</button>
                      <button type="button" disabled={busy !== null && busy.startsWith(`provider:${provider.id}:`)} onClick={() => void runProviderAction(provider, 'reject_supplier')} className={dangerBtn}>Reject supplier</button>
                    </>) : provider.supplier_type && provider.supplier_status === 'verified' ? (
                      <button type="button" disabled={busy !== null && busy.startsWith(`provider:${provider.id}:`)} onClick={() => void runProviderAction(provider, 'revoke_supplier_verification')} className={btn}>Revoke supplier verification</button>
                    ) : provider.provider_status === 'verified' ? (<>
                      <button type="button" disabled={busy !== null && busy.startsWith(`provider:${provider.id}:`)}
                        onClick={() => openConfirm({ title: 'Revoke verification?', body: `${provider.name || provider.email || provider.id} will lose the verified badge and return to verification pending. Their provider plan stays active.`, confirmLabel: 'Revoke verification', action: () => runProviderAction(provider, 'revoke_verification') })}
                        className={btn}>Revoke verification</button>
                      <button type="button" disabled={busy !== null && busy.startsWith(`provider:${provider.id}:`)}
                        onClick={() => openConfirm({ title: 'Mark invoice/PO paid?', body: `${provider.name || provider.email || provider.id} gets 12 months of the ${provider.provider_status === 'verified' ? 'reduced public' : 'private'} provider plan from today. Their verification status does not change.`, confirmLabel: 'Mark paid (12 months)', action: () => runProviderAction(provider, 'invoice_paid_provider') })}
                        className={primaryBtn}>{provider.provider_expires_at && new Date(provider.provider_expires_at).getTime() > Date.now() ? 'Extend invoice/PO paid (+12 months)' : 'Mark invoice/PO paid (12 months)'}</button></>
                    ) : (
                      <>
                    <button type="button" disabled={busy !== null && busy.startsWith(`provider:${provider.id}:`)}
                      onClick={() => void runProviderAction(provider, 'verify_provider')} className={primaryBtn}>
                      <BadgeCheck className="w-4 h-4" /> Approve
                    </button>
                    <button type="button" disabled={busy !== null && busy.startsWith(`provider:${provider.id}:`)}
                      onClick={() => openConfirm({ title: 'Reject this provider?', body: `${provider.name || provider.email || provider.id} will be rejected as a provider.`, confirmLabel: 'Reject', action: () => runProviderAction(provider, 'reject_provider') })}
                      className={dangerBtn}>Reject</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'system' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-black">System</h2>
            <button type="button" onClick={() => void loadSettings()} disabled={settingsLoading} className={btn}>
              <RefreshCw className={`w-4 h-4 ${settingsLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          {settingsError && errorBox(settingsError, () => void loadSettings())}
          {settingsLoading && settings === null ? (
            loadingBox('Loading settings…')
          ) : settings ? (
            <>
              <div className={card}>
                <h3 className="text-sm font-black mb-2">🩺 Health checks</h3>
                {health ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    {[['API', health.api],['Database', health.database],['Stripe mode', health.stripeMode],['Stripe webhook', health.stripeWebhook],['Media storage', health.media],['Registration', health.registrationOpen ? 'open' : 'closed'],['Users in DB', health.users],['Check time', `${health.ms} ms`],['Checked', health.checkedAt ? new Date(health.checkedAt).toLocaleTimeString('en-IE') : '—']].map(([k,v]) => (
                      <div key={String(k)} className={`rounded-xl border px-3 py-2 ${isDark ? 'border-slate-800 bg-slate-800/40' : 'border-slate-200 bg-slate-50'}`}>
                        <div className={`text-[10px] font-bold uppercase ${muted}`}>{k}</div>
                        <div className="font-black">{String(v)} {['ok','live','configured','open'].includes(String(v)) ? '✅' : String(v)==='test' ? '🧪' : ''}</div>
                      </div>))}
                  </div>
                ) : <p className={`text-xs ${muted}`}>Health check unavailable — tap Refresh.</p>}
                <p className={`text-[11px] mt-2 ${muted}`}>Stripe test mode = test card 4242…, no real money. Media fallback = images in Supabase Storage until R2 public URL is set.</p>
              </div>
              <div className={card}>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h3 className="text-sm font-black">Registration</h3>
                    <p className={`text-xs mt-0.5 ${muted}`}>
                      {settings.registration_open
                        ? 'New accounts can register.'
                        : 'Registration is closed — new accounts cannot register. Existing users can still sign in.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.registration_open}
                    aria-label="Registration open"
                    disabled={busy === 'settings:registration'}
                    onClick={() => void toggleRegistration()}
                    className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-50 ${
                      settings.registration_open
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
                        : 'bg-red-500/10 border-red-500/50 text-red-500'
                    }`}
                  >
                    {busy === 'settings:registration' ? 'Saving…' : settings.registration_open ? 'Open' : 'Closed'}
                  </button>
                </div>
              </div>

              <div className={card}>
                <h3 className="text-sm font-black">Maintenance banner</h3>
                <p className={`text-xs mt-0.5 mb-3 ${muted}`}>
                  Shown at the top of the app for everyone. Leave empty and save to clear it.
                </p>
                <textarea
                  value={bannerDraft}
                  onChange={(e) => setBannerDraft(e.target.value)}
                  rows={3}
                  maxLength={280}
                  placeholder="e.g. Scheduled maintenance tonight 11pm–midnight. Some features may be unavailable."
                  aria-label="Maintenance banner text"
                  className={input}
                />
                <div className="flex gap-2 mt-3 flex-wrap">
                  <button type="button" disabled={busy === 'settings:banner'} onClick={() => void saveBanner()} className={primaryBtn}>
                    {busy === 'settings:banner' ? 'Saving…' : 'Save banner'}
                  </button>
                  <button
                    type="button"
                    disabled={busy === 'settings:banner' || !bannerDraft}
                    onClick={() => setBannerDraft('')}
                    className={btn}
                  >
                    Clear text
                  </button>
                </div>
                {settings.maintenance_banner && (
                  <p className={`text-[11px] mt-3 ${muted}`}>Currently live: “{settings.maintenance_banner}”</p>
                )}
              </div>


              {offers && (<>
              <div className={card}>
                <h3 className="text-sm font-black">1 · Subscription offer plans</h3>
                <p className={`text-xs mt-1 ${muted}`}>A discount plan for subscriptions, applied <strong>automatically at checkout</strong> — customers don’t enter a code. Only <strong>one</strong> plan can be “Use at checkout” at a time; the others stay saved for later. This is separate from promo codes and the free boost below.</p>
                {(offers.plans || [offers.founding]).filter(Boolean).map((plan: any) => (
                  <div key={plan.slug} className={`mt-4 rounded-xl border p-3 ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <strong className="text-sm">{plan.name}</strong>
                      {plan.isFounding && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">FOUNDING PLAN</span>}
                      {plan.autoApply && plan.enabled && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">LIVE AT CHECKOUT</span>}
                      {!plan.enabled && <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${isDark ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'}`}>OFF</span>}
                      <span className={`text-xs ${muted}`}>Claimed {plan.claimed} · <strong>{plan.left} places left</strong></span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                      <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Plan name</span>
                        <input defaultValue={plan.name} id={`plan-${plan.slug}-name`} className={input} /></label>
                      <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Banner text shown to users (optional)</span>
                        <input defaultValue={plan.bannerText || ''} id={`plan-${plan.slug}-banner`} placeholder="{name}: {percent}% off for {months} months — {left} places left!" className={input} /></label>
                      {([['percent','Discount %'],['months','Discount lasts (months)'],['places','Places total']] as const).map(([k,label]) => (
                        <label key={k} className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>{label}</span>
                        <input type="number" defaultValue={plan[k]} id={`plan-${plan.slug}-${k}`} className={input} /></label>
                      ))}
                    </div>
                    <p className={`text-[11px] font-bold uppercase mt-3 mb-1 ${muted}`}>Applies to these subscriptions</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                      {OFFER_PRODUCT_OPTIONS.map((o) => (
                        <label key={o.id} className="flex items-center gap-2 text-xs font-bold">
                          <input type="checkbox" id={`plan-${plan.slug}-applies-${o.id}`} defaultChecked={(plan.appliesTo || []).includes(o.id)} className="w-5 h-5" /> {o.label}
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-2 mt-3">
                      <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" id={`plan-${plan.slug}-enabled`} defaultChecked={plan.enabled} className="w-5 h-5" /> Plan on</label>
                      <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" id={`plan-${plan.slug}-auto`} defaultChecked={plan.autoApply} className="w-5 h-5" /> Use at checkout (only one plan)</label>
                    </div>
                    <div className="flex gap-2 mt-3 flex-wrap">
                      <button type="button" className={primaryBtn} onClick={async () => {
                        const v = (id: string) => document.getElementById(id) as HTMLInputElement;
                        try {
                          const r = await adminService.saveOfferPlan({ slug: plan.slug, name: v(`plan-${plan.slug}-name`).value,
                            banner_text: v(`plan-${plan.slug}-banner`).value, percent: Number(v(`plan-${plan.slug}-percent`).value),
                            months: Number(v(`plan-${plan.slug}-months`).value), places: Number(v(`plan-${plan.slug}-places`).value),
                            applies_to: OFFER_PRODUCT_OPTIONS.filter((o) => v(`plan-${plan.slug}-applies-${o.id}`).checked).map((o) => o.id),
                            enabled: v(`plan-${plan.slug}-enabled`).checked, auto_apply: v(`plan-${plan.slug}-auto`).checked });
                          setOffers({ ...offers, plans: r.plans, founding: r.plans.find((x: any) => x.isFounding) || r.plans[0] });
                          setNotice(`${plan.name} saved.`);
                        } catch (e) { setSettingsError(errMessage(e)); }
                      }}>Save plan</button>
                      {!plan.isFounding && plan.enabled && (
                        <button type="button" className={btn} onClick={async () => { try { const r = await adminService.deactivateOfferPlan(plan.slug); setOffers({ ...offers, plans: r.plans }); setNotice(`${plan.name} switched off.`); } catch (e) { setSettingsError(errMessage(e)); } }}>Switch off</button>
                      )}
                    </div>
                  </div>
                ))}
                <div className={`mt-4 rounded-xl border border-dashed p-3 ${isDark ? 'border-slate-700' : 'border-slate-300'}`}>
                  <h4 className="text-xs font-black">Create another offer plan</h4>
                  <p className={`text-xs mt-1 ${muted}`}>Like the founding plan, with its own name and banner — e.g. “Winter Launch”. It won’t affect checkout until you tick “Use at checkout” on it.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                    <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>New plan name</span>
                      <input value={newPlan.name} onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })} placeholder="e.g. Winter Launch" className={input} /></label>
                    <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Banner text (optional)</span>
                      <input value={newPlan.banner_text} onChange={(e) => setNewPlan({ ...newPlan, banner_text: e.target.value })} placeholder="{name}: {percent}% off for {months} months — {left} places left!" className={input} /></label>
                    {([['percent','Discount %'],['months','Discount lasts (months)'],['places','Places total']] as const).map(([k,label]) => (
                      <label key={k} className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>{label}</span>
                      <input type="number" value={newPlan[k]} onChange={(e) => setNewPlan({ ...newPlan, [k]: e.target.value })} className={input} /></label>
                    ))}
                  </div>
                  <button type="button" className={`${primaryBtn} mt-3`} disabled={!newPlan.name.trim()} onClick={async () => {
                    try { const r = await adminService.saveOfferPlan({ name: newPlan.name, banner_text: newPlan.banner_text,
                      percent: Number(newPlan.percent), months: Number(newPlan.months), places: Number(newPlan.places),
                      applies_to: ['bus_tier_2','bus_tier_3','provider_public','provider_private'], enabled: true, auto_apply: false });
                      setOffers({ ...offers, plans: r.plans }); setNewPlan({ name: '', banner_text: '', percent: '25', months: '6', places: '50' });
                      setNotice('Offer plan created — tick “Use at checkout” on it when you want it live.');
                    } catch (e) { setSettingsError(errMessage(e)); }
                  }}>Create plan</button>
                </div>
              </div>

              <div className={card}>
                <h3 className="text-sm font-black">2 · Free first classified boost</h3>
                <p className={`text-xs mt-1 ${muted}`}>Separate from the plans above. When on, each user’s <strong>first</strong> classified boost is free (once per user, no payment). Later boosts are paid as normal.</p>
                <label className="flex items-center gap-2 text-xs font-bold mt-3">
                  <input type="checkbox" checked={Boolean(offers.freeBoost ?? offers.founding?.freeBoost)} className="w-5 h-5"
                    onChange={async (e) => { try { const r = await adminService.updateOffers({ free_boost_enabled: e.target.checked }); setOffers({ ...offers, freeBoost: r.freeBoost }); setNotice(e.target.checked ? 'Free first boost is ON.' : 'Free first boost is OFF.'); } catch (err) { setSettingsError(errMessage(err)); } }} />
                  Give every user a free first boost
                </label>
              </div>

              <div className={card}>
                <h3 className="text-sm font-black">3 · Promo codes</h3>
                <p className={`text-xs mt-1 ${muted}`}>Codes you hand out (e.g. to a training centre). The customer types the code at checkout. A promo code replaces the automatic plan discount — they don’t stack.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Code customers type</span>
                    <input value={promoDraft.code} onChange={e=>setPromoDraft({...promoDraft,code:e.target.value.toUpperCase()})} placeholder="e.g. APPRENTICE50" className={`${input} uppercase`} /></label>
                  <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>% off (first payment)</span>
                    <input value={promoDraft.percent_off} disabled={promoDraft.free_month} onChange={e=>setPromoDraft({...promoDraft,percent_off:e.target.value})} type="number" className={`${input} disabled:opacity-40`} /></label>
                  <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Max uses (blank = unlimited)</span>
                    <input value={promoDraft.max_uses} onChange={e=>setPromoDraft({...promoDraft,max_uses:e.target.value})} type="number" className={input} /></label>
                  <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Expiry date — code stops working after this date</span>
                    <input value={promoDraft.expires_at} onChange={e=>setPromoDraft({...promoDraft,expires_at:e.target.value})} type="date" className={input} /></label>
                </div>
                <label className="flex items-center gap-2 text-xs font-bold mt-3">
                  <input type="checkbox" checked={promoDraft.free_month} onChange={e=>setPromoDraft({...promoDraft,free_month:e.target.checked})} className="w-5 h-5" />
                  Free first month instead of % off (100% off the first month of a subscription)
                </label>
                <button type="button" className={`${primaryBtn} mt-3`} disabled={!promoDraft.code.trim()} onClick={async () => { try { await adminService.createPromo({ code: promoDraft.code, percent_off: Number(promoDraft.percent_off), free_month: promoDraft.free_month, max_uses: promoDraft.max_uses ? Number(promoDraft.max_uses) : null, expires_at: promoDraft.expires_at || null }); setNotice(`Promo ${promoDraft.code} created.`); setOffers(await adminService.getOffers()); } catch (e) { setSettingsError(errMessage(e)); } }}>Create code</button>
                <ul className="mt-3 space-y-1 text-xs">
                  {(offers.promos || []).map((pr: any) => (
                    <li key={pr.code} className="flex items-center gap-2 flex-wrap"><span className="font-mono font-black">{pr.code}</span><span>{pr.free_month ? 'Free first month' : `${pr.percent_off}% off`} · used {pr.uses}{pr.max_uses ? `/${pr.max_uses}` : ''}{pr.expires_at ? ` · expires ${String(pr.expires_at).slice(0,10)}` : ' · no expiry'} · {pr.active ? 'active' : 'off'}</span>
                    {pr.active && <button type="button" className={btn} onClick={async () => { await adminService.deactivatePromo(pr.code); setOffers(await adminService.getOffers()); }}>Deactivate</button>}</li>
                  ))}
                </ul>
              </div>

              <div className={card}>
                <h3 className="text-sm font-black">4 · Benefit packages</h3>
                <p className={`text-xs mt-1 ${muted}`}>Included extras for subscribers — e.g. free job postings. Create a package, pick <strong>who gets it</strong> (plans), how many, how often and for how long. <strong>Several packages can apply at once and their credits add up.</strong> Granted automatically when a subscription pays/renews. The wording users read on plan cards is edited in <strong>Prices → Benefit lines</strong> (single source) — keep the two matching when you add or change a package.</p>
                {(offers.benefitPackages || []).map((pkg: any) => (
                  <div key={pkg.slug} className={`mt-4 rounded-xl border p-3 ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
                    <div className="flex items-center gap-2 flex-wrap"><strong className="text-sm">{pkg.name}</strong>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${pkg.active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-500/15 text-slate-400'}`}>{pkg.active ? 'ON' : 'OFF'}</span>
                      <span className={`text-xs ${muted}`}>{benefitRuleText(String(pkg.credit_type), Number(pkg.quantity) || 0, String(pkg.period))}{pkg.duration_months ? ` for ${pkg.duration_months} months` : ''}</span></div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                      <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Package name</span><AutoGrowTextarea defaultValue={pkg.name} id={`pkg-${pkg.slug}-name`} className={input} /></label>
                      <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Internal description (not shown on plan cards)</span><AutoGrowTextarea defaultValue={pkg.description || ''} id={`pkg-${pkg.slug}-desc`} className={input} /></label>
                      <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Benefit type</span>
                        <select defaultValue={pkg.credit_type} id={`pkg-${pkg.slug}-type`} className={`${inputBase} w-full min-h-[48px]`} onChange={(e)=>{const q=document.getElementById(`pkg-${pkg.slug}-qty-wrap`); if(q) q.style.display=['course_unlimited','profile_views','verified_badge','badge','none'].includes(e.target.value)?'none':'block';}}>
                          <option value="job_basic">Free Basic job postings</option><option value="ad_standard">Free Standard feed ads</option>
                          <option value="class_boost">Free classified boosts</option><option value="course_unlimited">Unlimited course listings</option><option value="course_monthly">Course listings per month</option>
                          <option value="stolen_regional">Free regional stolen-gear alerts</option><option value="job_priority">Free Priority job listings</option><option value="ad_featured">Free Featured ads</option><option value="search_priority">Featured placement in people search (days)</option><option value="extra_photos">Extra photos per classified listing</option><option value="profile_views">Profile view count</option><option value="verified_badge">Verified badge after admin verification</option><option value="badge">Profile badge</option><option value="none">No tracked benefit</option></select></label>
                      <label className="block" id={`pkg-${pkg.slug}-qty-wrap`} style={{display:['course_unlimited','profile_views','verified_badge','badge','none'].includes(pkg.credit_type)?'none':'block'}}><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Quantity</span><input type="number" defaultValue={pkg.quantity} id={`pkg-${pkg.slug}-qty`} className={input} /></label>
                      <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>How often</span>
                        <select defaultValue={pkg.period} id={`pkg-${pkg.slug}-period`} className={`${inputBase} w-full min-h-[48px]`}><option value="month">Per month</option><option value="once">Once</option></select></label>
                      <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Duration (months, 0 = while subscribed)</span><input type="number" defaultValue={pkg.duration_months} id={`pkg-${pkg.slug}-dur`} className={input} /></label>
                    </div>
                    <p className={`text-[11px] font-bold uppercase mt-3 mb-1 ${muted}`}>Who gets it</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">{OFFER_PRODUCT_OPTIONS.map((o) => (
                      <label key={o.id} className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" id={`pkg-${pkg.slug}-applies-${o.id}`} defaultChecked={(pkg.applies_to || []).includes(o.id)} className="w-5 h-5" /> {o.label}</label>))}</div>
                    <label className="flex items-center gap-2 text-xs font-bold mt-3"><input type="checkbox" id={`pkg-${pkg.slug}-active`} defaultChecked={pkg.active} className="w-5 h-5" /> Package on</label>
                    <div className="flex gap-2 mt-3 flex-wrap">
                      <button type="button" className={primaryBtn} onClick={async () => { const v=(id:string)=>document.getElementById(id) as HTMLInputElement;
                        try { const r=await adminService.saveBenefitPackage({ slug:pkg.slug, name:v(`pkg-${pkg.slug}-name`).value, description:v(`pkg-${pkg.slug}-desc`).value,
                          credit_type:v(`pkg-${pkg.slug}-type`).value, quantity:Number(v(`pkg-${pkg.slug}-qty`).value), period:v(`pkg-${pkg.slug}-period`).value,
                          duration_months:Number(v(`pkg-${pkg.slug}-dur`).value), applies_to:OFFER_PRODUCT_OPTIONS.filter(o=>v(`pkg-${pkg.slug}-applies-${o.id}`).checked).map(o=>o.id),
                          active:v(`pkg-${pkg.slug}-active`).checked }); setOffers({...offers,benefitPackages:r.packages}); setNotice(`${pkg.name} saved.`); } catch(e){ setSettingsError(errMessage(e)); } }}>Save package</button>
                      <button type="button" className={btn} onClick={async () => { try { const r=await adminService.deleteBenefitPackage(pkg.slug); setOffers({...offers,benefitPackages:r.packages}); setNotice(`${pkg.name} deleted.`); } catch(e){ setSettingsError(errMessage(e)); } }}>Delete</button>
                    </div>
                  </div>
                ))}
                <div className={`mt-4 rounded-xl border border-dashed p-3 ${isDark ? 'border-slate-700' : 'border-slate-300'}`}>
                  <h4 className="text-xs font-black">Create a benefit package</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                    <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Package name</span><AutoGrowTextarea value={newPkg.name} onChange={e=>setNewPkg({...newPkg,name:e.target.value})} placeholder="e.g. Launch job credits" className={input} /></label>
                    <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Internal description (not shown on plan cards)</span><AutoGrowTextarea value={newPkg.description} onChange={e=>setNewPkg({...newPkg,description:e.target.value})} placeholder="e.g. Two extra free job postings are included every month." className={input} /></label>
                    <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Benefit type</span>
                      <select value={newPkg.credit_type} onChange={e=>setNewPkg({...newPkg,credit_type:e.target.value})} className={`${inputBase} w-full min-h-[48px]`}>
                        <option value="job_basic">Free Basic job postings</option><option value="ad_standard">Free Standard feed ads</option>
                        <option value="class_boost">Free classified boosts</option><option value="course_unlimited">Unlimited course listings</option><option value="course_monthly">Course listings per month</option>
                        <option value="stolen_regional">Free regional stolen-gear alerts</option><option value="job_priority">Free Priority job listings</option><option value="ad_featured">Free Featured ads</option><option value="search_priority">Featured placement in people search (days)</option><option value="extra_photos">Extra photos per classified listing</option><option value="profile_views">Profile view count</option><option value="verified_badge">Verified badge after admin verification</option><option value="badge">Profile badge</option><option value="none">No tracked benefit</option></select></label>
                    {!['course_unlimited','profile_views','verified_badge','badge','none'].includes(newPkg.credit_type) && <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Quantity</span><input type="number" value={newPkg.quantity} onChange={e=>setNewPkg({...newPkg,quantity:e.target.value})} className={input} /></label>}
                    <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>How often</span>
                      <select value={newPkg.period} onChange={e=>setNewPkg({...newPkg,period:e.target.value})} className={`${inputBase} w-full min-h-[48px]`}><option value="month">Per month</option><option value="once">Once</option></select></label>
                    <label className="block"><span className={`block text-[11px] font-bold uppercase mb-1 ${muted}`}>Duration (months, 0 = while subscribed)</span><input type="number" value={newPkg.duration_months} onChange={e=>setNewPkg({...newPkg,duration_months:e.target.value})} className={input} /></label>
                  </div>
                  <p className={`text-[11px] font-bold uppercase mt-3 mb-1 ${muted}`}>Who gets it</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">{OFFER_PRODUCT_OPTIONS.map((o) => (
                    <label key={o.id} className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={newPkg.applies_to.includes(o.id)} className="w-5 h-5"
                      onChange={e=>setNewPkg({...newPkg,applies_to:e.target.checked?[...newPkg.applies_to,o.id]:newPkg.applies_to.filter(x=>x!==o.id)})} /> {o.label}</label>))}</div>
                  <button type="button" className={`${primaryBtn} mt-3`} disabled={!newPkg.name.trim() || !newPkg.applies_to.length} onClick={async () => {
                    try { const r=await adminService.saveBenefitPackage({ name:newPkg.name, description:newPkg.description, credit_type:newPkg.credit_type,
                      quantity:Number(newPkg.quantity), period:newPkg.period, duration_months:Number(newPkg.duration_months), applies_to:newPkg.applies_to, active:true });
                      setOffers({...offers,benefitPackages:r.packages}); setNewPkg({name:'',description:'',credit_type:'job_basic',quantity:'1',period:'month',duration_months:'0',applies_to:['bus_tier_2']});
                      setNotice('Benefit package created and ON.'); } catch(e){ setSettingsError(errMessage(e)); } }}>Create package</button>
                </div>
              </div>
              </>)}
              <div className="rounded-2xl border border-red-500/50 bg-red-500/5 p-4 sm:p-5">
                <h3 className="text-sm font-black text-red-500 flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5" /> Wipe test data
                </h3>
                <p className={`text-xs mt-1 ${muted}`}>
                  Permanently deletes test/seed data as defined by the server. This cannot be undone.
                  Type <strong>WIPE</strong> to enable the button.
                </p>
                <div className="flex gap-2 mt-3 flex-wrap">
                  <input
                    value={wipeText}
                    onChange={(e) => setWipeText(e.target.value)}
                    placeholder="Type WIPE"
                    aria-label="Type WIPE to confirm test-data wipe"
                    autoComplete="off"
                    className={`${inputBase} w-40`}
                  />
                  <button
                    type="button"
                    disabled={wipeText !== 'WIPE' || busy === 'system:wipe'}
                    onClick={() =>
                      openConfirm({
                        title: 'Wipe test data?',
                        body: 'This permanently deletes test/seed data and cannot be undone.',
                        confirmLabel: 'Wipe test data',
                        action: runWipe,
                      })
                    }
                    className={dangerBtn}
                  >
                    <Trash2 className="w-4 h-4" /> {busy === 'system:wipe' ? 'Wiping…' : 'Wipe test data'}
                  </button>
                </div>
                {wipeResult && (
                  <div className={`mt-4 rounded-xl border p-3 text-xs ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                    <div className="font-black mb-1">Wipe result</div>
                    {Object.keys(wipeResult).length === 0 ? (
                      <p className={muted}>Nothing was deleted.</p>
                    ) : (
                      <ul className="space-y-1">
                        {Object.entries(wipeResult).map(([key, value]) => (
                          <li key={key} className="flex justify-between gap-3">
                            <span className="font-mono">{key}</span>
                            <span className="font-mono font-bold">{textValue(value)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-black">Audit log</h2>
            <button type="button" onClick={() => void loadAudit()} disabled={auditLoading} className={btn}>
              <RefreshCw className={`w-4 h-4 ${auditLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          <form className="flex gap-2 flex-wrap" onSubmit={async e=>{e.preventDefault(); setAuditLoading(true); try{setAudit(await adminService.getAuditSearch(auditQuery));}catch(err){setAuditError(errMessage(err));}finally{setAuditLoading(false);}}}>
            <input value={auditQuery} onChange={e=>setAuditQuery(e.target.value)} placeholder="Search action, e.g. pricing, user.suspend, wipe…" aria-label="Search audit log" className={`${input} flex-1 min-w-[min(200px,100%)]`} />
            <button type="submit" className={primaryBtn}><Search className="w-4 h-4" /> Search</button>
            <button type="button" className={btn} onClick={()=>downloadCsv('crafted-audit-log.csv',(audit||[]).map(e=>({action:e.action,detail:JSON.stringify(e.detail),admin:e.admin_id,at:e.created_at})))}>⬇ Export CSV</button>
          </form>
          {auditError && errorBox(auditError, () => void loadAudit())}
          {auditLoading && audit === null ? (
            loadingBox('Loading audit log…')
          ) : audit && audit.length === 0 ? (
            <div className={card}><p className={`text-sm ${muted}`}>No admin actions recorded yet.</p></div>
          ) : (
            <div className="space-y-3">
              {(audit || []).map((entry) => (
                <div key={String(entry.id)} className={card}>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="font-mono text-xs font-black text-amber-500">{entry.action}</span>
                    <span className={`text-[11px] ${muted}`}>{formatDate(entry.created_at)}</span>
                  </div>
                  <div className={`text-xs mt-1 break-words ${muted}`}>{textValue(entry.detail)}</div>
                  <div className={`text-[11px] mt-1 font-mono break-all ${muted}`}>Admin: {entry.admin_id || '—'}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={confirm.title}>
          <div className={`border rounded-3xl max-w-md w-full p-5 shadow-2xl space-y-3 ${isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
            <h2 className="text-base font-black flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" /> {confirm.title}
            </h2>
            <p className={`text-sm ${muted}`}>{confirm.body}</p>
            {confirm.typed && (
              <input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={`Type ${confirm.typed}`}
                aria-label={`Type ${confirm.typed} to confirm`}
                autoComplete="off"
                className={input}
              />
            )}
            {confirmError && <p className="text-sm font-semibold text-red-500">{confirmError}</p>}
            <div className="flex gap-2 justify-end flex-wrap pt-1">
              <button type="button" disabled={confirmBusy} onClick={() => setConfirm(null)} className={btn}>
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy || (confirm.typed !== undefined && confirmText !== confirm.typed)}
                onClick={() => void runConfirm()}
                className={dangerBtn}
              >
                {confirmBusy ? 'Working…' : confirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
