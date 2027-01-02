import React, { useState, useEffect } from 'react';
import {
  BookOpen, Plus, MapPin, Clock, Award, Search, ExternalLink, Trash2,
  Calendar, Phone, Mail, X, Pencil, Globe, MessageCircle,
} from 'lucide-react';
import { SortSelect, usePersistentSort } from './SortSelect';
import { sortItems, ts } from '../utils/sorting';
import { calculateHaversineDistanceKm } from '../utils/calculations';
import { COURSE_CATEGORIES, CourseFundingType, CourseListing, UserProfile, GeoLocation } from '../types';
import { appendPage, DEFAULT_PAGE_SIZE } from '../utils/pagination';
import { LoadMoreButton } from './LoadMoreButton';
import { supabaseService } from '../services/supabaseService';
import { useTheme } from '../context/ThemeContext';
import { EmptyState } from './EmptyState';
import { LocationAutocomplete } from './LocationAutocomplete';
import { PickerSheet, PickerField, flatPickerGroup } from './PickerSheet';
import { useCountryPack } from '../context/CountryContext';
import { formatMoney, formatLocation } from '../config/countries';
import { initialsFor } from '../utils/initials';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { APP_CONFIG } from '../config/appConfig';
import { PROVIDER_PLANS, hasActiveProviderPlan, providerPlanForCategory } from '../utils/providerPricing';
import { fetchOfferings, type Offering } from '../services/pricingService';
import { PlanCard } from './PlanCard';

interface CoursesTabProps {
  currentUser: UserProfile;
  currentLocation: GeoLocation;
  onOpenUserProfile: (user: UserProfile) => void;
  onTriggerStripeCheckout: (item: { title: string; priceEuros: number; type: 'boost' | 'subscription' | 'job'; itemId?: string; productId?: string }) => void;
  /** Open an in-app chat with the person who posted the course. */
  onMessageProvider?: (course: CourseListing) => void;
}

const COURSE_FILTER_CATEGORIES = ['All', ...COURSE_CATEGORIES] as const;

const LEGACY_CATEGORY_MAP: Record<string, string> = {
  'Electrical Regs (IS 10101)': 'Electrical & Instrumentation',
  'Apprenticeship Programs': 'Apprenticeship Off-the-Job',
};

export const PROVIDER_TYPES = [
  'SOLAS / State Agency',
  'ATU / University',
  'ETB',
  'Private Training Provider',
  'Employer',
  'Other',
] as const;

export function courseFunding(course: Pick<CourseListing, 'fundingType' | 'isFree'>): CourseFundingType {
  return course.fundingType ?? (course.isFree ? 'free' : 'paid');
}

const FUNDING_BADGE: Record<CourseFundingType, string> = {
  free: 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/40',
  part_funded: 'bg-amber-500/20 text-amber-500 border border-amber-500/40',
  paid: 'bg-sky-500/20 text-sky-500 border border-sky-500/40',
};

