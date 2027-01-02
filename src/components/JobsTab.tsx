import { APP_CONFIG } from '../config/appConfig';
import { initialsFor } from '../utils/initials';
import React, { useState, useEffect } from 'react';
import {
  Briefcase,
  Plus,
  MapPin,
  Clock,
  ShieldCheck,
  Award,
  Users,
  Search,
  CheckCircle,
  Filter,
  Sparkles,
  ExternalLink,
  MessageSquare,
  Euro,
  X,
  Send,
  TrendingUp,
  User,
  Pencil,
} from 'lucide-react';
import {
  JobListing,
  JobType,
  TradeType,
  UserProfile,
  GeoLocation,
  JOB_POSTING_TIERS,
  JOB_TYPES,
  GENERATION_APPRENTICESHIP_SECTORS,
} from '../types';
import { storageService } from '../services/storage';
import { appendPage, DEFAULT_PAGE_SIZE } from '../utils/pagination';
import { LoadMoreButton } from './LoadMoreButton';
import { supabaseService } from '../services/supabaseService';
import { supabase } from '../services/supabaseClient';
import { calculateHaversineDistanceKm } from '../utils/calculations';
import { SortSelect, usePersistentSort } from './SortSelect';
import { sortItems, ts } from '../utils/sorting';
import { IRISH_LOCATIONS } from '../data/locations';
import { useTheme } from '../context/ThemeContext';
import { EmptyState } from './EmptyState';
import { TradeMarketAnalyticsDashboard } from './TradeMarketAnalyticsDashboard';
import { useCountryPack } from '../context/CountryContext';
import { credentialById, credentialShortLabel, credentialsForTrades, formatMoney, formatDistance, formatLocation } from '../config/countries';
import { profileMeetsCredentials } from '../utils/cv';
import { PickerSheet, PickerField, SelectedChips, tradePickerGroups, locationPickerGroups } from './PickerSheet';
import { fetchOfferings, fetchPricingEuros, priceEuros, applyOfferings, type Offering } from '../services/pricingService';

interface JobsTabProps {
  currentUser: UserProfile;
  currentLocation: GeoLocation;
  onOpenChatWithJob: (conversationId: string) => void;
  onOpenUserProfile: (user: UserProfile) => void;
  onTriggerStripeCheckout: (item: {
    title: string;
    priceEuros: number;
    type: 'boost' | 'subscription' | 'job' | 'stolen';
    itemId?: string;
    productId?: string;
  }) => void;
}

const TRADE_LIST: TradeType[] = GENERATION_APPRENTICESHIP_SECTORS.flatMap((s) => s.trades);

