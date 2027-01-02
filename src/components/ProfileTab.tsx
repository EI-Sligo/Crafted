import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Award,
  Briefcase,
  MapPin,
  Phone,
  Mail,
  Camera,
  Plus,
  Crown,
  User,
  CheckCircle,
  Database,
  RefreshCw,
  FolderKanban,
  FileText,
  X,
  Users,
  MessageSquare,
  UserCheck,
  Trash2,
  ExternalLink,
  Sun,
  Moon,
  Navigation,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  BookOpen,
  Play,
  Zap,
  ThumbsUp,
  Wrench,
  Eye,
  Factory,
  Star,
  Lock,
  CreditCard,
  Receipt,
} from 'lucide-react';
import { UserProfile, PortfolioProject, WorkHistoryItem, GeoLocation, CustomUserGroup } from '../types';
import { initialsFor } from '../utils/initials';
import { storageService } from '../services/storage';
import { APP_CONFIG } from '../config/appConfig';
import { uploadImageFile } from '../services/mediaUpload';
import { supabaseService } from '../services/supabaseService';
import { authService } from '../services/authService';
import { stripeService } from '../services/stripeService';
import { auditDatabaseIntegrity } from '../utils/calculations';
import { useTheme } from '../context/ThemeContext';
import { EditGeneralProfileModal } from './EditGeneralProfileModal';
import { EditDigitalCvModal } from './EditDigitalCvModal';
import { ManageCertificationsModal } from './ManageCertificationsModal';
import { AdCreatorModal } from './AdCreatorModal';
import { CvPortfolioSection } from './CvPortfolioSection';
import { AccountDeletionCard } from './AccountDeletionCard';
import { ToolsTab } from './ToolsTab';
import { ProfileReviews } from './ProfileReviews';
import { HomeownerHome } from './HomeownerHome';
import { useCountryPack } from '../context/CountryContext';
import { credentialById, formatMoney, formatDistance, formatLocation, tradeStatusLabel } from '../config/countries';
import { applyTradeStatus, tradeStatusOf } from '../utils/tradeStatus';
import { PROVIDER_PLANS, hasActiveProviderPlan, isPublicProviderCategory, providerPlanForCategory } from '../utils/providerPricing';
import { fetchOfferings, fetchPricingEuros, priceEuros, type Offering } from '../services/pricingService';
import { fetchFoundingOffer, foundingBannerText, type FoundingOffer } from '../utils/offers';
import { PlanCard } from './PlanCard';
import { groupPlans } from '../utils/planOrdering';
import { BillingHistory } from './BillingHistory';

interface ProfileTabProps {
  currentUser: UserProfile;
  currentLocation: GeoLocation;
  onTriggerStripeCheckout: (item: { title: string; priceEuros: number; type: 'boost' | 'subscription' | 'job'; productId?: string; billingInterval?: 'month' | 'year' }) => void;
  onOpenConversation?: (convId: string) => void;
  onOpenUserProfile?: (user: UserProfile) => void;
  isGpsAuto?: boolean;
  onDetectGpsLocation?: () => void;
  gpsLoading?: boolean;
  locationMethodDesc?: string;
  onLogout?: () => void;
  onNavigateFind?: () => void;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({
  currentUser,
  currentLocation,
  onTriggerStripeCheckout,
  onOpenConversation,
  onOpenUserProfile,
  isGpsAuto = false,
  onDetectGpsLocation,
  gpsLoading = false,
  locationMethodDesc = '',
  onLogout,
  onNavigateFind,
}) => {
  const pack = useCountryPack();
  const { isDark, theme, toggleTheme, setTheme } = useTheme();
  const [user, setUser] = useState<UserProfile>(currentUser);

  useEffect(() => {
    setUser(currentUser);
  }, [currentUser]);

  const [pricing, setPricing] = useState<Map<string, number>>(new Map());
  const [offerings, setOfferings] = useState<Map<string, Offering>>(new Map());
  const [founding, setFounding] = useState<FoundingOffer | null>(null);
  const [profileViews, setProfileViews] = useState<{total:number;last30d:number}|null>(null);
  const [billingInterval, setBillingInterval] = useState<'month' | 'year'>('month');
  useEffect(() => { fetchFoundingOffer().then(setFounding); import('../services/sessionToken').then(async ({getFreshAccessToken})=>{ const t=await getFreshAccessToken().catch(()=>null); if(t) fetch('/api/my-profile-views',{headers:{authorization:`Bearer ${t}`}}).then(r=>r.ok?r.json():null).then(setProfileViews).catch(()=>{}); }); }, []);
  // Refresh plan fields from the server on open (and when Tiers/settings
  // opens): local cache can be stale after Stripe webhook grants, which
  // showed the wrong current plan/price.
  useEffect(() => {
    let mounted = true;
    fetchPricingEuros().then((p) => { if (mounted) setPricing(p); });
    fetchOfferings().then((o) => { if (mounted) setOfferings(o); });
    supabaseService.getProfileById(currentUser.id).then((fresh) => {
      if (!mounted || !fresh) return;
      setUser((prev) => {
        const merged = { ...prev, premiumTier: fresh.premiumTier, businessTier: fresh.businessTier, providerPlan: fresh.providerPlan, providerStatus: fresh.providerStatus, providerExpiresAt: fresh.providerExpiresAt };
        storageService.updateCurrentUser(merged);
        return merged;
      });
    }).catch(() => undefined);
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.id]);

  useEffect(() => {
    const unsubscribe = storageService.subscribe(() => {
      const fresh = storageService.getCurrentUser();
      if (fresh) setUser(fresh);
      setCustomGroups(storageService.getCustomGroups());
    });
    return () => unsubscribe();
  }, []);
  // Profile is split into a home menu + focused pages (subscriptions,
  // billing, CV, portfolio, status, groups, reputation, supplier, privacy,
  // account, tools) instead of one long scroll. Every page has back nav.
  type ProfilePage = 'home' | 'subscriptions' | 'billing' | 'cv' | 'portfolio' | 'status' | 'groups' | 'reputation' | 'supplier' | 'privacy' | 'account' | 'tools';
  const [page, setPage] = useState<ProfilePage>('home');
  const openPage = (next: ProfilePage) => { setPage(next); try { window.scrollTo({ top: 0 }); } catch { /* ignore */ } };
  // Notification deep links land on the exact page: review -> Reputation,
  // billing/credit/payment -> Billing, document/tool/snag/variation -> Tools.
  useEffect(() => {
    try {
      if (sessionStorage.getItem('crafted-deep-link-review')) { setPage('reputation'); return; }
      const dl = JSON.parse(sessionStorage.getItem('crafted-deep-link') || 'null');
      if (dl && Date.now() - dl.at < 5 * 60 * 1000) {
        const type = String(dl.type || '');
        if (type.startsWith('billing') || type.startsWith('credit') || type.startsWith('payment')) setPage('billing');
        else if (type.startsWith('document') || dl.linkType === 'document' || dl.linkType === 'tools'
          || type.startsWith('snag') || type.startsWith('variation')) setPage('tools');
      }
    } catch { /* ignore */ }
  }, []);
  const [showAddProjectModal, setShowAddProjectModal] = useState(false);
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);
  const [customGroups, setCustomGroups] = useState<CustomUserGroup[]>(storageService.getCustomGroups());

  // Separate Modal states for each tab
  const [showEditGeneralModal, setShowEditGeneralModal] = useState(false);
  const [showEditCvModal, setShowEditCvModal] = useState(false);
  const [showManageCertsModal, setShowManageCertsModal] = useState(false);

  // Business Ad state
  const [showAdModal, setShowAdModal] = useState(false);


  // Form states for adding a portfolio project
  const [projectTitle, setProjectTitle] = useState('');
  const [projectTrade, setProjectTrade] = useState(user.trade);
  const [projectLocation, setProjectLocation] = useState(currentLocation.town);
  const [projectDesc, setProjectDesc] = useState('');
  const [projectImages, setProjectImages] = useState<string[]>([]);
  const [isCompressingProjectImg, setIsCompressingProjectImg] = useState(false);

  // Group creation form
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');

  // Business Profile states
  const [accountType, setAccountType] = useState<'personal' | 'business' | 'training_provider' | 'supplier'>(user.accountType || 'personal');
  const [businessCategory, setBusinessCategory] = useState<NonNullable<UserProfile['businessCategory']>>(user.businessCategory || 'contractor_employer');
  const [businessTier, setBusinessTier] = useState<'standard' | 'employer_pro' | 'manufacturer_showcase'>(user.businessTier || 'standard');
  const [trainingProviderCategory, setTrainingProviderCategory] = useState<'government_nonprofit' | 'etb' | 'technological_university' | 'private_provider'>(user.trainingProviderCategory || 'etb');

  const tradeStatus = tradeStatusOf(user);
  const isCompanyOrBusiness = tradeStatus === 'employer_business' || user.accountType === 'training_provider';
  const isApprentice = tradeStatus === 'apprentice';