export const CoursesTab: React.FC<CoursesTabProps> = ({
  currentUser,
  currentLocation,
  onMessageProvider,
  onTriggerStripeCheckout,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const [courses, setCourses] = useState<CourseListing[]>([]);
  const [hasMoreCourses, setHasMoreCourses] = useState(false);
  const [isLoadingMoreCourses, setIsLoadingMoreCourses] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [picker, setPicker] = useState<null | 'filterCategory' | 'formCategory' | 'filterPlace' | 'formProviderType'>(null);
  const [selectedPricing, setSelectedPricing] = useState<'all' | CourseFundingType>('all');
  const [selectedPlace, setSelectedPlace] = useState<string>('All locations');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPostModal, setShowPostModal] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseListing | null>(null);
  const [selectedCourseDetail, setSelectedCourseDetail] = useState<CourseListing | null>(null);
  const [saving, setSaving] = useState(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    supabase.auth.getUser().then(({ data }) => setAuthUserId(data.user?.id ?? null)).catch(() => {});
  }, []);
  const ownerId = authUserId || currentUser.id;
  const isCourseOwner = (c: CourseListing) => Boolean(c.providerId) && c.providerId === ownerId;
  // Course listing/editing requires an active training-provider
  // subscription (no provider type is free). Demo edition is ungated.
  // Existing/seeded courses stay visible to everyone regardless.
  const canPublishCourses = APP_CONFIG.IS_DEMO || (hasActiveProviderPlan(currentUser) && currentUser.providerStatus === 'verified');
  const canListCourses = true; // anyone signed in may draft; publishing is gated server-side
  const [showPaywall, setShowPaywall] = useState(false);
  // Provider plan copy/prices live from admin pricing (single source).
  const [offerings, setOfferings] = useState<Map<string, Offering>>(new Map());
  useEffect(() => { let m = true; fetchOfferings().then((o) => { if (m) setOfferings(o); }); return () => { m = false; }; }, []);
  const startProviderCheckout = (planId: keyof typeof PROVIDER_PLANS) => {
    const plan = PROVIDER_PLANS[planId];
    const offering = offerings.get(planId);
    onTriggerStripeCheckout({ title: `${offering?.name || plan.name} Subscription`, priceEuros: offering?.priceEuros ?? plan.priceEuros, type: 'subscription', productId: planId });
  };
  const [formError, setFormError] = useState('');

  // Form state (create + edit share the form)
  const [formTitle, setFormTitle] = useState('');
  const [formProviderName, setFormProviderName] = useState('');
  const [formProviderType, setFormProviderType] = useState<string>('Private Training Provider');
  const [formCategory, setFormCategory] = useState<CourseListing['category']>('Up-skilling & Certification');
  const [formDesc, setFormDesc] = useState('');
  const [formDuration, setFormDuration] = useState('2 Days');
  const [formFunding, setFormFunding] = useState<CourseFundingType>('paid');
  const [formPrice, setFormPrice] = useState('');
  const [formIsOnline, setFormIsOnline] = useState(false);
  const [formLocation, setFormLocation] = useState<GeoLocation>(currentLocation);
  const [formStartDate, setFormStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [formEnrolUrl, setFormEnrolUrl] = useState('');
  const [formContactEmail, setFormContactEmail] = useState(currentUser.email || '');
  const [formContactPhone, setFormContactPhone] = useState(currentUser.phone || '');

  const inputCls = `w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'}`;

  const priceLabel = (course: CourseListing): string => {
    const funding = courseFunding(course);
    if (funding === 'free') return 'Free';
    const amount = formatMoney(pack, course.costAmount || 0, { decimals: (course.costAmount || 0) % 1 === 0 ? 0 : 2 });
    return funding === 'part_funded' ? `Part-funded — you pay ${amount}` : amount;
  };

  const fetchCourses = async () => {
    try {
      const page = await supabaseService.getCoursesPage({ limit: DEFAULT_PAGE_SIZE, offset: 0 });
      setCourses(page.items);
      setHasMoreCourses(page.hasMore);
    } catch (e) {
      console.error('Failed to fetch courses:', e);
    }
  };

  const loadMoreCourses = async () => {
    if (isLoadingMoreCourses || !hasMoreCourses) return;
    setIsLoadingMoreCourses(true);
    try {
      const page = await supabaseService.getCoursesPage({ limit: DEFAULT_PAGE_SIZE, offset: courses.length });
      setCourses((prev) => appendPage(prev, page.items));
      setHasMoreCourses(page.hasMore);
    } catch (e) {
      console.error('Failed to load more courses:', e);
    } finally {
      setIsLoadingMoreCourses(false);
    }
  };

  useEffect(() => { fetchCourses(); }, []);

  const openCreate = () => {
    
    setEditingCourse(null);
    setFormError('');
    setFormTitle('');
    setFormProviderName(currentUser.accountType === 'training_provider' ? currentUser.name : '');
    setFormProviderType(
      currentUser.trainingProviderCategory === 'etb' ? 'ETB'
        : currentUser.trainingProviderCategory === 'technological_university' ? 'ATU / University'
        : currentUser.trainingProviderCategory === 'government_nonprofit' ? 'SOLAS / State Agency'
        : 'Private Training Provider',
    );
    setFormCategory('Up-skilling & Certification');
    setFormDesc('');
    setFormDuration('2 Days');
    setFormFunding('paid');
    setFormPrice('');
    setFormIsOnline(false);
    setFormLocation(currentLocation);
    setFormStartDate(new Date().toISOString().split('T')[0]);
    setFormEnrolUrl('');
    setFormContactEmail(currentUser.email || '');
    setFormContactPhone(currentUser.phone || '');
    setShowPostModal(true);
  };

  const openEdit = (course: CourseListing) => {
    if (!canListCourses) { setShowPaywall(true); return; }
    setEditingCourse(course);
    setFormError('');
    setFormTitle(course.title);
    setFormProviderName(course.providerName);
    setFormProviderType(course.providerType || 'Private Training Provider');
    setFormCategory((LEGACY_CATEGORY_MAP[course.category] ?? course.category) as CourseListing['category']);
    setFormDesc(course.description);
    setFormDuration(course.durationText);
    setFormFunding(courseFunding(course));
    setFormPrice(courseFunding(course) === 'free' ? '' : String(course.costAmount || ''));
    setFormIsOnline(Boolean(course.isOnline));
    setFormLocation(course.location);
    setFormStartDate(/^\d{4}-\d{2}-\d{2}/.test(course.startDate) ? course.startDate.slice(0, 10) : new Date().toISOString().split('T')[0]);
    setFormEnrolUrl(course.applicationUrl || '');
    setFormContactEmail(course.contactEmail || '');
    setFormContactPhone(course.contactPhone || '');
    setSelectedCourseDetail(null);
    setShowPostModal(true);
  };

  const handleSubmitCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!canListCourses) { setShowPostModal(false); setShowPaywall(true); return; }
    const price = Number(formPrice);
    if (!formTitle.trim() || !formDesc.trim() || !formProviderName.trim()) {
      setFormError('Title, provider and description are required.');
      return;
    }
    if (formFunding !== 'free' && (!Number.isFinite(price) || price <= 0)) {
      setFormError(formFunding === 'part_funded'
        ? 'Enter what the learner pays for a part-funded course.'
        : 'Enter the course price.');
      return;
    }
    const enrolUrl = formEnrolUrl.trim();
    if (enrolUrl && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(enrolUrl)) {
      setFormError('Enrolment link must be a valid web address (starting https://).');
      return;
    }
    const costAmount = formFunding === 'free' ? 0 : price;
    const fields = {
      providerName: formProviderName.trim(),
      providerType: formProviderType,
      title: formTitle.trim(),
      category: formCategory,
      description: formDesc.trim(),
      durationText: formDuration.trim() || '2 Days',
      costText: formFunding === 'free' ? 'Free'
        : formFunding === 'part_funded' ? `Part-funded — you pay ${formatMoney(pack, costAmount, { decimals: costAmount % 1 === 0 ? 0 : 2 })}`
        : formatMoney(pack, costAmount, { decimals: costAmount % 1 === 0 ? 0 : 2 }),
      costAmount,
      location: formLocation,
      startDate: formStartDate,
      applicationUrl: enrolUrl || undefined,
      contactEmail: formContactEmail.trim(),
      contactPhone: formContactPhone.trim(),
      isFree: formFunding === 'free',
      fundingType: formFunding,
      isOnline: formIsOnline,
    };
    setSaving(true);
    try {
      if (editingCourse) {
        await supabaseService.editCourse(editingCourse.id, fields);
      } else {
        await supabaseService.createCourse({
          ...fields,
          providerId: currentUser.id,
          providerAvatar: currentUser.avatar || '',
        });
      }
      setShowPostModal(false);
      setEditingCourse(null);
      fetchCourses();
    } catch (err: any) {
      setFormError(err?.message || 'Could not save course. Please check connection.');
    } finally {
      setSaving(false);
    }
  };

  // Inline two-step confirm (window.confirm is unreliable in some
  // browsers/webviews and silently did nothing in testing).
  const handleDeleteCourse = async (course: CourseListing) => {
    if (confirmingDeleteId !== course.id) { setConfirmingDeleteId(course.id); setDeleteError(''); return; }
    setDeletingId(course.id); setDeleteError('');
    try {
      await supabaseService.deleteCourse(course.id);
      setCourses((prev) => prev.filter((c) => c.id !== course.id));
      setSelectedCourseDetail(null);
      setConfirmingDeleteId(null);
      fetchCourses();
    } catch (err: any) {
      setDeleteError(`Could not remove course: ${err?.message || 'Please check connection'}`);
    } finally { setDeletingId(null); }
  };

  const placeOptions = ['All locations', 'Online', ...Array.from(new Set(courses.filter((c) => !c.isOnline).map((c) => c.location.county).filter(Boolean))).sort()];

  const [sort,setSort]=usePersistentSort('courses');
  const filteredCoursesRaw = courses.filter((c) => {
    if (selectedCategory !== 'All' && (LEGACY_CATEGORY_MAP[c.category] ?? c.category) !== selectedCategory) return false;
    if (selectedPricing !== 'all' && courseFunding(c) !== selectedPricing) return false;
    if (selectedPlace === 'Online' && !c.isOnline) return false;
    if (selectedPlace !== 'All locations' && selectedPlace !== 'Online' && (c.isOnline || c.location.county !== selectedPlace)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return [c.title, c.providerName, c.description, c.location.town, c.location.county]
        .some((v) => (v || '').toLowerCase().includes(q));
    }
    return true;
  });

  const filteredCourses = sortItems(filteredCoursesRaw, sort, {date:x=>ts(x.createdAt),price:x=>x.costAmount,endsAt:x=>ts(x.startDate)||undefined,
    distanceKm:x=>x.isOnline?undefined:calculateHaversineDistanceKm({latitude:currentLocation.latitude,longitude:currentLocation.longitude},{latitude:x.location.latitude,longitude:x.location.longitude})});
  const fundingBadge = (course: CourseListing) => {
    const funding = courseFunding(course);
    return (
      <span className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider max-w-full whitespace-normal text-center leading-tight ${FUNDING_BADGE[funding]}`}>
        {priceLabel(course)}
      </span>
    );
  };


  return (
    <div className="pb-20 max-w-5xl mx-auto px-3 sm:px-4 py-4 space-y-4">
      {/* Top Banner */}
      <div className={`rounded-2xl p-3 sm:p-5 border relative overflow-hidden shadow-sm ${
        isDark ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border-slate-800' : 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-900 text-white border-slate-800'
      }`}>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-10 hidden sm:block">
          <BookOpen className="w-48 h-48 text-amber-500" />
        </div>
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="hidden sm:inline-flex items-center space-x-2 bg-amber-500/20 text-amber-400 border border-amber-500/30 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider">
            <Award className="w-3.5 h-3.5" />
            <span>Training & Qualifications</span>
          </div>
          <h1 className="text-lg sm:text-2xl font-black tracking-tight text-white">
            Courses, Up-Skilling & Site Tickets
          </h1>
          <p className="hidden sm:block text-sm text-slate-300 leading-relaxed">
            Courses from SOLAS, ATU, ETBs and private trainers — free, part-funded and paid.
            Providers list courses with a provider subscription (€19.99/mo reduced rate for state/ETB/TU, €49.99/mo private); enrolment and course fees happen with the provider.
          </p>
          <button
            onClick={openCreate}
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 min-h-[44px] rounded-xl text-xs transition cursor-pointer flex items-center space-x-2 shadow-lg w-full sm:w-auto min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>List a course</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className={`p-4 rounded-2xl border shadow-sm space-y-3 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search courses, providers, towns..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full pl-10 pr-3 py-2.5 min-h-[44px] rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
              isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-300 text-slate-900'
            }`}
          />
        </div>
        <div className="c-chip-row">
          {([
            { id: 'all', label: 'All courses' },
            { id: 'free', label: 'Free' },
            { id: 'part_funded', label: 'Part-funded' },
            { id: 'paid', label: 'Paid' },
          ] as const).map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedPricing(p.id)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 ${
                selectedPricing === p.id
                  ? 'c-chip-active'
                  : isDark ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <PickerField
            ariaLabel="Filter courses by category"
            valueLabel={selectedCategory === 'All' ? 'All categories' : selectedCategory}
            onClick={() => setPicker('filterCategory')}
          />
          <PickerField
            ariaLabel="Filter courses by county or online"
            valueLabel={selectedPlace}
            onClick={() => setPicker('filterPlace')}
          />
        </div>
        <PickerSheet
          open={picker === 'filterCategory'}
          onClose={() => setPicker(null)}
          title="Course category"
          groups={flatPickerGroup(COURSE_FILTER_CATEGORIES.map((c) => (c === 'All' ? 'All categories' : c)))}
          selected={[selectedCategory === 'All' ? 'All categories' : selectedCategory]}
          searchPlaceholder="Search categories…"
          onApply={(v) => setSelectedCategory(v[0] === 'All categories' ? 'All' : (v[0] ?? 'All'))}
        />
        <PickerSheet
          open={picker === 'filterPlace'}
          onClose={() => setPicker(null)}
          title="County / online"
          groups={flatPickerGroup(placeOptions)}
          selected={[selectedPlace]}
          searchPlaceholder="Search counties…"
          onApply={(v) => setSelectedPlace(v[0] ?? 'All locations')}
        />
      </div>

      {/* Courses Grid */}
      <div className="c-toolbar justify-between px-0.5">
        <span className="c-result-count">{filteredCourses.length} course{filteredCourses.length === 1 ? '' : 's'}</span>
        <SortSelect value={sort} onChange={setSort} isDark={isDark} options={['newest','nearest','price_asc','price_desc','ending_soon']} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredCourses.length === 0 ? (
          <div className="col-span-full">
            <EmptyState
              title={courses.length === 0 ? 'No courses listed yet' : 'No courses found'}
              description={courses.length === 0
                ? 'SOLAS, ATU, ETBs and private trainers can list free, part-funded and paid courses here. Run a course? List it so apprentices and tradespeople can find it.'
                : 'Try adjusting your category, funding, county or search.'}
              actionLabel="List a course"
              onAction={openCreate}
              secondaryLabel={courses.length === 0 ? undefined : 'Clear filters'}
              onSecondary={() => { setSelectedCategory('All'); setSelectedPricing('all'); setSelectedPlace('All locations'); setSearchQuery(''); }}
              inviteUser={currentUser}
            />
          </div>
        ) : (
          <>
          {deleteError && <p className="text-xs font-semibold text-red-500 bg-red-500/10 border border-red-500/30 rounded-xl p-3">{deleteError}</p>}
          {filteredCourses.map((course) => {
            const isOwner = isCourseOwner(course);
            return (
              <div
                key={course.id}
                className={`rounded-3xl p-5 border shadow-sm transition flex flex-col justify-between space-y-4 ${
                  isDark ? 'bg-slate-900 border-slate-800 hover:border-amber-500/50 text-white' : 'bg-white border-slate-200 hover:border-amber-500 text-slate-900'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <div className="flex items-center space-x-3 min-w-0 flex-1 basis-48">
                      {course.providerAvatar ? (
                        <img src={course.providerAvatar} alt="" className="w-10 h-10 rounded-xl object-cover border border-slate-700 shrink-0" />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-500 font-black text-xs flex items-center justify-center shrink-0" aria-hidden>
                          {initialsFor(course.providerName) || 'TP'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-amber-500 break-words">{course.providerName}</div>
                        <div className="text-[10px] text-slate-400">{course.providerType}</div>
                      </div>
                    </div>
                    {fundingBadge(course)}
                  </div>

                  <div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border uppercase tracking-wider ${isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                      {LEGACY_CATEGORY_MAP[course.category] ?? course.category}
                    </span>
                    <button type="button" onClick={() => setSelectedCourseDetail(course)} className="block text-left cursor-pointer">
                      <h2 className="text-base font-black tracking-tight mt-1.5 leading-snug">{course.title}</h2>
                    </button>
                  </div>

                  <p className={`text-xs line-clamp-3 leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    {course.description}
                  </p>
                </div>

                <div className={`pt-3 border-t space-y-3 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                    <div className="flex items-center space-x-1.5 min-w-0">
                      <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="truncate">{course.durationText}</span>
                    </div>
                    <div className="flex items-center space-x-1.5 min-w-0">
                      {course.isOnline ? <Globe className="w-3.5 h-3.5 text-amber-500 shrink-0" /> : <MapPin className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                      <span className="truncate">{course.isOnline ? 'Online' : formatLocation(pack, course.location)}</span>
                    </div>
                    <div className="flex items-center space-x-1.5 col-span-2">
                      <Calendar className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>Starts: <strong>{course.startDate}</strong></span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isOwner ? (
                      <>
                        <button onClick={() => openEdit(course)} className="min-h-[44px] text-xs font-bold px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-500 cursor-pointer flex items-center space-x-1">
                          <Pencil className="w-3.5 h-3.5" /><span>Edit</span>
                        </button>
                        <button onClick={() => handleDeleteCourse(course)} disabled={deletingId === course.id} className="min-h-[44px] text-xs text-red-500 font-semibold px-3 py-2 rounded-xl border border-red-500/30 bg-red-500/10 cursor-pointer flex items-center space-x-1 disabled:opacity-50">
                          <Trash2 className="w-3.5 h-3.5" /><span>{deletingId === course.id ? 'Removing…' : confirmingDeleteId === course.id ? 'Tap again to confirm remove' : 'Remove'}</span>
                        </button>
                      </>
                    ) : course.applicationUrl ? (
                      <a href={course.applicationUrl} target="_blank" rel="noopener noreferrer" className="min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2 rounded-xl text-xs transition cursor-pointer flex items-center space-x-1.5 shadow-sm">
                        <span>Enrol with provider</span><ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : onMessageProvider ? (
                      <button onClick={() => onMessageProvider(course)} className="min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2 rounded-xl text-xs transition cursor-pointer flex items-center space-x-1.5 shadow-sm">
                        <MessageCircle className="w-3.5 h-3.5" /><span>Message provider</span>
                      </button>
                    ) : null}
                    <button
                      onClick={() => setSelectedCourseDetail(course)}
                      className={`min-h-[44px] text-xs font-bold px-3 py-2 rounded-xl border transition cursor-pointer ml-auto ${
                        isDark ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200' : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                      }`}
                    >
                      View details
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          </>
        )}
      </div>
      <LoadMoreButton hasMore={hasMoreCourses} loading={isLoadingMoreCourses} onClick={loadMoreCourses} label="Load more courses" />

      {/* Create / Edit Course Modal */}
      {showPostModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`border rounded-3xl max-w-lg w-full p-6 shadow-2xl relative max-h-[92vh] flex flex-col ${isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
            <div className={`flex items-center justify-between pb-3 border-b mb-3 ${isDark ? 'border-slate-700/40' : 'border-slate-200'}`}>
              <h3 className="text-base font-black flex items-center space-x-2">
                <BookOpen className="w-5 h-5 text-amber-500" />
                <span>{editingCourse ? 'Edit course' : 'List a course'}</span>
              </h3>
              <button onClick={() => setShowPostModal(false)} aria-label="Close" className="text-slate-400 hover:text-amber-500 p-2 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitCourse} className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
              <p className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                Your provider subscription covers listing. Enrolment and any course fee are handled by you as provider — Crafted does not take course payments.
              </p>
              {formError && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 font-semibold">{formError}</div>}

              <div>
                <label className="block font-bold mb-1">Course title</label>
                <input type="text" placeholder="e.g. Safe Pass, Welding Level 6, Heat Pump Installation" value={formTitle} onChange={(e) => setFormTitle(e.target.value)} className={inputCls} required />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Provider / organisation</label>
                  <input type="text" placeholder="e.g. SOLAS, ATU Sligo, Mayo Sligo Leitrim ETB" value={formProviderName} onChange={(e) => setFormProviderName(e.target.value)} className={inputCls} required />
                </div>
                <div>
                  <label className="block font-bold mb-1">Provider type</label>
                  <PickerField ariaLabel="Provider type" valueLabel={formProviderType} onClick={() => setPicker('formProviderType')} />
                  <PickerSheet
                    open={picker === 'formProviderType'}
                    onClose={() => setPicker(null)}
                    title="Provider type"
                    groups={flatPickerGroup([...PROVIDER_TYPES])}
                    selected={[formProviderType]}
                    onApply={(v) => { if (v[0]) setFormProviderType(v[0]); }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Trade / category</label>
                  <PickerField ariaLabel="Course category" valueLabel={formCategory} onClick={() => setPicker('formCategory')} />
                  <PickerSheet
                    open={picker === 'formCategory'}
                    onClose={() => setPicker(null)}
                    title="Course category"
                    groups={flatPickerGroup([...COURSE_CATEGORIES])}
                    selected={[formCategory]}
                    searchPlaceholder="Search categories…"
                    onApply={(v) => { if (v[0]) setFormCategory(v[0] as typeof formCategory); }}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Duration</label>
                  <input type="text" placeholder="e.g. 1 Day / 12 Weeks / 2 Years" value={formDuration} onChange={(e) => setFormDuration(e.target.value)} className={inputCls} required />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Funding</label>
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Course funding">
                  {([
                    { id: 'free', label: 'Free' },
                    { id: 'part_funded', label: 'Part-funded' },
                    { id: 'paid', label: 'Paid' },
                  ] as const).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      role="radio"
                      aria-checked={formFunding === f.id}
                      onClick={() => setFormFunding(f.id)}
                      className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                        formFunding === f.id
                          ? 'bg-amber-500 text-slate-950 border-amber-500'
                          : isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-50 text-slate-700 border-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                {formFunding !== 'free' && (
                  <div className="mt-3">
                    <label className="block font-bold mb-1">
                      {formFunding === 'part_funded' ? 'Learner pays (€) — after funding' : 'Course price (€)'}
                    </label>
                    <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="e.g. 150" value={formPrice} onChange={(e) => setFormPrice(e.target.value)} className={inputCls} required />
                    {formFunding === 'part_funded' && (
                      <p className={`mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Shown as “Part-funded — you pay €{formPrice || '…'}”.</p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold mb-1">Description & requirements</label>
                <textarea rows={4} placeholder="Course content, qualification awarded, entry requirements, who it suits..." value={formDesc} onChange={(e) => setFormDesc(e.target.value)} className={inputCls} required />
              </div>

              <label className="flex items-center space-x-2 cursor-pointer min-h-[44px]">
                <input type="checkbox" checked={formIsOnline} onChange={(e) => setFormIsOnline(e.target.checked)} className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500" />
                <span className="font-bold">Online course</span>
              </label>

              {!formIsOnline && (
                <div className="space-y-1">
                  <label className="block font-bold">Town / campus</label>
                  <LocationAutocomplete currentLocation={formLocation} onLocationSelect={(loc) => setFormLocation(loc)} />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Start date</label>
                  <input type="date" value={formStartDate} onChange={(e) => setFormStartDate(e.target.value)} className={inputCls} required />
                </div>
                <div>
                  <label className="block font-bold mb-1">Enrolment / info link (optional)</label>
                  <input type="url" placeholder="https://provider.ie/course" value={formEnrolUrl} onChange={(e) => setFormEnrolUrl(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block font-bold mb-1">Contact email (optional)</label>
                  <input type="email" value={formContactEmail} onChange={(e) => setFormContactEmail(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block font-bold mb-1">Contact phone (optional)</label>
                  <input type="tel" value={formContactPhone} onChange={(e) => setFormContactPhone(e.target.value)} className={inputCls} />
                </div>
              </div>

              <div className={`flex items-center justify-end space-x-2 pt-3 border-t ${isDark ? 'border-slate-700/40' : 'border-slate-200'}`}>
                <button type="button" onClick={() => setShowPostModal(false)} className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-amber-500 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="min-h-[44px] bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs transition cursor-pointer shadow-md">
                  {saving ? 'Saving…' : editingCourse ? 'Save changes' : 'Publish course'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Provider subscription paywall */}
      {showPaywall && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`border rounded-3xl max-w-lg w-full p-6 shadow-2xl relative space-y-4 ${isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
            <div className={`flex items-center justify-between pb-3 border-b ${isDark ? 'border-slate-700/40' : 'border-slate-200'}`}>
              <h3 className="text-base font-black flex items-center space-x-2">
                <BookOpen className="w-5 h-5 text-amber-500" />
                <span>Provider subscription needed</span>
              </h3>
              <button onClick={() => setShowPaywall(false)} aria-label="Close" className="text-slate-400 hover:text-amber-500 p-2 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              Listing and editing courses needs an active training-provider subscription — no provider type is free.
              State agencies, ETBs and technological universities/colleges pay a reduced rate; private providers pay the full rate.
              Prices include VAT where applicable and renew monthly until cancelled.
              {currentUser.providerStatus === 'pending_verification' && ' Your provider identity is verification pending — state/ETB/TU names are verified manually before any verified badge is shown.'}
            </p>
            {(Object.keys(PROVIDER_PLANS) as Array<keyof typeof PROVIDER_PLANS>).map((planId) => {
              const plan = PROVIDER_PLANS[planId];
              const offering = offerings.get(planId);
              const price = offering?.priceEuros ?? plan.priceEuros;
              const recommended = providerPlanForCategory(currentUser.trainingProviderCategory) === planId;
              return (
                <PlanCard key={planId} isDark={isDark}
                  name={offering?.name || plan.name}
                  badge={recommended ? 'for your provider type' : undefined}
                  tagline={offering?.tagline || ''}
                  description={offering?.description || plan.blurb}
                  benefits={offering?.benefits || []}
                  priceText={formatMoney(pack, price)}
                  priceSuffix="/ month"
                  actionLabel={`Subscribe via Stripe (${formatMoney(pack, price)}/mo)`}
                  onAction={() => startProviderCheckout(planId)}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Course Detail Modal */}
      {selectedCourseDetail && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`border rounded-3xl max-w-lg w-full p-6 shadow-2xl relative max-h-[92vh] overflow-y-auto space-y-4 ${isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
            <div className={`flex items-center justify-between pb-3 border-b ${isDark ? 'border-slate-700/40' : 'border-slate-200'}`}>
              <div className="flex items-center space-x-3 min-w-0">
                {selectedCourseDetail.providerAvatar ? (
                  <img src={selectedCourseDetail.providerAvatar} alt="" className="w-10 h-10 rounded-xl object-cover border border-slate-700 shrink-0" />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-500 font-black text-xs flex items-center justify-center shrink-0" aria-hidden>
                    {initialsFor(selectedCourseDetail.providerName) || 'TP'}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-amber-500 break-words">{selectedCourseDetail.providerName}</div>
                  <div className="text-[10px] text-slate-400">{selectedCourseDetail.providerType}</div>
                </div>
              </div>
              <button onClick={() => setSelectedCourseDetail(null)} aria-label="Close" className="text-slate-400 hover:text-amber-500 p-2 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-md border uppercase tracking-wider ${isDark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                  {LEGACY_CATEGORY_MAP[selectedCourseDetail.category] ?? selectedCourseDetail.category}
                </span>
                {fundingBadge(selectedCourseDetail)}
              </div>
              <h2 className="text-lg font-black tracking-tight">{selectedCourseDetail.title}</h2>
              <p className={`text-xs leading-relaxed whitespace-pre-wrap ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                {selectedCourseDetail.description}
              </p>

              <div className={`p-4 rounded-2xl border space-y-2 text-xs ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex justify-between gap-3"><span className="text-slate-400">Funding:</span><span className="font-bold text-right">{priceLabel(selectedCourseDetail)}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-400">Duration:</span><span className="font-bold text-right">{selectedCourseDetail.durationText}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-400">Start date:</span><span className="font-bold text-right">{selectedCourseDetail.startDate}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-400">Location:</span><span className="font-bold text-right">{selectedCourseDetail.isOnline ? 'Online' : formatLocation(pack, selectedCourseDetail.location)}</span></div>
              </div>

              {(selectedCourseDetail.contactEmail || selectedCourseDetail.contactPhone) && (
                <div className={`p-4 rounded-2xl border space-y-2 text-xs ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="font-bold text-amber-500 mb-1">Contact provider</div>
                  {selectedCourseDetail.contactEmail && (
                    <div className="flex items-center space-x-2 break-all">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <a href={`mailto:${selectedCourseDetail.contactEmail}`} className="text-amber-500 hover:underline">{selectedCourseDetail.contactEmail}</a>
                    </div>
                  )}
                  {selectedCourseDetail.contactPhone && (
                    <div className="flex items-center space-x-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{selectedCourseDetail.contactPhone}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {isCourseOwner(selectedCourseDetail) ? (
              <div className="flex gap-2">
                <button onClick={() => openEdit(selectedCourseDetail)} className="flex-1 min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3 rounded-xl text-xs cursor-pointer flex items-center justify-center space-x-2">
                  <Pencil className="w-4 h-4" /><span>Edit course</span>
                </button>
                <button onClick={() => handleDeleteCourse(selectedCourseDetail)} disabled={deletingId === selectedCourseDetail.id} className="min-h-[44px] px-4 text-xs text-red-500 font-bold rounded-xl border border-red-500/30 bg-red-500/10 cursor-pointer flex items-center space-x-1 disabled:opacity-50">
                  <Trash2 className="w-4 h-4" /><span>{deletingId === selectedCourseDetail.id ? 'Removing…' : confirmingDeleteId === selectedCourseDetail.id ? 'Tap again to confirm' : 'Remove'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {selectedCourseDetail.applicationUrl && (
                  <a href={selectedCourseDetail.applicationUrl} target="_blank" rel="noopener noreferrer" className="w-full min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3 rounded-xl text-xs transition cursor-pointer shadow-md flex items-center justify-center space-x-2">
                    <span>Enrol with provider</span><ExternalLink className="w-4 h-4" />
                  </a>
                )}
                {onMessageProvider && (
                  <button onClick={() => onMessageProvider(selectedCourseDetail)} className={`w-full min-h-[44px] font-black py-3 rounded-xl text-xs transition cursor-pointer flex items-center justify-center space-x-2 border ${selectedCourseDetail.applicationUrl ? (isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-100 border-slate-300 text-slate-800') : 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-500 shadow-md'}`}>
                    <MessageCircle className="w-4 h-4" /><span>Message provider</span>
                  </button>
                )}
                <p className={`text-[11px] text-center ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Enrolment and payment are with the provider, not through Crafted.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