export const JobsTab: React.FC<JobsTabProps> = ({
  currentUser,
  currentLocation,
  onOpenChatWithJob,
  onOpenUserProfile,
  onTriggerStripeCheckout,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const [jobs, setJobs] = useState<JobListing[]>(storageService.getJobs({ limit: DEFAULT_PAGE_SIZE, offset: 0 }));
  const [hasMoreJobs, setHasMoreJobs] = useState(false);
  const [isLoadingMoreJobs, setIsLoadingMoreJobs] = useState(false);
  const [selectedType, setSelectedType] = useState<'All' | JobType>('All');
  const [selectedTrade, setSelectedTrade] = useState<'All' | TradeType>('All');
  const [selectedRadiusKm, setSelectedRadiusKm] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showDemandRadar, setShowDemandRadar] = useState(false);
  const [radarJobs, setRadarJobs] = useState<JobListing[]>([]);
  const [showPostJobModal, setShowPostJobModal] = useState(false);
  const [editingJob, setEditingJob] = useState<JobListing | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [picker, setPicker] = useState<null | 'filterTrade' | 'formTrade' | 'formTown' | 'formCredentials'>(null);

  useEffect(() => {
    let isMounted = true;
    supabaseService
      .getJobsPage({ limit: DEFAULT_PAGE_SIZE, offset: 0 })
      .then((page) => {
        if (isMounted && page) {
          setJobs(page.items);
          setHasMoreJobs(page.hasMore);
        }
      })
      .catch((err) => {
        console.warn('Initial jobs fetch failed:', err);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Form states for posting a new job
  const [formTitle, setFormTitle] = useState('');
  const [formType, setFormType] = useState<JobType>('Experienced Hire');
  const [formTrade, setFormTrade] = useState<TradeType>(currentUser.trade);
  const [formTargetPhase, setFormTargetPhase] = useState('Phase 1 (Junior/Entry)');
  const [formDesc, setFormDesc] = useState('');
  const [formRateAmount, setFormRateAmount] = useState<number>(18.5);
  const [formRatePeriod, setFormRatePeriod] = useState<string>('hr');
  const [formRateType, setFormRateType] = useState<JobListing['rateType']>('hourly');
  const [formCompany, setFormCompany] = useState(currentUser.name + ' Contracting');
  const [formTown, setFormTown] = useState(currentLocation.town);
  const [formRequiredCredentials, setFormRequiredCredentials] = useState<string[]>([]); // default open; employers add legally required tickets
  const formSafePassRequired = formRequiredCredentials.includes('site_safety');
  const [selectedTier, setSelectedTier] = useState<JobListing['tier']>('basic');
  const [pricing, setPricing] = useState<Map<string, number>>(new Map());
  useEffect(() => { let m = true; fetchPricingEuros().then((p) => { if (m) setPricing(p); }); return () => { m = false; }; }, []);
  const [offerings, setOfferings] = useState<Map<string, Offering>>(new Map());
  useEffect(() => { let m = true; fetchOfferings().then((o) => { if (m) setOfferings(o); }); return () => { m = false; }; }, []);
  const jobTiers = applyOfferings(JOB_POSTING_TIERS, offerings);

  const refreshJobs = () => {
    const firstPage = storageService.getJobs({ limit: DEFAULT_PAGE_SIZE, offset: 0 });
    setJobs(firstPage);
    setHasMoreJobs(firstPage.length >= DEFAULT_PAGE_SIZE);
  };

  const loadMoreJobs = async () => {
    if (isLoadingMoreJobs || !hasMoreJobs) return;
    setIsLoadingMoreJobs(true);
    try {
      const page = await supabaseService.getJobsPage({ limit: DEFAULT_PAGE_SIZE, offset: jobs.length });
      setJobs((prev) => appendPage(prev, page.items));
      setHasMoreJobs(page.hasMore);
    } catch (e) {
      console.error('Failed to load more jobs:', e);
    } finally {
      setIsLoadingMoreJobs(false);
    }
  };

  const [sort,setSort]=usePersistentSort('jobs');
  const filteredJobsRaw = jobs.filter((job) => {
    // Drafts (unpaid) are owner-only; RLS enforces this server-side too.
    if (job.status === 'draft' && job.employerId !== currentUser.id) return false;
    // 1. Job Type
    if (selectedType !== 'All' && job.jobType !== selectedType) return false;

    // 2. Trade
    if (selectedTrade !== 'All') {
      if (job.trade !== selectedTrade) {
        if (
          !(
            (selectedTrade === 'Carpentry & Joinery' && job.trade === 'Carpenter') ||
            (selectedTrade === 'Brick & Stonelaying' && job.trade === 'Bricklayer & Mason') ||
            (selectedTrade === 'Metal Fabrication & Welding' && job.trade === 'Welder & Fabricator') ||
            (selectedTrade === 'Plastering & Drylining' && job.trade === 'Plasterer & Dryliner') ||
            (selectedTrade === 'Roofing & Cladding' && job.trade === 'Roofer') ||
            (selectedTrade === 'Refrigeration & Air Conditioning' && job.trade === 'HVAC & Refrigeration')
          )
        ) {
          return false;
        }
      }
    }

    // 3. Location radius
    if (selectedRadiusKm !== 'all') {
      const distance = calculateHaversineDistanceKm(
        { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
        { latitude: job.location.latitude, longitude: job.location.longitude }
      );
      if (distance > selectedRadiusKm) return false;
    }

    // 4. Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = job.title.toLowerCase().includes(q);
      const matchCompany = (job.employerCompany || '').toLowerCase().includes(q);
      const matchTown = job.location.town.toLowerCase().includes(q);
      const matchTrade = job.trade.toLowerCase().includes(q);
      if (!matchTitle && !matchCompany && !matchTown && !matchTrade) return false;
    }

    return true;
  });

  const filteredJobs = sortItems(filteredJobsRaw, sort, {date:x=>ts((x as any).createdAt),distanceKm:x=>calculateHaversineDistanceKm({latitude:currentLocation.latitude,longitude:currentLocation.longitude},{latitude:x.location.latitude,longitude:x.location.longitude}),price:x=>(x as any).rateAmount||undefined,endsAt:x=>ts((x as any).expiresAt)||undefined});
  const handleApplyClick = (job: JobListing) => {
    const convId = storageService.startOrOpenConversationForJob(job);
    storageService.applyForJob(job.id);
    refreshJobs();
    onOpenChatWithJob(convId);
  };

  const openCreateModal = () => {
    setEditingJob(null);
    setFormTitle('');
    setFormDesc('');
    setFormType('Experienced Hire');
    setFormTrade(currentUser.trade);
    setFormRateAmount(18.5);
    setFormRateType('hourly');
    setFormCompany(currentUser.name + ' Contracting');
    setFormTown(currentLocation.town);
    setFormRequiredCredentials([]);
    setSelectedTier('basic');
    setShowPostJobModal(true);
  };

  const openEditModal = (job: JobListing) => {
    setEditingJob(job);
    setFormTitle(job.title);
    setFormDesc(job.description);
    setFormType(job.jobType);
    setFormTrade(job.trade);
    setFormTargetPhase(job.targetApprenticePhase || 'Phase 1 (Junior/Entry)');
    setFormRateAmount(job.rateAmount || 0);
    setFormRateType(
      (job.rateType as string) === 'price_work' ? 'piece-rate'
      : (job.rateType as string) === 'fixed' ? 'salary'
      : job.rateType || 'hourly'
    );
    setFormCompany(job.employerCompany || '');
    setFormTown(job.location.town);
    setFormRequiredCredentials(job.requiredCredentialIds ?? (job.hasSafePassRequired ? ['site_safety'] : []));
    setShowPostJobModal(true);
  };

  const rateTextFor = () =>
    formRateType === 'hourly'
      ? `${formatMoney(pack, formRateAmount)} / hr`
      : formRateType === 'daily'
      ? `${formatMoney(pack, formRateAmount)} / day`
      : formRateType === 'piece-rate'
      ? 'Agreed Piece Work Rate'
      : `${formatMoney(pack, formRateAmount, { decimals: 0 })} / year`;

  const handlePostJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formDesc.trim()) return;

    if (editingJob) {
      // Edit only: tier/status/featured/applications are untouched and
      // no payment is triggered.
      const chosenLoc = IRISH_LOCATIONS.find((l) => l.town === formTown) || editingJob.location;
      const updates: Partial<JobListing> = {
        title: formTitle.trim(),
        jobType: formType,
        trade: formTrade,
        targetApprenticePhase: formType === 'Apprentice' ? formTargetPhase : undefined,
        description: formDesc.trim(),
        location: chosenLoc,
        rateText: rateTextFor(),
        rateType: formRateType,
        rateAmount: formRateAmount,
        employerCompany: formCompany.trim() || editingJob.employerCompany,
        hasSafePassRequired: formSafePassRequired,
        requiredCredentialIds: formRequiredCredentials,
      };
      setIsSaving(true);
      try {
        await supabaseService.editJob(editingJob.id, updates);
        setJobs((prev) => prev.map((j) => (j.id === editingJob.id ? { ...j, ...updates } : j)));
        setEditingJob(null);
        setShowPostJobModal(false);
        // Keep mapped state; refreshJobs() reads local cache and can drop
        // server jobs not cached, making the edited job vanish.
      } catch (err: any) {
        console.error('Failed to edit job:', err);
        alert(`Could not save changes: ${err.message || 'Please check connection'}`);
      } finally {
        setIsSaving(false);
      }
      return;
    }

    const chosenLoc = IRISH_LOCATIONS.find((l) => l.town === formTown) || currentLocation;
    const tierData = JOB_POSTING_TIERS[selectedTier === 'contractor_pro' ? 2 : selectedTier === 'priority' ? 1 : 0];

    try {
      const createdJob = await supabaseService.createJob({
        employerId: currentUser.id,
        employerName: currentUser.name,
        employerAvatar: currentUser.avatar,
        employerTrade: currentUser.trade,
        employerCompany: formCompany.trim() || `${currentUser.name} Contracting Ltd`,
        hasSafePassRequired: formSafePassRequired,
        requiredCredentialIds: formRequiredCredentials,
        title: formTitle.trim(),
        jobType: formType,
        trade: formTrade,
        targetApprenticePhase: formType === 'Apprentice' ? formTargetPhase : undefined,
        description: formDesc.trim(),
        location: chosenLoc,
        rateText: rateTextFor(),
        rateType: formRateType,
        rateAmount: formRateAmount,
        duration: 'Immediate Start',
        tier: selectedTier,
        isFeatured: APP_CONFIG.IS_DEMO && selectedTier !== 'basic', // live: featured only after verified payment (webhook)
      });

      onTriggerStripeCheckout({
        title: `Job Listing (${tierData.name}) - ${formTitle.trim()}`,
        priceEuros: tierData.priceEuros,
        type: 'job',
        productId: tierData.id,
        itemId: createdJob.id,
      });

      setFormTitle('');
      setFormDesc('');
      setShowPostJobModal(false);
      refreshJobs();
    } catch (err: any) {
      console.error('Failed to create job:', err);
      alert(`Could not post job to database: ${err.message || 'Please check connection'}`);
    }
  };

  const [enquiries, setEnquiries] = useState<any[]>([]);
  useEffect(() => {
    supabase.from('job_enquiries').select('*').eq('status', 'open')
      .order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => setEnquiries(data || []), () => setEnquiries([]));
  }, []);
  const isHomeowner = currentUser.accountType === 'homeowner';

  return (
    <div className="pb-16 max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-4">
      {/* Top Banner */}
      <div className={`rounded-2xl p-3 sm:p-5 border relative overflow-hidden shadow-sm ${
        isDark ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border-slate-800' : 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-900 text-white border-slate-800'
      }`}>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-10 hidden sm:block">
          <Briefcase className="w-48 h-48 text-amber-500" />
        </div>
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="hidden sm:inline-flex items-center space-x-2 bg-amber-500/20 text-amber-400 border border-amber-500/30 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider">
            <Award className="w-3.5 h-3.5" />
            <span>Irish Site Opportunities & Subcontract Hub</span>
          </div>
          <h1 className="text-lg sm:text-2xl font-black tracking-tight text-white">
            Trades & Apprenticeship Jobs
          </h1>
          <p className="hidden sm:block text-sm text-slate-300 leading-relaxed">
            Advertise for apprentices, qualified and experienced tradespeople, labourers, or subcontract packages {pack.copy.acrossCountry}.
          </p>

          {!isHomeowner && (<div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => {
                const next = !showDemandRadar;
                setShowDemandRadar(next);
                if (next) {
                  // Radar aggregates real listings: pull up to 500 active jobs.
                  (async () => {
                    const all: JobListing[] = [];
                    for (let offset = 0; offset < 500; offset += 100) {
                      const page = await supabaseService.getJobsPage({ limit: 100, offset }).catch(() => null);
                      if (!page?.items.length) break;
                      all.push(...page.items);
                      if (!page.hasMore) break;
                    }
                    if (all.length) setRadarJobs(all);
                  })();
                }
              }}
              className={`px-2 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center space-x-1.5 border ${
                showDemandRadar
                  ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
              }`}
            >
              <TrendingUp className={`w-4 h-4 ${showDemandRadar ? 'text-slate-950' : 'text-amber-500'}`} />
              <span>{showDemandRadar ? 'Hide Radar' : 'Demand Radar'}</span>
            </button>

            <button
              onClick={openCreateModal}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-2 py-2.5 min-h-[44px] rounded-xl text-xs transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-lg"
            >
              <Plus className="w-4 h-4" />
              <span>Post a Job (From {formatMoney(pack, 0.99)})</span>
            </button>
          </div>)}
        </div>
      </div>

      {/* Homeowner job enquiries */}
      <div className="c-card p-4 space-y-3">
        <h2 className="font-black">Homeowner job enquiries</h2>
        <p className="text-sm c-muted">{isHomeowner
          ? 'Post yours from Profile — free. Tradespeople message you here.'
          : 'Customers looking for a tradesperson. Message them to quote.'}</p>
        {enquiries.length === 0 && <p className="text-sm c-muted">No open enquiries right now.</p>}
        {enquiries.map((e) => (
          <div key={e.id} className="c-surface-2 rounded-xl p-3 text-sm space-y-1">
            <b>{e.title}</b> <span className="c-muted">· {e.trade} · {e.town}, Co. {e.county}{e.budget ? ` · Budget ${e.budget}` : ''}</span>
            {e.description && <p className="c-muted">{e.description}</p>}
            <p className="c-muted text-xs">From {e.homeowner_name || 'a homeowner'} · {new Date(e.created_at).toLocaleDateString('en-IE')}</p>
            {e.homeowner_id !== currentUser.id && (
              <button className="c-btn-secondary px-3 py-2 min-h-[44px] text-sm inline-flex items-center gap-1.5"
                onClick={() => onOpenChatWithJob(storageService.startOrOpenConversationWithUser(
                  { id: e.homeowner_id, name: e.homeowner_name || 'Homeowner', avatar: '', trade: e.trade } as UserProfile,
                  { tag: `Job enquiry: ${e.title}`, type: 'general' }))}>
                <MessageSquare size={15} /> Message homeowner</button>
            )}
          </div>
        ))}
      </div>

      {/* Trade Demand and Rate Radar */}
      {showDemandRadar && (
        <div className="pt-2">
          <TradeMarketAnalyticsDashboard
            jobs={radarJobs.length ? radarJobs : jobs}
            onClose={() => setShowDemandRadar(false)}
            onSelectCounty={(county) => {
              setSearchQuery(county);
            }}
          />
        </div>
      )}

      {/* Search & Location Radius Filter Bar */}
      <div className={`rounded-2xl p-4 border space-y-3 shadow-sm ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="sm:col-span-2 relative">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
            <input
              type="text"
              placeholder="Search job title, company, town, or trade..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl text-xs border focus:outline-none focus:border-amber-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
              }`}
            />
          </div>

          <div className="relative">
            <select
              value={selectedRadiusKm}
              onChange={(e) =>
                setSelectedRadiusKm(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className={`w-full min-h-[44px] py-2 px-3 rounded-xl text-xs border focus:outline-none focus:border-amber-500 cursor-pointer ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            >
              <option value="all">{pack.copy.nationalRadius}</option>
              <option value={25}>Within 25 km of {currentLocation.town}</option>
              <option value={50}>Within {formatDistance(pack, 50)} of {currentLocation.town}</option>
              <option value={100}>Within 100 km of {currentLocation.town}</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <PickerField
            className="flex-1"
            ariaLabel="Filter jobs by trade"
            valueLabel={selectedTrade === 'All' ? 'All trades' : selectedTrade}
            onClick={() => setPicker('filterTrade')}
          />
          {selectedTrade !== 'All' && (
            <button type="button" onClick={() => setSelectedTrade('All')} className="min-h-[44px] px-2 text-xs font-bold text-amber-500 cursor-pointer shrink-0">
              Clear
            </button>
          )}
        </div>
        <PickerSheet
          open={picker === 'filterTrade'}
          onClose={() => setPicker(null)}
          title="Filter by trade"
          groups={[{ options: [{ value: 'All', label: 'All trades' }] }, ...tradePickerGroups()]}
          selected={[selectedTrade]}
          searchPlaceholder="Search trades…"
          onApply={(v) => setSelectedTrade((v[0] as 'All' | TradeType) ?? 'All')}
        />

        {/* Role Type Filter Tabs */}
        <div className="c-chip-row">
          {(['All', ...JOB_TYPES] as Array<'All' | JobType>).map((type) => (
            <button
              key={type}
              onClick={() => setSelectedType(type)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                selectedType === type
                  ? 'c-chip-active'
                  : isDark
                  ? 'bg-slate-800 text-slate-300 hover:text-white'
                  : 'bg-slate-100 text-slate-700 hover:text-slate-900'
              }`}
            >
              {type === 'All' ? 'All Roles' : type}
            </button>
          ))}
        </div>
      </div>

      {/* Jobs Listing Grid */}
      <div className="space-y-3.5">
        <div className="c-toolbar justify-between px-0.5">
          <span className="c-result-count">{filteredJobs.length} job{filteredJobs.length === 1 ? '' : 's'}</span>
          <SortSelect value={sort} onChange={setSort} isDark={isDark} options={['newest','nearest','price_desc','price_asc','ending_soon']} />
        </div>
        {filteredJobs.length === 0 ? (
          <EmptyState
            title={jobs.length === 0 ? 'No jobs posted yet' : 'No jobs match your filters'}
            description={jobs.length === 0
              ? `No employers have posted around ${currentLocation.town} yet. Hiring? Post the first job. Looking? Invite employers and mates so work starts flowing here.`
              : 'Try a wider radius or another trade — new roles land here first for local trades.'}
            actionLabel="Post a job"
            onAction={openCreateModal}
            secondaryLabel="Reset filters"
            onSecondary={() => { setSelectedType('All'); setSelectedTrade('All'); setSelectedRadiusKm('all'); setSearchQuery(''); }}
            inviteUser={currentUser}
          />
        ) : (
          filteredJobs.map((job) => {
            const distanceKm = calculateHaversineDistanceKm(
              { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
              { latitude: job.location.latitude, longitude: job.location.longitude }
            );

            const isEmployer = job.employerId === currentUser.id;

            return (
              <div
                key={job.id}
                className={`rounded-2xl p-4 sm:p-5 border shadow-sm transition space-y-3 ${
                  job.isFeatured
                    ? isDark
                      ? 'bg-slate-900/95 border-amber-500/40 ring-1 ring-amber-500/20'
                      : 'bg-white border-amber-400 ring-1 ring-amber-300/40'
                    : isDark
                    ? 'bg-slate-900 border-slate-800'
                    : 'bg-white border-slate-200'
                }`}
              >
                {/* Job Title & Pay */}
                <div className="flex items-start justify-between flex-wrap gap-2">
                  <div className="flex items-start space-x-3">
                    <button
                      onClick={() =>
                        onOpenUserProfile({
                          id: job.employerId,
                          name: job.employerName,
                          handle: `@${job.employerName.toLowerCase().replace(/\s+/g, '_')}`,
                          trade: job.trade,
                          avatar: job.employerAvatar,
                          hasSafePass: true,
                          location: job.location,
                          yearsExperience: 8,
                          bio: '',
                          phone: '',
                          email: '',
                          hasCifBadge: true,
                          followingUserIds: [],
                          followersCount: 45,
                          portfolio: [],
                          workHistory: [],
                        })
                      }
                      className="cursor-pointer group relative shrink-0"
                    >
                      {job.employerAvatar ? (
                        <img
                          src={job.employerAvatar}
                          alt={job.employerName}
                          className="w-10 h-10 rounded-xl object-cover border border-amber-500/50"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-slate-800 text-amber-500 border border-amber-500/50 flex items-center justify-center font-bold text-xs select-none">
                          {job.employerName ? initialsFor(job.employerName) : <User className="w-5 h-5" />}
                        </div>
                      )}
                    </button>
                    <div>
                      <div className="flex items-center space-x-2">
                        <button
                          onClick={() =>
                            onOpenUserProfile({
                              id: job.employerId,
                              name: job.employerName,
                              handle: `@${job.employerName.toLowerCase().replace(/\s+/g, '_')}`,
                              trade: job.trade,
                              avatar: job.employerAvatar,
                              hasSafePass: true,
                              location: job.location,
                              yearsExperience: 8,
                              bio: '',
                              phone: '',
                              email: '',
                              hasCifBadge: true,
                              followingUserIds: [],
                              followersCount: 45,
                              portfolio: [],
                              workHistory: [],
                            })
                          }
                          className="text-xs font-bold text-amber-500 hover:underline text-left cursor-pointer"
                        >
                          {job.employerCompany || job.employerName}
                        </button>
                        <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          by {job.employerName}
                        </span>
                      </div>
                      <h3 className={`text-sm sm:text-base font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>
                        {job.title}
                      </h3>
                      {job.status === 'draft' && (
                        <span className="text-[10px] bg-red-500/15 text-red-500 border border-red-500/40 px-2 py-0.5 rounded-full font-black uppercase">
                          Draft — payment pending, not public
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0 max-w-[45%]">
                    <div className="text-sm sm:text-base font-black text-amber-500 font-mono">
                      {job.rateText}
                    </div>
                    {job.isFeatured && (
                      <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-1.5 py-0.5 rounded font-black uppercase inline-block whitespace-normal text-center leading-tight">
                        FEATURED HIRING
                      </span>
                    )}
                  </div>
                </div>

                {/* Badges strip: role, trade, apprentice phase, required tickets, distance */}
                <div className="flex items-center space-x-2 text-xs flex-wrap gap-y-1">
                  <span className="bg-amber-500 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full">
                    {job.jobType}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                  }`}>
                    {job.trade}
                  </span>
                  {job.targetApprenticePhase && (
                    <span className="text-[10px] bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/30 px-2 py-0.5 rounded-full font-bold">
                      Apprentice: {job.targetApprenticePhase}
                    </span>
                  )}
                  {(job.requiredCredentialIds?.length ? job.requiredCredentialIds : job.hasSafePassRequired ? ['site_safety'] : []).map((cid) => (
                    <span key={cid} className="text-[10px] bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold flex items-center space-x-1">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{credentialShortLabel(pack, cid)} Required</span>
                    </span>
                  ))}
                  {(job.requiredCredentialIds?.length ?? 0) > 0 && !isEmployer && (
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${profileMeetsCredentials(currentUser, job.requiredCredentialIds ?? [], pack) ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' : 'bg-amber-500/10 text-amber-500 border-amber-500/30'}`}>
                      {profileMeetsCredentials(currentUser, job.requiredCredentialIds ?? [], pack) ? 'Your CV matches' : 'Check your tickets'}
                    </span>
                  )}
                  <span className={`flex items-center space-x-1 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    <MapPin className="w-3 h-3 text-amber-500" />
                    <span>
                      {formatLocation(pack, job.location)} ({formatDistance(pack, distanceKm)} away)
                    </span>
                  </span>
                </div>

                {/* Job Description */}
                <p className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  {job.description}
                </p>

                {/* Footer Strip */}
                <div
                  className={`flex items-center justify-between pt-2.5 border-t text-xs flex-wrap gap-2 ${
                    isDark ? 'border-slate-800' : 'border-slate-200'
                  }`}
                >
                  <div className={`flex items-center space-x-2 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    <span>Posted {job.createdAt}</span>
                    <span>•</span>
                    <span className="text-amber-500 font-semibold">
                      {job.applicationsCount} interested applicants
                    </span>
                  </div>

                  {isEmployer ? (
                    <div className="flex items-center space-x-2">
                    {job.status === 'draft' && (
                      <button
                        onClick={() => onTriggerStripeCheckout({
                          title: `Job Listing (Basic Site Listing) - ${job.title}`,
                          priceEuros: 0.99,
                          type: 'job',
                          productId: 'job_tier_1',
                          itemId: job.id,
                        })}
                        className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-3 py-1.5 rounded-xl text-xs transition cursor-pointer"
                      >
                        Complete payment to publish
                      </button>
                    )}
                    <button
                      onClick={() => openEditModal(job)}
                      className="text-xs font-bold text-amber-500 hover:text-amber-400 px-3 py-1.5 rounded-xl border border-amber-500/40 hover:bg-amber-500/10 transition cursor-pointer flex items-center space-x-1 min-h-[44px]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={async () => {
                        await supabaseService.deleteJob(job.id);
                        refreshJobs();
                      }}
                      className="text-xs text-red-500 hover:text-red-400 font-semibold px-2 py-1 rounded cursor-pointer"
                    >
                      Remove Listing
                    </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => handleApplyClick(job)}
                      className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-1.5 rounded-xl text-xs transition cursor-pointer flex items-center space-x-1.5 shadow-sm"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Apply / Direct Message Employer</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
      <LoadMoreButton hasMore={hasMoreJobs} loading={isLoadingMoreJobs} onClick={loadMoreJobs} label="Load more jobs" />

      {/* Modal: Post New Job (Starts at {formatMoney(pack, 0.99)}) */}
      {showPostJobModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className={`border rounded-3xl max-w-lg w-full p-5 shadow-2xl relative max-h-[92vh] flex flex-col ${
              isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/40">
              <h3 className="text-base font-bold flex items-center space-x-2">
                <Briefcase className="w-4 h-4 text-amber-500" />
                <span>{editingJob ? 'Edit your job posting' : 'Advertise Trade Job or Subcontract'}</span>
              </h3>
              <button
                onClick={() => { setShowPostJobModal(false); setEditingJob(null); }}
                aria-label="Close"
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePostJob} className="flex-1 overflow-y-auto py-3 space-y-3 pr-1 text-xs">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Job Title
                </label>
                <input
                  type="text"
                  placeholder="e.g. Experienced Painter – Domestic & Commercial"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Role Category
                  </label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as JobType)}
                    className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                  >
                    {JOB_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Trade
                  </label>
                  <PickerField
                    ariaLabel="Trade discipline"
                    valueLabel={formTrade}
                    onClick={() => setPicker('formTrade')}
                  />
                </div>
              </div>

              {formType === 'Apprentice' && (
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Target Apprentice Phase
                  </label>
                  <select
                    value={formTargetPhase}
                    onChange={(e) => setFormTargetPhase(e.target.value)}
                    className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="Phase 1 (Junior/Entry)">Phase 1 (Junior/Entry)</option>
                    <option value="Phase 2-4 (Junior to Mid)">Phase 2-4 (Junior to Mid)</option>
                    <option value="Phase 5-7 (Senior Apprentice)">Phase 5-7 (Senior Apprentice)</option>
                    <option value="Any Registered Phase">Any Registered Phase</option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Rate Amount ({pack.currency.symbol})
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={formRateAmount}
                    onChange={(e) => setFormRateAmount(Number(e.target.value))}
                    className={`w-full border rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Rate Period
                  </label>
                  <select
                    value={formRateType}
                    onChange={(e) => setFormRateType(e.target.value as any)}
                    className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="hourly">Per Hour ({pack.currency.symbol}/hr)</option>
                    <option value="daily">Per Day ({pack.currency.symbol}/day)</option>
                    <option value="piece-rate">Piece Work Rate</option>
                    <option value="salary">Annual Salary</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Hiring Company Name
                  </label>
                  <input
                    type="text"
                    value={formCompany}
                    onChange={(e) => setFormCompany(e.target.value)}
                    className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                    }`}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Job Location (Hub)
                  </label>
                  <PickerField
                    ariaLabel="Job location"
                    valueLabel={(() => { const loc = pack.locations.find((l) => l.town === formTown); return loc ? formatLocation(pack, loc) : formTown; })()}
                    onClick={() => setPicker('formTown')}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Scope of Work & Site Requirements
                </label>
                <textarea
                  rows={3}
                  placeholder="Specify scope, tools required, PPE, parking, induction times..."
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className={`w-full border rounded-xl p-3 text-xs focus:outline-none focus:border-amber-500 leading-relaxed ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                  required
                />
              </div>

              <fieldset className={`p-3 rounded-2xl border space-y-2 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <legend className="text-xs font-bold px-1">Required qualifications & tickets (optional)</legend>
                <PickerField
                  ariaLabel="Required qualifications and tickets"
                  valueLabel={formRequiredCredentials.length ? `${formRequiredCredentials.length} ticket${formRequiredCredentials.length > 1 ? 's' : ''} required` : 'Add required tickets (optional)'}
                  placeholder={formRequiredCredentials.length === 0}
                  onClick={() => setPicker('formCredentials')}
                />
                <p className="text-[11px] text-slate-400">Default is open to every status. Only require tickets the work genuinely needs.</p>
                <div className="pt-1">
                  <SelectedChips
                    values={formRequiredCredentials.map((id) => credentialShortLabel(pack, id))}
                    onRemove={(label) => setFormRequiredCredentials((prev) => prev.filter((id) => credentialShortLabel(pack, id) !== label))}
                  />
                </div>
              </fieldset>

              <PickerSheet
                open={picker === 'formTrade'}
                onClose={() => setPicker(null)}
                title="Trade discipline"
                groups={tradePickerGroups()}
                selected={[formTrade]}
                searchPlaceholder="Search trades…"
                onApply={(v) => { if (v[0]) { setFormTrade(v[0] as TradeType); setFormRequiredCredentials([]); } }}
              />
              <PickerSheet
                open={picker === 'formTown'}
                onClose={() => setPicker(null)}
                title="Job location"
                subtitle="Search by town or county."
                groups={locationPickerGroups(pack.locations)}
                selected={[`${formTown}|${pack.locations.find((l) => l.town === formTown)?.county ?? ''}`]}
                searchPlaceholder="Search town or county…"
                onApply={(v) => { if (v[0]) setFormTown(v[0].split('|')[0]); }}
              />
              <PickerSheet
                open={picker === 'formCredentials'}
                onClose={() => setPicker(null)}
                title="Required tickets"
                subtitle={`Only add tickets genuinely required for this role — e.g. Safe Pass, RGII or Safe Electric where the work requires them. Leave empty to keep the job open to every status.`}
                groups={[{ options: credentialsForTrades(pack, [formTrade]).map((c) => ({ value: c.id, label: c.label, sublabel: c.shortLabel })) }]}
                selected={formRequiredCredentials}
                multi
                searchPlaceholder="Search tickets…"
                onApply={setFormRequiredCredentials}
              />

              {/* 3-Tier Job Posting Selector Starting at {formatMoney(pack, 0.99)} */}
              {!editingJob && (
              <div>
                <label className="block text-xs font-bold mb-1.5">
                  Select Advertising Tier (Starting at {formatMoney(pack, 0.99)})
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {jobTiers.map((tier) => {
                    const tierKey = tier.id === 'job_tier_1' ? 'basic' : tier.id === 'job_tier_2' ? 'priority' : 'contractor_pro';
                    const isSelected = selectedTier === tierKey;

                    return (
                      <div
                        key={tier.id}
                        onClick={() => setSelectedTier(tierKey as any)}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition flex flex-col justify-between ${
                          isSelected
                            ? 'bg-amber-500/15 border-amber-500 ring-2 ring-amber-500/40'
                            : isDark
                            ? 'bg-slate-800/80 border-slate-700 hover:border-slate-600'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold">{tier.name}</span>
                            {tier.isPopular && (
                              <span className="text-[9px] bg-amber-500 text-slate-950 font-bold px-1.5 py-0.2 rounded">
                                POPULAR
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-black text-amber-500 font-mono mt-1">
                            {formatMoney(pack, priceEuros(pricing, tier.id, tier.priceEuros))}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{tier.durationText}</div>
                        </div>

                        <ul className="text-[10px] space-y-0.5 mt-2 border-t border-slate-700/30 pt-1.5 opacity-80">
                          {tier.features.slice(0, 2).map((f, idx) => (
                            <li key={idx}>• {f}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>
              )}
              {editingJob && (
                <p className="text-[11px] text-slate-400">
                  Editing is free — your advertising tier and listing status stay exactly as they are.
                </p>
              )}

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-700/40">
                <button
                  type="button"
                  onClick={() => { setShowPostJobModal(false); setEditingJob(null); }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!formTitle.trim() || !formDesc.trim() || isSaving}
                  className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold px-5 py-2 rounded-xl text-xs transition cursor-pointer shadow-md min-h-[44px]"
                >
                  {editingJob ? (isSaving ? 'Saving…' : 'Save changes') : <>Publish & Pay {formatMoney(pack, priceEuros(pricing, JOB_POSTING_TIERS[selectedTier === 'contractor_pro' ? 2 : selectedTier === 'priority' ? 1 : 0].id, JOB_POSTING_TIERS[selectedTier === 'contractor_pro' ? 2 : selectedTier === 'priority' ? 1 : 0].priceEuros))}</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