  const handleSaveAccountType = () => {
    const nextStatus = accountType === 'business' || accountType === 'training_provider' || accountType === 'supplier'
      ? 'employer_business'
      : tradeStatus === 'employer_business'
        ? 'experienced_tradesperson'
        : tradeStatus;
    const isProvider = accountType === 'training_provider';
    const updated = applyTradeStatus({
      ...user,
      accountType,
      businessCategory: accountType === 'business' || accountType==='supplier' ? businessCategory : undefined,
      supplierType: accountType==='supplier' ? (['supplier','manufacturer','wholesaler'].includes(businessCategory) ? businessCategory as any : 'supplier') : undefined,
      supplierStatus: accountType==='supplier' ? (user.supplierStatus==='verified'?'verified':'pending_verification') : 'none',
      companyName: accountType==='supplier' ? (user.companyName || user.name) : user.companyName,
      businessTier: accountType === 'business' ? businessTier : 'standard',
      trainingProviderCategory: isProvider ? trainingProviderCategory : undefined,
      // Self-declared state/ETB/TU providers are pending verification
      // until manually verified server-side; never claim verified here.
      providerStatus: isProvider && isPublicProviderCategory(trainingProviderCategory)
        ? (user.providerStatus === 'verified' ? 'verified' : 'pending_verification')
        : 'none',
    }, nextStatus);
    setUser(updated);
    storageService.updateCurrentUser(updated);
    void (async()=>{ await supabaseService.upsertProfile(updated).catch(()=>{}); if(accountType==='supplier'){ const {getFreshAccessToken}=await import('../services/sessionToken'); const tok=await getFreshAccessToken().catch(()=>null); if(tok) await fetch('/api/supplier/claim',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${tok}`},body:'{}'}).catch(()=>{}); } })();
    if (isProvider && isPublicProviderCategory(trainingProviderCategory) && user.providerStatus !== 'verified') {
      void (async()=>{ const {getFreshAccessToken}=await import('../services/sessionToken'); const tok=await getFreshAccessToken().catch(()=>null); if(tok) await fetch('/api/provider/verification',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${tok}`},body:JSON.stringify({orgType:trainingProviderCategory,orgName:user.companyName||user.name,emailDomain:(user.email||'').split('@')[1]||'',details:'Submitted from profile'})}).catch(()=>{}); })();
      alert('Verification submitted — no payment now. Draft courses while you wait; publishing and the €19.99 reduced rate unlock after admin approval.');
      return;
    }
    if (isProvider) {
      const planId = providerPlanForCategory(trainingProviderCategory);
      const plan = PROVIDER_PLANS[planId];
      if (!(hasActiveProviderPlan(user) && user.providerPlan === planId)) {
        // No provider type is free: prompt the matching subscription.
        onTriggerStripeCheckout({ title: `${offerings.get(planId)?.name || plan.name} Subscription`, priceEuros: priceEuros(pricing, planId, plan.priceEuros), type: 'subscription', productId: planId });
        return;
      }
    }
    alert('Account type and profile persona successfully saved!');
  };

  // Database audit result
  const [auditResult, setAuditResult] = useState<any | null>(null);

  const refreshGroups = () => {
    setCustomGroups(storageService.getCustomGroups());
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    try {
      const uploaded = await uploadImageFile(files[0], { maxDimension: 600, quality: 0.8 });
      const updatedUser = { ...user, avatar: uploaded.url };
      setUser(updatedUser);
      storageService.updateCurrentUser(updatedUser);
      await supabaseService.upsertProfile(updatedUser);
    } catch (err: any) {
      console.error('Avatar upload failed', err);
      alert(err?.message || 'Avatar upload failed. Please try again.');
    }
  };

  const handleProjectImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsCompressingProjectImg(true);
    try {
      const uploaded = await uploadImageFile(files[0]);
      setProjectImages([uploaded.url]);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || 'Photo upload failed. Please try again.');
    } finally {
      setIsCompressingProjectImg(false);
    }
  };

  const handleAddProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectTitle.trim()) return;

    const newProj: PortfolioProject = {
      id: `proj_${Date.now()}`,
      title: projectTitle.trim(),
      trade: projectTrade,
      completionDate: 'Recently Completed',
      location: projectLocation,
      description: projectDesc.trim(),
      images:
        projectImages.length > 0
          ? projectImages
          : ['https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=800&q=80'],
    };

    const updatedPortfolio = [newProj, ...user.portfolio];
    const updatedUser = { ...user, portfolio: updatedPortfolio };
    setUser(updatedUser);
    storageService.updateCurrentUser(updatedUser);
    void supabaseService.upsertProfile(updatedUser).catch((err) => {
      console.error('Portfolio sync failed', err);
      alert('Project saved on this device, but syncing it failed. Please check your connection.');
    });

    setProjectTitle('');
    setProjectDesc('');
    setProjectImages([]);
    setShowAddProjectModal(false);
  };

  const handleCreateCustomGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;

    storageService.createCustomGroup(newGroupName.trim(), newGroupDesc.trim(), []);
    setNewGroupName('');
    setNewGroupDesc('');
    setShowNewGroupModal(false);
    refreshGroups();
  };

  const handleStartGroupChat = (group: CustomUserGroup) => {
    const convId = storageService.startGroupConversation(group);
    if (onOpenConversation) onOpenConversation(convId);
  };

  const runDatabaseAudit = () => {
    const state = {
      users: storageService.getUsers(),
      posts: storageService.getPosts(),
      comments: storageService.getComments(),
      marketplaceItems: storageService.getMarketplaceItems(),
    };
    const audit = auditDatabaseIntegrity(state as any);
    setAuditResult(audit);
  };

  const followedUsers = storageService.getUsers().filter((u) => user.followingUserIds.includes(u.id));


  // Current plan(s) — names/prices/copy come live from /api/pricing
  // (admin Prices & offerings), the single source users see everywhere.
  const PLAN_PRODUCT_IDS = ['homeowner_free', 'bus_tier_2', 'apprentice_sponsor', 'bus_tier_3', 'master_contractor', 'provider_public', 'provider_private'] as const;
  const PLAN_FALLBACK: Record<string, { name: string; price: number }> = {
    homeowner_free: { name: 'Homeowner Free', price: 0 },
    bus_tier_2: { name: 'Employer Pro', price: 29.99 },
    apprentice_sponsor: { name: 'Supporter', price: 9.99 },
    bus_tier_3: { name: 'Manufacturer Showcase', price: 49.99 },
    master_contractor: { name: 'Master Contractor', price: 19.99 },
    provider_public: { name: PROVIDER_PLANS.provider_public.name, price: PROVIDER_PLANS.provider_public.priceEuros },
    provider_private: { name: PROVIDER_PLANS.provider_private.name, price: PROVIDER_PLANS.provider_private.priceEuros },
  };
  const isCurrentPlanId = (productId: string) =>
    (productId === 'homeowner_free' && user.accountType === 'homeowner') ||
    (productId === 'bus_tier_2' && user.businessTier === 'employer_pro') ||
    (productId === 'bus_tier_3' && user.businessTier === 'manufacturer_showcase') ||
    (productId === 'apprentice_sponsor' && user.premiumTier === 'apprentice_sponsor') ||
    (productId === 'master_contractor' && user.premiumTier === 'master_contractor') ||
    (hasActiveProviderPlan(user) && user.providerPlan === productId);
  const currentPlanIds = PLAN_PRODUCT_IDS.filter(isCurrentPlanId);
  const planName = (productId: string) => offerings.get(productId)?.name || PLAN_FALLBACK[productId]?.name || productId;
  const planMonthly = (productId: string) => priceEuros(pricing, productId, PLAN_FALLBACK[productId]?.price ?? 0);
  const currentPlanSummary = currentPlanIds.length
    ? currentPlanIds.map((id) => `${planName(id)} (${formatMoney(pack, planMonthly(id))}/mo)`).join(' · ')
    : user.accountType === 'homeowner' ? `${planName('homeowner_free')} — no subscription required` : 'Free — no subscription';
  const openBillingPortal = async () => {
    try { const url = await stripeService.createPortalSession(); window.location.href = url; }
    catch (e: any) { alert(e?.message || 'Could not open billing portal.'); }
  };
  const PAGE_TITLES: Record<Exclude<ProfilePage, 'home'>, string> = {
    subscriptions: 'Subscriptions', billing: 'Billing & invoices', cv: 'CV', portfolio: 'Portfolio',
    status: 'Status & tickets', groups: 'Site groups', reputation: 'Reputation',
    supplier: 'Supplier profile', privacy: 'Privacy & your data', account: 'Account & settings', tools: 'Business Tools',
  };
  const menuCard = `rounded-2xl border overflow-hidden ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'}`;
  const menuRow = `w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left cursor-pointer transition ${isDark ? 'hover:bg-slate-800/70' : 'hover:bg-slate-50'}`;


  const subscriptionsPage = (
        <div className="space-y-4">
          {foundingBannerText(founding) && (
            <div className="rounded-xl p-4 border border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-sm font-black">
              {foundingBannerText(founding)}
            </div>
          )}
          <div className={`rounded-2xl p-4 sm:p-5 border shadow-sm ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            <div className="text-xs font-bold text-amber-500">Your current plan</div>
            <div className={`text-xl font-black mt-1 break-words ${isDark ? 'text-white' : 'text-slate-900'}`}>{currentPlanSummary}</div>
            <p className={`text-[11px] mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Prices include VAT where applicable. Monthly or annual (2 months free) — renews until cancelled.</p>
            <div className="flex gap-2 flex-wrap mt-3">
              <button type="button" onClick={() => openPage('billing')} className="bg-slate-700 hover:bg-slate-600 text-white font-bold px-4 py-2 rounded-xl text-xs min-h-[44px] cursor-pointer">Manage subscription</button>
              <button type="button" onClick={() => openPage('billing')} className={`font-bold px-4 py-2 rounded-xl text-xs min-h-[44px] cursor-pointer border ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`}>Invoices &amp; receipts</button>
            </div>
            {profileViews && <p className="text-xs font-bold mt-3">Your profile views: {profileViews.total} total · {profileViews.last30d} in last 30 days</p>}
          </div>
          {user.accountType === 'homeowner' && (
            <p className={`text-xs rounded-xl p-3 border ${isDark ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300' : 'bg-emerald-50 border-emerald-300 text-emerald-800'}`}>
              Your <strong>{planName('homeowner_free')}</strong> plan covers finding and messaging tradespeople, job enquiries, received quotes/invoices and reviews. The plans below are optional — no upgrade is required.
            </p>
          )}
          <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Billing period">
            {(['month', 'year'] as const).map((iv) => (
              <button key={iv} type="button" aria-pressed={billingInterval === iv} onClick={() => setBillingInterval(iv)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-black border cursor-pointer ${billingInterval === iv ? 'bg-amber-500 text-slate-950 border-amber-500' : isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`}>
                {iv === 'month' ? 'Monthly' : 'Annual — 2 months free'}
              </button>
            ))}
            <span className="text-[11px] opacity-70">Annual = pay for 10 months. Credits still arrive monthly.</span>
          </div>
          {groupPlans(PLAN_PRODUCT_IDS, (productId) => ({
            productId,
            price: billingInterval === 'year' && (offerings.get(productId)?.annualEnabled ?? true)
              ? (offerings.get(productId)?.annualPriceEuros ?? planMonthly(productId) * 10)
              : planMonthly(productId),
            sortOrder: offerings.get(productId)?.sortOrder,
            name: planName(productId),
          })).map((group) => (
            <section key={group.id} aria-label={`${group.label} plans`} className="space-y-2">
              <h3 className={`text-xs font-black uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{group.label}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {group.items.map((productId) => {
                  const offering = offerings.get(productId);
                  const current = isCurrentPlanId(productId);
                  const monthlyPrice = planMonthly(productId);
                  const annualAvailable = offering ? offering.annualEnabled : true;
                  const showAnnual = billingInterval === 'year' && annualAvailable;
                  const displayPrice = showAnnual ? (offering?.annualPriceEuros ?? monthlyPrice * 10) : monthlyPrice;
                  return (
                <PlanCard key={productId} isDark={isDark}
                  name={planName(productId)}
                  tagline={offering?.tagline || ''}
                  description={offering?.description || ''}
                  benefits={offering?.benefits || []}
                  priceText={formatMoney(pack, displayPrice)}
                  priceSuffix={productId === 'homeowner_free' ? '· free forever' : `/ ${showAnnual ? 'year' : 'month'}${showAnnual ? ` (${offering?.annualMonthsFree ?? 2} months free)` : ''}`}
                  current={current}
                  actionLabel={current ? (productId === 'homeowner_free' ? '✓ Current plan — free, no upgrade required' : '✓ Current plan') : productId === 'homeowner_free' ? 'Free for homeowner accounts' : `Upgrade via Stripe (${formatMoney(pack, displayPrice)}/${showAnnual ? 'yr' : 'mo'})`}
                  actionDisabled={current || productId === 'homeowner_free'}
                  onAction={() => onTriggerStripeCheckout({ title: `${planName(productId)} Subscription (${showAnnual ? 'Annual' : 'Monthly'})`, priceEuros: displayPrice, type: 'subscription', productId, billingInterval: showAnnual ? 'year' : 'month' })}
                />
                  );
                })}
              </div>
            </section>
          ))}
        </div>
  );
  const billingPage = (
        <div className="space-y-4">
          <div className={`rounded-2xl p-4 sm:p-5 border shadow-sm ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            <div className="text-xs font-bold text-amber-500 flex items-center gap-1.5"><CreditCard className="w-4 h-4" /> Subscription billing</div>
            <div className={`text-lg font-black mt-1 break-words ${isDark ? 'text-white' : 'text-slate-900'}`}>{currentPlanSummary}</div>
            <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Your invoices and receipts are below. To update your card or cancel, use the secure Stripe billing portal — cancelling stops future renewals and your plan stays active until the end of the period you have paid for. Prices include VAT where applicable.</p>
            <div className="flex gap-2 flex-wrap mt-3">
              <button type="button" onClick={openBillingPortal} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer shadow-sm"><ExternalLink className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />Open Stripe billing portal (external)</button>
              <button type="button" onClick={() => openPage('subscriptions')} className={`font-bold px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer border ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`}>View plans</button>
            </div>
          </div>
          <BillingHistory isDark={isDark} />
        </div>
  );

  if (user.accountType === 'homeowner') {
    if (page === 'subscriptions' || page === 'billing') {
      return (
        <div className="pb-16 max-w-3xl mx-auto px-3 sm:px-4 py-4 space-y-4">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => openPage('home')} aria-label="Back to profile"
              className={`inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-xl text-xs font-black border cursor-pointer ${isDark ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-800 shadow-sm'}`}>
              <ChevronLeft className="w-4 h-4" /> Profile
            </button>
            <h2 className={`text-base font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{PAGE_TITLES[page]}</h2>
          </div>
          {page === 'subscriptions' ? subscriptionsPage : billingPage}
        </div>
      );
    }
    return (
      <div className="pb-16 max-w-3xl mx-auto px-3 sm:px-4 py-4 space-y-4">
        <div className={`rounded-2xl p-4 sm:p-5 border ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'}`}>
          <h1 className={`text-lg font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{user.name}</h1>
          <p className="text-xs c-muted">Homeowner · {formatLocation(pack, user.location)} · {user.email}</p>
          {onLogout && <button onClick={onLogout} className="c-btn-secondary px-3 py-2 min-h-[44px] text-sm mt-3">Sign out</button>}
        </div>
        {/* Current plan summary — Homeowner Free, no upgrade required */}
        <div className={`rounded-2xl p-4 sm:p-5 border shadow-sm ${isDark ? 'bg-slate-900 border-amber-500/40' : 'bg-white border-amber-300'}`}>
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="text-xs font-bold text-amber-500 flex items-center gap-1.5"><Crown className="w-4 h-4" /> Your current plan</div>
              <div className={`text-lg font-black mt-1 break-words ${isDark ? 'text-white' : 'text-slate-900'}`}>{planName('homeowner_free')} — {formatMoney(pack, 0)}</div>
              {offerings.get('homeowner_free')?.tagline && <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{offerings.get('homeowner_free')!.tagline}</p>}
            </div>
            <button type="button" onClick={() => openPage('subscriptions')} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer shadow-sm shrink-0">View plans</button>
          </div>
        </div>
        <HomeownerHome currentUser={user}
          onFind={() => onNavigateFind?.()}
          onUpgraded={() => window.location.reload()} />
      </div>
    );
  }

  return (
    <div className="pb-16 max-w-3xl mx-auto px-3 sm:px-4 py-4 space-y-4">
      {page === 'home' && (<>
      {/* Top Banner */}
      <div className={`rounded-3xl p-4 sm:p-8 border relative overflow-hidden shadow-xl ${
        isDark ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border-slate-800' : 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-900 text-white border-slate-800'
      }`}>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-10 hidden sm:block">
          <User className="w-48 h-48 text-amber-500" />
        </div>
        <div className="relative z-10 space-y-3 max-w-2xl">
          <div className="inline-flex items-center space-x-2 bg-amber-500/20 text-amber-400 border border-amber-500/30 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider">
            <Award className="w-3.5 h-3.5" />
            <span>{pack.adjective} Trade Credentials & Digital CV</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Tradesperson Profile
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Build your CV and portfolio: qualifications, tickets, experience and work photos for every trade.
          </p>

          <div className="pt-1">
            <button
              onClick={() => setShowEditGeneralModal(true)}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-lg"
            >
              <span>Edit Profile Details</span>
            </button>
          </div>
        </div>
      </div>

      {/* Profile Header Card */}
      <div
        className={`rounded-2xl p-4 sm:p-5 shadow-sm space-y-4 border transition-colors ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center justify-between pb-2 border-b border-slate-700/30">
          <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {user.accountType === 'business' ? 'Business Profile & Operations' : 'Trade Profile & Digital CV'}
          </span>
          <button
            onClick={() => setShowEditGeneralModal(true)}
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3.5 py-1.5 rounded-xl text-xs transition cursor-pointer shadow-sm flex items-center space-x-1 shrink-0"
          >
            <span>Edit Profile Details</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center space-y-3 sm:space-y-0 sm:space-x-4">
          {/* Avatar with Camera badge */}
          <div className="relative shrink-0">
            <label htmlFor="avatar-upload" className="block cursor-pointer" title="Upload avatar photo">
            {user.avatar ? (
              <img
                src={user.avatar}
                alt={user.name}
                className="w-20 h-20 rounded-2xl object-cover border-2 border-amber-500 shadow-lg"
              />
            ) : (
              <div className="w-20 h-20 rounded-2xl bg-slate-800 border-2 border-dashed border-amber-500/50 flex flex-col items-center justify-center text-amber-500 shadow-lg select-none">
                <User className="w-8 h-8 opacity-70" />
                <span className="text-[9px] font-bold mt-1 text-slate-400">Add Photo</span>
              </div>
            )}
            </label>
            <label
              htmlFor="avatar-upload"
              className="absolute -bottom-1 -right-1 bg-amber-500 hover:bg-amber-400 text-slate-950 p-1.5 rounded-lg cursor-pointer shadow-md transition"
              title="Upload Avatar (Auto-compressed)"
            >
              <Camera className="w-3.5 h-3.5" />
            </label>
            <input type="file" id="avatar-camera" accept="image/*" capture="environment"
              onChange={handleAvatarChange} className="sr-only absolute w-px h-px opacity-0" />
            <label htmlFor="avatar-camera" className="text-[11px] font-bold text-amber-500 cursor-pointer block mt-1"><Camera className="w-3.5 h-3.5 inline -mt-0.5 mr-1"/>Take photo</label>
            <input
              type="file"
              id="avatar-upload"
              accept="image/*"
              onChange={handleAvatarChange}
              className="sr-only absolute w-px h-px opacity-0"
            />
          </div>

          <div className="flex-1">
            <div className="flex items-center space-x-2 flex-wrap">
              <h2 className={`text-lg font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{user.name}</h2>
              <span className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{user.handle}</span>
              {user.premiumTier !== 'none' && (
                <span className="bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full flex items-center space-x-1 shadow-sm">
                  <Crown className="w-3 h-3 fill-slate-950" />
                  <span>
                    {(offerings.get(user.premiumTier)?.name || (user.premiumTier === 'master_contractor' ? 'Master Contractor' : 'Supporter')).toUpperCase()}
                  </span>
                </span>
              )}
            </div>

            <div className={`flex items-center space-x-2 text-xs mt-1 flex-wrap gap-y-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              <span className="text-amber-500 font-bold">{user.trade}</span>
              <span>•</span>
              <span className="flex items-center space-x-1">
                <MapPin className="w-3 h-3 text-slate-400" />
                <span>{formatLocation(pack, user.location)}</span>
              </span>
              <span>•</span>
              <span>{user.yearsExperience} yrs on site</span>
              <span>•</span>
              <span className="text-amber-500 font-semibold">{user.followingUserIds.length} Following</span>
            </div>

            {/* Badges bar */}
            <div className="flex items-center space-x-2 mt-2 flex-wrap gap-y-1.5">
              <span className="inline-flex items-center space-x-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-[10px] font-bold px-2 py-0.5 rounded-lg">
                {tradeStatusLabel(pack, tradeStatus)}
              </span>
              {user.hasSafePass && (
                <span className="inline-flex items-center space-x-1 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold px-2 py-0.5 rounded-lg">
                  <ShieldCheck className="w-3 h-3" />
                  <span>{(credentialById(pack, 'site_safety')?.shortLabel ?? '')} Valid (Expires: {user.safePassExpiry})</span>
                </span>
              )}

              {user.solasId && isApprentice && (
                <span className="inline-flex items-center space-x-1 bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30 text-[10px] font-bold px-2 py-0.5 rounded-lg font-mono">
                  <span>{user.solasId}</span>
                </span>
              )}

              {user.hasCifBadge && (
                <span className="inline-flex items-center space-x-1 bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30 text-[10px] font-bold px-2 py-0.5 rounded-lg">
                  <Award className="w-3 h-3" />
                  <span>{(credentialById(pack, 'industry_body')?.description ?? '')}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Bio */}
        <p
          className={`text-xs leading-relaxed p-3 rounded-xl border ${
            isDark ? 'text-slate-300 bg-slate-800/40 border-slate-800' : 'text-slate-700 bg-slate-50 border-slate-200'
          }`}
        >
          {user.bio}
        </p>

        {/* Peer-Endorsed Skills & Competencies */}
        {user.skills && user.skills.length > 0 && (
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center space-x-1.5 text-xs font-bold text-amber-500">
              <ThumbsUp className="w-3.5 h-3.5" />
              <span>Peer-Endorsed Trade Skills</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {user.skills.map((item) => (
                <div
                  key={item.skill}
                  className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl border text-xs shadow-xs ${
                    isDark
                      ? 'bg-slate-800/90 border-slate-700 text-slate-200'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}
                >
                  <ThumbsUp className="w-3 h-3 text-amber-500" />
                  <span className="font-semibold">{item.skill}</span>
                  <span className="bg-amber-500/20 text-amber-500 font-bold px-1.5 py-0.2 rounded-full text-[10px] font-mono">
                    {item.endorserUserIds.length}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Contact Strip: 3-column layout resolving circled empty right space */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div
            className={`flex items-center space-x-2 p-2.5 rounded-xl border ${
              isDark ? 'bg-slate-800/60 border-slate-700/50 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <Phone className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="font-mono truncate">{user.phone}</span>
          </div>

          <div
            className={`flex items-center space-x-2 p-2.5 rounded-xl border truncate ${
              isDark ? 'bg-slate-800/60 border-slate-700/50 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <Mail className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="truncate">{user.email}</span>
          </div>

          <div
            className={`flex items-center space-x-2 p-2.5 rounded-xl border truncate ${
              isDark ? 'bg-slate-800/60 border-slate-700/50 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">{formatLocation(pack, user.location)}</span>
          </div>
        </div>
      </div>


      {/* Current plan summary — full plan list lives on its own page */}
      <div className={`rounded-2xl p-4 sm:p-5 border shadow-sm ${isDark ? 'bg-slate-900 border-amber-500/40' : 'bg-white border-amber-300'}`}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="text-xs font-bold text-amber-500 flex items-center gap-1.5"><Crown className="w-4 h-4" /> Your current plan</div>
            <div className={`text-lg font-black mt-1 break-words ${isDark ? 'text-white' : 'text-slate-900'}`}>{currentPlanSummary}</div>
            {currentPlanIds.map((id) => offerings.get(id)?.tagline ? (
              <p key={id} className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{offerings.get(id)!.tagline}</p>
            ) : null)}
            {hasActiveProviderPlan(user) && (
              <p className="text-xs font-bold text-amber-500 mt-1">
                {user.providerStatus === 'pending_verification' ? 'Verification pending' : user.providerStatus === 'verified' ? 'Verified provider' : ''}
                {user.providerExpiresAt ? ` · renews/expires ${new Date(user.providerExpiresAt).toLocaleDateString()}` : ''}
              </p>
            )}
            {profileViews && <p className={`text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Profile views: {profileViews.total} total · {profileViews.last30d} in last 30 days</p>}
          </div>
          <div className="flex flex-col gap-2 shrink-0">
            <button type="button" onClick={() => openPage('subscriptions')} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer shadow-sm">View plans</button>
            <button type="button" onClick={() => openPage('billing')} className={`font-bold px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer border ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`}>Billing &amp; invoices</button>
          </div>
        </div>
      </div>

      {/* Profile menu — each area is its own page */}
      <nav aria-label="Profile sections" className={menuCard}>
        {([
          { id: 'cv', icon: <FileText className="w-5 h-5 text-amber-500" />, title: 'CV', sub: 'Experience, qualifications and references' },
          { id: 'portfolio', icon: <FolderKanban className="w-5 h-5 text-amber-500" />, title: 'Portfolio', sub: `${user.portfolio.length} project${user.portfolio.length === 1 ? '' : 's'} shown on your profile` },
          { id: 'status', icon: <ShieldCheck className="w-5 h-5 text-amber-500" />, title: 'Status & tickets', sub: tradeStatusLabel(pack, tradeStatus) },
          { id: 'reputation', icon: <Star className="w-5 h-5 text-amber-500" />, title: 'Reputation', sub: 'Reviews, references and testimonials' },
          { id: 'groups', icon: <Users className="w-5 h-5 text-amber-500" />, title: 'Site groups', sub: `${customGroups.length} group${customGroups.length === 1 ? '' : 's'} · ${followedUsers.length} following` },
          { id: 'tools', icon: <Wrench className="w-5 h-5 text-amber-500" />, title: 'Business Tools', sub: 'Quotes, invoices, POs, receipts and job tracker' },
          { id: 'subscriptions', icon: <Crown className="w-5 h-5 text-amber-500" />, title: 'Subscriptions', sub: currentPlanSummary },
          { id: 'billing', icon: <Receipt className="w-5 h-5 text-amber-500" />, title: 'Billing & invoices', sub: 'Payment method, invoices and receipts' },
          { id: 'supplier', icon: <Factory className="w-5 h-5 text-amber-500" />, title: 'Supplier profile', sub: user.supplierType ? `${user.companyName || user.name} · ${user.supplierStatus === 'verified' ? 'verified' : 'verification pending'}` : 'Suppliers, manufacturers & wholesalers' },
          { id: 'privacy', icon: <Lock className="w-5 h-5 text-amber-500" />, title: 'Privacy & your data', sub: 'Contact visibility, privacy policy, delete account' },
          { id: 'account', icon: <User className="w-5 h-5 text-amber-500" />, title: 'Account & settings', sub: 'Account type, theme, location, sign out' },
        ] as { id: ProfilePage; icon: React.ReactNode; title: string; sub: string }[]).map((item, i, arr) => (
          <button key={item.id} type="button" onClick={() => openPage(item.id)}
            className={`${menuRow} ${i < arr.length - 1 ? (isDark ? 'border-b border-slate-800' : 'border-b border-slate-100') : ''}`}>
            <span className="shrink-0">{item.icon}</span>
            <span className="flex-1 min-w-0">
              <span className={`block text-sm font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{item.title}</span>
              <span className={`block text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{item.sub}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        ))}
      </nav>
      </>)}

      {page !== 'home' && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => openPage('home')} aria-label="Back to profile"
            className={`inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-xl text-xs font-black border cursor-pointer ${isDark ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-800 shadow-sm'}`}>
            <ChevronLeft className="w-4 h-4" /> Profile
          </button>
          <h2 className={`text-base font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{PAGE_TITLES[page]}</h2>
        </div>
      )}

      {/* SUBTAB 2: CV & PORTFOLIO */}
      {page === 'cv' && (
        <CvPortfolioSection
          profile={user}
          isOwner
          onEditCv={() => setShowEditCvModal(true)}
          onAddProject={() => { setPage('portfolio'); setShowAddProjectModal(true); }}
        />
      )}

      {/* PAGE: WORK PORTFOLIO */}
      {page === 'portfolio' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              Completed Site Projects Gallery
            </h3>
            <button
              onClick={() => setShowAddProjectModal(true)}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 py-1.5 rounded-xl text-xs transition cursor-pointer flex items-center space-x-1 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Project</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {user.portfolio.map((proj) => (
              <div
                key={proj.id}
                className={`rounded-2xl overflow-hidden border shadow-sm transition ${
                  isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className="relative h-44 bg-slate-800 overflow-hidden">
                  <img
                    src={proj.images[0]}
                    alt={proj.title}
                    className="w-full h-full object-cover hover:scale-105 transition duration-300"
                  />
                  <span className="absolute top-2.5 left-2.5 bg-slate-950/80 backdrop-blur-md text-amber-400 text-[10px] font-bold px-2 py-0.5 rounded-md border border-amber-500/30">
                    {proj.trade}
                  </span>
                </div>
                <div className="p-4 space-y-2">
                  <h4 className={`text-sm font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{proj.title}</h4>
                  <div className={`flex items-center space-x-2 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    <MapPin className="w-3 h-3 text-amber-500 shrink-0" />
                    <span className="truncate">{proj.location}</span>
                    <span>•</span>
                    <span>{proj.completionDate}</span>
                  </div>
                  <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>{proj.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 3: CERTIFICATIONS */}
      {page === 'status' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              Trade Status, Cards & Site Safety Tickets
            </h3>
            <button
              onClick={() => setShowManageCertsModal(true)}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 py-1.5 rounded-xl text-xs transition cursor-pointer shadow-sm"
            >
              Manage Status & Tickets
            </button>
          </div>

          {/* Safe Pass Explicit Toggle Card */}
          <div className={`p-4 rounded-2xl border flex items-center justify-between flex-wrap gap-3 ${
            user.hasSafePass
              ? isDark ? 'bg-slate-900 border-emerald-500/50' : 'bg-emerald-50 border-emerald-300 shadow-sm'
              : isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}>
            <div className="flex items-center space-x-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                user.hasSafePass ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'
              }`}>
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className={`font-bold text-xs ${isDark ? 'text-white' : 'text-slate-900'}`}>{(credentialById(pack, 'site_safety')?.label ?? '')} Card (Site Safety)</h4>
                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                    user.hasSafePass
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}>
                    {user.hasSafePass ? 'Listed' : 'Not listed (optional)'}
                  </span>
                </div>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  {user.hasSafePass ? `Self-declared ${(credentialById(pack, 'site_safety')?.shortLabel ?? '')} (expires: ${user.safePassExpiry || 'date not set'})` : `Optional — add ${(credentialById(pack, 'site_safety')?.shortLabel ?? '')} if you hold it and want it on your profile.`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const nextHasSafePass = !user.hasSafePass;
                const records = (user.credentialRecords ?? []).filter((r) => r.credentialId !== 'site_safety');
                const updated: UserProfile = {
                  ...user,
                  hasSafePass: nextHasSafePass,
                  safePassExpiry: nextHasSafePass ? (user.safePassExpiry || '2028-09-15') : '',
                  credentialRecords: nextHasSafePass
                    ? [...records, { credentialId: 'site_safety', expiryDate: user.safePassExpiry || '2028-09-15' }]
                    : records,
                };
                setUser(updated);
                storageService.updateCurrentUser(updated);
                supabaseService.upsertProfile(updated);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center space-x-1.5 ${
                user.hasSafePass
                  ? 'bg-emerald-500 text-slate-950 shadow-md hover:bg-emerald-400'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{user.hasSafePass ? `${(credentialById(pack, 'site_safety')?.shortLabel ?? '')} Listed ✓` : `Add ${(credentialById(pack, 'site_safety')?.shortLabel ?? '')}`}</span>
            </button>
          </div>

          {/* Inclusive trade status card */}
          <div className={`p-4 rounded-2xl border flex items-center justify-between flex-wrap gap-3 ${isDark ? 'bg-slate-900 border-amber-500/30' : 'bg-amber-50 border-amber-200 shadow-sm'}`}>
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className={`font-bold text-xs ${isDark ? 'text-white' : 'text-slate-900'}`}>{tradeStatusLabel(pack, tradeStatus)}</h4>
                  <span className="bg-amber-500/20 text-amber-500 text-[10px] font-bold px-1.5 py-0.2 rounded border border-amber-500/30">Self-declared</span>
                  {isApprentice && <span className="bg-sky-500/20 text-sky-500 text-[10px] font-bold px-1.5 py-0.2 rounded border border-sky-500/30">Phase {user.apprenticePhase || 1} · {user.trade}</span>}
                </div>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  {user.trade}{user.yearsExperience ? ` • ${user.yearsExperience} years experience` : ''}{user.trainedVia ? ` • Trained via ${user.trainedVia}` : ''}. Experience, skills, photos and references sit alongside any tickets on your CV.
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setPage('cv')} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3.5 py-1.5 rounded-xl text-xs transition cursor-pointer shadow-sm">
              Open CV & Portfolio
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {user.hasSafePass && (
              <div
                className={`p-4 rounded-2xl border flex items-start space-x-3.5 ${
                  isDark ? 'bg-slate-900 border-emerald-500/40' : 'bg-white border-emerald-500/40 shadow-sm'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <h4 className={`font-bold text-xs ${isDark ? 'text-white' : 'text-slate-900'}`}>{(credentialById(pack, 'site_safety')?.label ?? '')} Card</h4>
                    <span className="bg-emerald-500/20 text-emerald-500 text-[10px] font-bold px-1.5 py-0.2 rounded">
                      VALID
                    </span>
                  </div>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Site safety awareness card, listed by you. Expires: <strong>{user.safePassExpiry || '2028-09-15'}</strong>
                  </p>
                </div>
              </div>
            )}

            {user.solasId && isApprentice && (
              <div
                className={`p-4 rounded-2xl border flex items-start space-x-3.5 ${
                  isDark ? 'bg-slate-900 border-sky-500/40' : 'bg-white border-sky-500/40 shadow-sm'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-500 flex items-center justify-center shrink-0">
                  <Briefcase className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <h4 className={`font-bold text-xs ${isDark ? 'text-white' : 'text-slate-900'}`}>Registered Apprentice</h4>
                    <span className="bg-sky-500/20 text-sky-500 text-[10px] font-bold px-1.5 py-0.2 rounded">
                      Phase {user.apprenticePhase || 1}
                    </span>
                  </div>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Apprentice registration ID (private): <strong>{user.solasId}</strong>
                  </p>
                </div>
              </div>
            )}
          </div>

          {user.certifications && user.certifications.length > 0 && (
            <div className="pt-2">
              <h4 className={`text-xs font-bold uppercase tracking-wider mb-2.5 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                Additional Site Tickets & Qualifications ({user.certifications.length})
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {user.certifications.map((cert) => (
                  <div
                    key={cert}
                    className={`p-3 rounded-xl border flex items-center space-x-2.5 ${
                      isDark ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <Award className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="text-xs font-bold truncate">{cert}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: SITE GROUPS & NETWORK */}
      {page === 'groups' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                My Custom Site Crew Groups
              </h3>
              <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Private buckets of tradespeople you worked with on site. Network as a group or message together.
              </p>
            </div>
            <button
              onClick={() => setShowNewGroupModal(true)}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 py-1.5 rounded-xl text-xs transition cursor-pointer flex items-center space-x-1 shrink-0 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Group</span>
            </button>
          </div>

          {/* List of Custom Groups */}
          <div className="space-y-3">
            {customGroups.map((group) => {
              const members = storageService.getUsers().filter((u) => group.memberUserIds.includes(u.id));

              return (
                <div
                  key={group.id}
                  className={`rounded-2xl p-4 border shadow-sm space-y-3 ${
                    isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between flex-wrap gap-2">
                    <div>
                      <h4 className={`text-sm font-black flex items-center space-x-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                        <span>{group.name}</span>
                      </h4>
                      {group.description && (
                        <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>{group.description}</p>
                      )}
                      <div className={`text-[11px] mt-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                        Created {group.createdAt} • {group.memberUserIds.length} crew members
                      </div>
                    </div>

                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => handleStartGroupChat(group)}
                        className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 py-1.5 rounded-xl text-xs transition cursor-pointer flex items-center space-x-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Network / Group Chat</span>
                      </button>
                      <button
                        onClick={() => {
                          if (confirmDeleteGroupId !== group.id) { setConfirmDeleteGroupId(group.id); return; }
                          setConfirmDeleteGroupId(null);
                          storageService.deleteCustomGroup(group.id);
                          refreshGroups();
                        }}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          isDark ? 'text-slate-500 hover:text-red-400 hover:bg-slate-800' : 'text-slate-400 hover:text-red-500 hover:bg-slate-100'
                        }`}
                        title="Delete Group"
                      >
                        {confirmDeleteGroupId === group.id ? <span className="text-[11px] font-bold text-red-500 px-1">Tap again to delete</span> : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Members in bucket */}
                  <div className="space-y-1.5 pt-2 border-t border-slate-700/40">
                    <div className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Group Members:
                    </div>
                    {members.length === 0 ? (
                      <p className={`text-xs italic ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                        No tradespeople added yet. Click any user on the feed to bucket them into this group.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {members.map((member) => (
                          <div
                            key={member.id}
                            className={`flex items-center justify-between p-2 rounded-xl border ${
                              isDark ? 'bg-slate-800/60 border-slate-700/60' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <button
                              onClick={() => onOpenUserProfile && onOpenUserProfile(member)}
                              className="flex items-center space-x-2 text-left cursor-pointer group"
                            >
                              <img
                                src={member.avatar}
                                alt={member.name}
                                className="w-7 h-7 rounded-lg object-cover"
                              />
                              <div>
                                <div className={`text-xs font-bold group-hover:text-amber-500 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                                  {member.name}
                                </div>
                                <div className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{member.trade}</div>
                              </div>
                            </button>

                            <button
                              onClick={() => {
                                storageService.removeUserFromCustomGroup(group.id, member.id);
                                refreshGroups();
                              }}
                              className="text-[10px] text-red-400 hover:text-red-300 p-1"
                              title="Remove from group"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Followed Tradespeople Section */}
          <div className="pt-2">
            <h3 className={`text-xs font-bold uppercase tracking-wider mb-2.5 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              Tradespeople You Follow ({followedUsers.length})
            </h3>
            {followedUsers.length === 0 ? (
              <p className={`text-xs italic ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                You are not following anyone yet. Tap any user in the feed to follow them.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {followedUsers.map((fu) => (
                  <div
                    key={fu.id}
                    className={`flex items-center justify-between p-2.5 rounded-xl border ${
                      isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'
                    }`}
                  >
                    <button
                      onClick={() => onOpenUserProfile && onOpenUserProfile(fu)}
                      className="flex items-center space-x-2.5 text-left cursor-pointer group"
                    >
                      {fu.avatar ? (
                        <img
                          src={fu.avatar}
                          alt={fu.name}
                          className="w-8 h-8 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-amber-700 text-slate-950 font-bold text-xs flex items-center justify-center shrink-0">
                          {initialsFor(fu.name)}
                        </div>
                      )}
                      <div>
                        <div className={`text-xs font-bold group-hover:text-amber-500 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                          {fu.name}
                        </div>
                        <div className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {fu.trade} • {fu.location.town}
                        </div>
                      </div>
                    </button>

                    <button
                      onClick={() => {
                        storageService.unfollowUser(fu.id);
                        setUser(storageService.getCurrentUser());
                      }}
                      className="text-[11px] font-bold text-slate-400 hover:text-red-400 px-2 py-1 rounded-lg border border-slate-700"
                    >
                      Unfollow
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {page === 'tools' && (
        <ToolsTab currentUser={user} currentLocation={currentLocation} />
      )}


      {page === 'subscriptions' && subscriptionsPage}

      {page === 'billing' && billingPage}

      {/* PAGE: REPUTATION */}
      {page === 'reputation' && (
        <ProfileReviews userId={user.id} isOwner testimonials={(user as any).testimonials ?? []} />
      )}

      {/* PAGE: SUPPLIER */}
      {page === 'supplier' && (
        <div className="space-y-4">
          <div className={`rounded-2xl p-4 sm:p-5 border ${isDark ? 'bg-amber-500/10 border-amber-500/40' : 'bg-amber-50 border-amber-300'}`}>
            <div className={`text-sm font-black flex items-center gap-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}><Factory className="w-4 h-4 text-amber-500" /> Suppliers, manufacturers &amp; wholesalers</div>
            <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>Free supplier profile to start, with <strong>1 free Standard feed ad credit</strong> on signup. List classifieds, run feed ads, appear in the Suppliers directory, and get a verified badge after admin approval. Upgrade to <strong>{planName('bus_tier_3')} {formatMoney(pack, planMonthly('bus_tier_3'))}/mo</strong> for monthly ad credits and search priority — founding discount applies automatically at checkout while places last.</p>
            {user.supplierType ? <p className="text-xs font-bold mt-2">Your account: {user.companyName || user.name} · {user.supplierType} · {user.supplierStatus === 'verified' ? '✓ verified supplier' : 'verification pending'}</p>
            : <p className="text-xs mt-2">Not a supplier yet? Set your account type to Supplier / Wholesaler in Account &amp; settings, or ask admin to convert this account (Admin → Users → Supplier type).</p>}
            <div className="flex gap-2 flex-wrap mt-3">
              <button type="button" onClick={() => openPage('subscriptions')} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer shadow-sm">View {planName('bus_tier_3')}</button>
              <button type="button" onClick={() => openPage('account')} className={`font-bold px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer border ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`}>Account type</button>
            </div>
          </div>
        </div>
      )}

      {/* PAGE: PRIVACY */}
      {page === 'privacy' && (
        <div className="space-y-4">
          <div className={`rounded-2xl p-4 sm:p-5 border shadow-sm ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            <h3 className={`text-sm font-bold flex items-center gap-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}><Lock className="w-4 h-4 text-amber-500" /> What other people can see</h3>
            <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Your phone and email are <strong>private by default</strong> — they only appear on your public profile if you switch them on. Messages, documents and billing records are private to you.</p>
            <button type="button" onClick={() => setShowEditGeneralModal(true)} className="mt-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs min-h-[44px] cursor-pointer shadow-sm">Contact visibility settings</button>
          </div>
        {/* PRIVACY / TERMS / ACCOUNT DELETION (store requirement) */}
        <AccountDeletionCard isDark={isDark} onDeleted={() => onLogout?.()} />


      </div>
      )}

      {/* PAGE: ACCOUNT & SETTINGS */}
      {page === 'account' && (
        <div className="space-y-4">
        {/* ADMIN DASHBOARD (admins only; server also enforces 403) */}
        {user.is_admin && (
          <div
            className={`rounded-2xl p-5 border shadow-sm flex items-center justify-between flex-wrap gap-3 ${
              isDark ? 'bg-slate-900 border-amber-500/50' : 'bg-amber-50 border-amber-300'
            }`}
          >
            <div>
              <h3 className={`text-sm font-bold flex items-center space-x-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                <ShieldCheck className="w-4 h-4 text-amber-500" />
                <span>Admin Dashboard</span>
              </h3>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Overview, prices, users, content moderation and system controls.
              </p>
            </div>
            <a
              href="/admin"
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2 rounded-xl text-xs transition cursor-pointer shadow-sm shrink-0 min-h-[44px] inline-flex items-center"
            >
              Open admin
            </a>
          </div>
        )}

        {/* ACCOUNT SECURITY & SIGN OUT */}
        {onLogout && (
          <div
            className={`rounded-2xl p-5 border shadow-sm flex items-center justify-between flex-wrap gap-3 ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div>
              <h3 className={`text-sm font-bold flex items-center space-x-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                <ShieldCheck className="w-4 h-4 text-amber-500" />
                <span>Account Session & Security</span>
              </h3>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Currently signed in as <strong>{user.email}</strong>. Sign out to switch trade personas.
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="bg-red-600 hover:bg-red-500 text-white font-bold px-4 py-2 rounded-xl text-xs transition cursor-pointer shadow-sm shrink-0 min-h-[44px]"
            >
              Sign Out / Switch Account
            </button>
          </div>
        )}

        {/* THEME & APPEARANCE SELECTOR: Fulfilling user request for Light Theme */}
        <div
          className={`rounded-2xl p-5 border shadow-sm space-y-3 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className={`text-sm font-bold flex items-center space-x-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                <Sun className="w-4 h-4 text-amber-500" />
                <span>Color Theme & Jobsite Sunlight Mode</span>
              </h3>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Switch between Light Theme for bright on-site outdoor glare and Dark Theme for evening reading.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              onClick={() => setTheme('light')}
              className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-center space-x-3 ${
                theme === 'light'
                  ? 'bg-amber-500/15 border-amber-500 ring-2 ring-amber-500/40 text-slate-900'
                  : isDark
                  ? 'bg-slate-800/60 border-slate-700 text-slate-300 hover:border-slate-600'
                  : 'bg-slate-100 border-slate-300 text-slate-700 hover:border-slate-400'
              }`}
            >
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-600 flex items-center justify-center shrink-0">
                <Sun className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-black">Light Theme</div>
                <div className="text-[10px] text-slate-500">High-contrast daytime view</div>
              </div>
            </button>

            <button
              onClick={() => setTheme('dark')}
              className={`p-3.5 rounded-xl border text-left transition cursor-pointer flex items-center space-x-3 ${
                theme === 'dark'
                  ? 'bg-amber-500/15 border-amber-500 ring-2 ring-amber-500/40 text-white'
                  : isDark
                  ? 'bg-slate-800/60 border-slate-700 text-slate-300 hover:border-slate-600'
                  : 'bg-slate-100 border-slate-300 text-slate-700 hover:border-slate-400'
              }`}
            >
              <div className="w-9 h-9 rounded-xl bg-slate-800 text-amber-400 flex items-center justify-center shrink-0 border border-slate-700">
                <Moon className="w-5 h-5" />
              </div>
              <div>
                <div className={`text-xs font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>Dark Theme</div>
                <div className="text-[10px] text-slate-500">Low-glare night workshop view</div>
              </div>
            </button>
          </div>
        </div>

        {/* LOCATION DETECTION & GPS SETTINGS */}
        <div
          className={`rounded-2xl p-5 border shadow-sm space-y-3 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className={`text-sm font-bold flex items-center space-x-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                <Navigation className="w-4 h-4 text-emerald-500" />
                <span>Automatic GPS Geolocation & Radius</span>
              </h3>
              <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Current town: <strong>{formatLocation(pack, currentLocation)}</strong> •{' '}
                <span className={`font-semibold ${isGpsAuto ? 'text-emerald-400' : 'text-amber-500'}`}>
                  {isGpsAuto ? 'Auto-Detected (Active)' : 'Manually Set'}
                </span>
              </p>
              {locationMethodDesc && (
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Source: {locationMethodDesc} • {currentLocation.latitude.toFixed(3)}°N, {currentLocation.longitude.toFixed(3)}°W
                </p>
              )}
            </div>

            {onDetectGpsLocation && (
              <button
                onClick={onDetectGpsLocation}
                disabled={gpsLoading}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-2 rounded-xl text-xs transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-sm disabled:opacity-50 shrink-0"
              >
                {gpsLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Detecting Coordinates...</span>
                  </>
                ) : (
                  <>
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Auto-Detect Location (GPS & IP)</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* ACCOUNT TYPE & BUSINESS PROFILE CONFIGURATION */}
        <div
          className={`rounded-2xl p-5 border shadow-sm space-y-4 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div>
            <h3 className={`text-sm font-bold flex items-center space-x-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              <Briefcase className="w-4 h-4 text-amber-500" />
              <span>Account Persona & Business Profile Type</span>
            </h3>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Choose a personal trade profile — apprentice, qualified, experienced, self-taught, labourer, retired — or a business profile.
            </p>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setAccountType('personal')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col space-y-1 ${
                  accountType === 'personal'
                    ? 'border-amber-500 bg-amber-500/10 text-amber-500 ring-1 ring-amber-500/40'
                    : isDark
                    ? 'border-slate-700 bg-slate-800/60 text-slate-300'
                    : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                <span className="font-bold text-xs">Personal Profile</span>
                <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Apprentice, qualified, experienced, self-taught, labourer or retired
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAccountType('business')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col space-y-1 ${
                  accountType === 'business'
                    ? 'border-amber-500 bg-amber-500/10 text-amber-500 ring-1 ring-amber-500/40'
                    : isDark
                    ? 'border-slate-700 bg-slate-800/60 text-slate-300'
                    : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                <span className="font-bold text-xs">Business Profile</span>
                <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Employer, Contractor or Manufacturer/Supplier
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAccountType('supplier')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col space-y-1 ${
                  accountType === 'supplier'
                    ? 'border-amber-500 bg-amber-500/10 text-amber-500 ring-1 ring-amber-500/40'
                    : isDark
                    ? 'border-slate-700 bg-slate-800/60 text-slate-300'
                    : 'border-slate-300 bg-slate-50 text-slate-700'
                }`}
              >
                <span className="font-bold text-xs">Supplier / Wholesaler</span><span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Free profile + 1 free ad credit</span></button><button type="button" onClick={() => setAccountType('training_provider')} className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col space-y-1 ${accountType === 'training_provider' ? 'border-amber-500 bg-amber-500/10 text-amber-500 ring-1 ring-amber-500/40' : isDark ? 'border-slate-700 bg-slate-800/60 text-slate-300' : 'border-slate-300 bg-slate-50 text-slate-700'}`}><span className="font-bold text-xs">Training Provider</span>
                <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {(credentialById(pack, 'apprenticeship_authority')?.shortLabel ?? '')}, college, university, or private provider
                </span>
              </button>
            </div>

            {(accountType === 'business' || accountType === 'supplier') && (
              <div className="space-y-3 pt-2 border-t border-slate-700/40 animate-fadeIn">
                <div>
                  <label className="block text-xs font-semibold mb-1">Business Category</label>
                  <select
                    value={businessCategory}
                    onChange={(e) => setBusinessCategory(e.target.value as any)}
                    className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="contractor_employer">Contractor & Employer (Hiring site crews)</option>
                    <option value="tool_manufacturer">Tool Manufacturer (Power tools, hand tools & gear)</option>
                    <option value="material_supplier">Material Supplier (Building supplies, cables & fittings)</option><option value="wholesaler">Wholesaler (e.g. electrical wholesaler)</option><option value="supplier">Supplier / merchant</option><option value="manufacturer">Manufacturer / brand</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Business Profile Tier</label>
                  <select
                    value={businessTier}
                    onChange={(e) => setBusinessTier(e.target.value as any)}
                    className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="standard">Standard Business Profile (Free)</option>
                    <option value="employer_pro">Employer Pro Subscription ({formatMoney(pack, 19.99)}/mo)</option>
                    <option value="manufacturer_showcase">Tool & Material Manufacturer Showcase ({formatMoney(pack, 49.99)}/mo)</option>
                  </select>
                </div>
              </div>
            )}

            {accountType === 'training_provider' && (
              <div className="space-y-3 pt-2 border-t border-slate-700/40 animate-fadeIn">
                <div>
                  <label className="block text-xs font-semibold mb-1">Training Provider Category</label>
                  <select
                    value={trainingProviderCategory}
                    onChange={(e) => setTrainingProviderCategory(e.target.value as any)}
                    className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="government_nonprofit">Government Non-Profit Agency ({(credentialById(pack, 'apprenticeship_authority')?.shortLabel ?? '')} — {formatMoney(pack, PROVIDER_PLANS.provider_public.priceEuros)}/mo reduced rate)</option>
                    <option value="etb">ETB / Education and Training Board ({formatMoney(pack, PROVIDER_PLANS.provider_public.priceEuros)}/mo reduced rate)</option>
                    <option value="technological_university">Technological University / College ({formatMoney(pack, PROVIDER_PLANS.provider_public.priceEuros)}/mo reduced rate)</option>
                    <option value="private_provider">Private Training Provider ({formatMoney(pack, PROVIDER_PLANS.provider_private.priceEuros)}/mo)</option>
                  </select>
                </div>
                <div className="text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl space-y-1">
                  <p>Training providers need an active provider subscription to list courses: {formatMoney(pack, PROVIDER_PLANS.provider_public.priceEuros)}/mo reduced rate for state agencies, ETBs and technological universities/colleges; {formatMoney(pack, PROVIDER_PLANS.provider_private.priceEuros)}/mo for private providers. Prices include VAT where applicable.</p>
                  {isPublicProviderCategory(trainingProviderCategory) && user.providerStatus !== 'verified' && (
                    <p><strong>Verification pending:</strong> state/ETB/TU identity is verified manually before any verified badge is shown. Your provider name is self-declared until then.</p>
                  )}
                  {user.providerStatus === 'verified' && <p><strong>Verified provider.</strong></p>}
                  {hasActiveProviderPlan(user) && (
                    <p>Current provider plan: <strong>{PROVIDER_PLANS[user.providerPlan as keyof typeof PROVIDER_PLANS]?.name}</strong>{user.providerExpiresAt ? ` (renews/expires ${new Date(user.providerExpiresAt).toLocaleDateString()})` : ''}.</p>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleSaveAccountType}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2 rounded-xl text-xs transition cursor-pointer shadow-sm"
            >
              Save Account Type & Persona
            </button>
          </div>
        </div>

        {/* BUSINESS ADVERTISEMENT MANAGER */}
        {(
          <div
            className={`rounded-2xl p-5 border shadow-sm space-y-4 ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div>
              <h3 className={`text-sm font-bold flex items-center space-x-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>Business Feed Advertisements Manager</span>
              </h3>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                As a registered business profile, you can purchase and instantly broadcast sponsored advertisements, special tool offers, or recruitment drives directly to the {pack.copy.allCountry} Trade Feed.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowAdModal(true)}
              className="bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs transition cursor-pointer shadow-md flex items-center space-x-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>Advertise — Create Sponsored Feed Ad</span>
            </button>
          </div>
        )}

        {/* Dev audit tooling: demo edition only, never for ordinary live users */}
        {APP_CONFIG.IS_DEMO && (
        <div
          className={`rounded-2xl p-5 border shadow-sm space-y-3 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className={`text-sm font-bold flex items-center space-x-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
                <Database className="w-4 h-4 text-emerald-500" />
                <span>Phase 1: Relational Integrity & Cascade Audit</span>
              </h3>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Verify that foreign keys cascade cleanly without constraint violations or orphaned records.
              </p>
            </div>
            <button
              onClick={runDatabaseAudit}
              className={`border text-xs font-semibold px-3 py-1.5 rounded-xl transition cursor-pointer flex items-center space-x-1 ${
                isDark
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Run Audit</span>
            </button>
          </div>

          {auditResult && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                auditResult.isValid
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                  : 'bg-red-500/15 border-red-500/40 text-red-600 dark:text-red-400'
              }`}
            >
              <div className="font-bold flex items-center space-x-1">
                <CheckCircle className="w-4 h-4" />
                <span>Integrity Audit Passed: Zero Orphaned Records</span>
              </div>
              <p className="text-[11px] opacity-90">
                Orphaned Comments: {auditResult.orphanedComments} • Orphaned Posts: {auditResult.orphanedPosts} • Orphaned Marketplace Items: {auditResult.orphanedItems}
              </p>
            </div>
          )}

          {APP_CONFIG.IS_DEMO && (
            <button
              onClick={() => {
                storageService.resetToDefaultSeed();
                window.location.reload();
              }}
              className="text-xs text-slate-500 hover:text-slate-400 underline cursor-pointer"
            >
              Reset Database to Initial Seed
            </button>
          )}
        </div>
        )}

        </div>
      )}

      {/* Modal: Create Custom Site Crew Group */}
      {showNewGroupModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`border rounded-3xl max-w-md w-full p-5 shadow-2xl relative ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/40 mb-3">
              <h3 className="text-base font-bold flex items-center space-x-2">
                <Users className="w-4 h-4 text-amber-500" />
                <span>Create Custom Site Crew Group</span>
              </h3>
              <button
                onClick={() => setShowNewGroupModal(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomGroup} className="space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Group Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Intel Leixlip Fab 34 Crew, Malahide Rewire Team"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Description / Site Focus (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Cleanroom containment, shift notes, tool sharing"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-700/40">
                <button
                  type="button"
                  onClick={() => setShowNewGroupModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newGroupName.trim()}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2 rounded-xl text-xs transition cursor-pointer"
                >
                  Create Site Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Portfolio Project */}
      {showAddProjectModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`border rounded-2xl max-w-lg w-full p-5 shadow-2xl relative ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/40 mb-4">
              <h3 className="text-base font-bold">Add Project to Digital Portfolio</h3>
              <button
                onClick={() => setShowAddProjectModal(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddProject} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Project Title
                </label>
                <input
                  type="text"
                  placeholder="e.g. 3-Phase Main Switchgear Installation"
                  value={projectTitle}
                  onChange={(e) => setProjectTitle(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Location ({pack.adjective} Town / {pack.regionLabel})
                </label>
                <input
                  type="text"
                  placeholder="e.g. Grand Canal Dock, Dublin 2"
                  value={projectLocation}
                  onChange={(e) => setProjectLocation(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Scope & Technical Details
                </label>
                <textarea
                  rows={3}
                  placeholder="Describe the work, materials used, and finish..."
                  value={projectDesc}
                  onChange={(e) => setProjectDesc(e.target.value)}
                  className={`w-full border rounded-xl p-3 text-xs focus:outline-none focus:border-amber-500 leading-relaxed ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                  required
                />
              </div>

              {/* Photo upload with compression */}
              <div
                className={`border border-dashed rounded-xl p-3 text-center ${
                  isDark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-300 bg-slate-50'
                }`}
              >
                <input type="file" id="portfolio-camera" accept="image/*" capture="environment"
                  onChange={handleProjectImageUpload} className="sr-only absolute w-px h-px opacity-0" />
                <label htmlFor="portfolio-camera" className="cursor-pointer text-xs text-amber-500 font-semibold hover:underline block mb-1"><Camera className="w-3.5 h-3.5 inline -mt-0.5 mr-1"/>Take photo</label>
                <input
                  type="file"
                  id="portfolio-photo-upload"
                  accept="image/*"
                  onChange={handleProjectImageUpload}
                  className="sr-only absolute w-px h-px opacity-0"
                />
                <label
                  htmlFor="portfolio-photo-upload"
                  className="cursor-pointer text-xs text-amber-500 font-semibold hover:underline block"
                >
                  + Upload Completed Work Photo (Auto-compressed)
                </label>
                {isCompressingProjectImg && (
                  <p className="text-xs text-amber-500 mt-1">Compressing image client-side...</p>
                )}
                {projectImages.length > 0 && (
                  <img
                    src={projectImages[0]}
                    alt="Preview"
                    className="mt-2 w-24 h-24 object-cover rounded-lg border border-slate-700 mx-auto"
                  />
                )}
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-700/40">
                <button
                  type="button"
                  onClick={() => setShowAddProjectModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!projectTitle.trim() || isCompressingProjectImg}
                  className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold px-5 py-2 rounded-xl text-xs transition cursor-pointer"
                >
                  Add to Portfolio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}



      <AdCreatorModal
        isOpen={showAdModal}
        onClose={() => setShowAdModal(false)}
        currentUser={user}
        onTriggerStripeCheckout={onTriggerStripeCheckout}
      />
      <EditGeneralProfileModal
        isOpen={showEditGeneralModal}
        onClose={() => setShowEditGeneralModal(false)}
        user={user}
        onSave={(updated) => {
          setUser(updated);
          storageService.updateCurrentUser(updated);
          supabaseService.upsertProfile(updated);
        }}
      />

      <EditDigitalCvModal
        isOpen={showEditCvModal}
        onClose={() => setShowEditCvModal(false)}
        user={user}
        onSave={(updated) => {
          setUser(updated);
          storageService.updateCurrentUser(updated);
          supabaseService.upsertProfile(updated);
        }}
      />

      <ManageCertificationsModal
        isOpen={showManageCertsModal}
        onClose={() => setShowManageCertsModal(false)}
        user={user}
        onSave={(updated) => {
          setUser(updated);
          storageService.updateCurrentUser(updated);
          supabaseService.upsertProfile(updated);
        }}
      />

    </div>
  );
};
