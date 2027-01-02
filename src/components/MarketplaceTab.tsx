import React, { useState, useEffect } from 'react';
import {
  Search,
  Plus,
  Sparkles,
  MapPin,
  Tag,
  MessageCircle,
  X,
  CheckCircle,
  SlidersHorizontal,
  Flame,
  ShieldCheck,
  Zap,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Camera,
  Wrench,
  Drill,
  Truck,
  Package,
  HardHat,
  Forklift,
} from 'lucide-react';
import { MarketplaceItem, UserProfile, GeoLocation, CLASSIFIEDS_TIERS } from '../types';
import { APP_CONFIG } from '../config/appConfig';
import { storageService } from '../services/storage';
import { uploadImageFile } from '../services/mediaUpload';
import { appendPage, DEFAULT_PAGE_SIZE } from '../utils/pagination';
import { LoadMoreButton } from './LoadMoreButton';
import { supabaseService } from '../services/supabaseService';
import { calculateHaversineDistanceKm } from '../utils/calculations';
import { useTheme } from '../context/ThemeContext';
import { EmptyState } from './EmptyState';
import { useCountryPack } from '../context/CountryContext';
import { formatMoney, formatDistance, formatLocation } from '../config/countries';
import { PickerSheet, PickerField, flatPickerGroup } from './PickerSheet';
import { dedupePreferServer } from '../utils/dedupe';
import { fetchOfferings, applyOfferings, type Offering } from '../services/pricingService';
import { SortSelect, usePersistentSort } from './SortSelect';
import { sortItems, ts } from '../utils/sorting';

interface MarketplaceTabProps {
  currentUser: UserProfile;
  currentLocation: GeoLocation;
  onOpenChatWithItem: (conversationId: string) => void;
  onOpenUserProfile: (user: UserProfile) => void;
  onTriggerStripeCheckout: (item: { title: string; priceEuros: number; type: 'boost' | 'subscription' | 'job'; itemId?: string; productId?: string }) => void;
}

const GENERIC_STOCK='https://images.unsplash.com/photo-1581244277943-fe4a9c777189?auto=format&fit=crop&w=600&q=80';
const realImages=(item:{images?:string[]})=> (item.images||[]).filter(u=>u&&u!==GENERIC_STOCK);
const CATEGORY_ICONS:Record<string,any>={Tools:Wrench,'Power Tools':Drill,'Vans & Vehicles':Truck,Materials:Package,'Safety Gear':HardHat,'Plant & Machinery':Forklift};
export function CategoryPlaceholder({category}:{category:string}){
 const Icon=CATEGORY_ICONS[category]||Tag;
 return <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-100 to-amber-50 dark:from-slate-800 dark:to-slate-900 text-slate-500 dark:text-slate-400" role="img" aria-label={`${category} listing, no photo added`}>
  <span className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-center text-amber-600 dark:text-amber-400"><Icon className="w-7 h-7" strokeWidth={1.75}/></span>
  <span className="text-xs font-black uppercase tracking-wider">{category}</span>
  <span className="text-[11px] font-semibold">No photo added</span></div>;
}
const CATEGORIES = [
  'All',
  'Tools',
  'Power Tools',
  'Vans & Vehicles',
  'Materials',
  'Safety Gear',
  'Plant & Machinery',
];

export const MarketplaceTab: React.FC<MarketplaceTabProps> = ({
  currentUser,
  currentLocation,
  onOpenChatWithItem,
  onOpenUserProfile,
  onTriggerStripeCheckout,
}) => {
  const pack = useCountryPack();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [items, setItems] = useState<MarketplaceItem[]>(storageService.getMarketplaceItems({ limit: DEFAULT_PAGE_SIZE, offset: 0 }));
  const [offerings, setOfferings] = useState<Map<string, Offering>>(new Map());
  useEffect(() => { let m = true; fetchOfferings().then((o) => { if (m) setOfferings(o); }); return () => { m = false; }; }, []);
  const classifiedTiers = applyOfferings(CLASSIFIEDS_TIERS, offerings);
  const [hasMoreItems, setHasMoreItems] = useState(false);
  const [isLoadingMoreItems, setIsLoadingMoreItems] = useState(false);
  const [offlineStatus, setOfflineStatus] = useState(storageService.getCachedMarketplaceWithStatus());
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState<number | ''>('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [selectedItemDetail, setSelectedItemDetail] = useState<MarketplaceItem | null>(null);
  const [detailImageIndex, setDetailImageIndex] = useState(0);
  const openDetail = (item: MarketplaceItem) => { setDetailImageIndex(0); setSelectedItemDetail(item); };
  const [editingItem, setEditingItem] = useState<MarketplaceItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [sort,setSort]=usePersistentSort('classifieds');

  // New item form state
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formPrice, setFormPrice] = useState<number>(150);
  const [formCategory, setFormCategory] = useState<MarketplaceItem['category']>('Power Tools');
  const [formCondition, setFormCondition] = useState<MarketplaceItem['condition']>('Good Working Order');
  const [formImages, setFormImages] = useState<string[]>([]);
  const [formTierIndex, setFormTierIndex] = useState<number>(0); // tier indexes 0/1/2 (amounts from server catalogue)
  const [isCompressing, setIsCompressing] = useState<boolean>(false);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [touchStartY, setTouchStartY] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);

  const refreshItems = () => {
    storageService.updateSyncTimestamp();
    const status = storageService.getCachedMarketplaceWithStatus();
    const firstPage = status.items.slice(0, DEFAULT_PAGE_SIZE);
    setItems(firstPage);
    setHasMoreItems(firstPage.length >= DEFAULT_PAGE_SIZE);
    setOfflineStatus(status);
  };

  const loadMoreItems = async () => {
    if (isLoadingMoreItems || !hasMoreItems) return;
    setIsLoadingMoreItems(true);
    try {
      const page = await supabaseService.getMarketplaceItemsPage({ limit: DEFAULT_PAGE_SIZE, offset: items.length });
      setItems((prev) => appendPage(prev, page.items));
      setHasMoreItems(page.hasMore);
    } catch (e) {
      console.error('Failed to load more marketplace items:', e);
    } finally {
      setIsLoadingMoreItems(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    supabaseService
      .getMarketplaceItemsPage({ limit: DEFAULT_PAGE_SIZE, offset: 0 })
      .then((page) => {
        if (isMounted && page) {
          setItems(page.items);
          setHasMoreItems(page.hasMore);
        }
      })
      .catch((err) => {
        console.warn('Initial marketplace fetch failed:', err);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const handlePullToRefresh = async () => {
    setIsRefreshing(true);
    try {
      await storageService.syncWithSupabase();
      refreshItems();
    } catch (e) {
      console.error(e);
      refreshItems();
    } finally {
      setIsRefreshing(false);
      setPullDistance(0);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY === 0) {
      setTouchStartY(e.touches[0].clientY);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartY > 0 && window.scrollY === 0) {
      const currentY = e.touches[0].clientY;
      const distance = currentY - touchStartY;
      if (distance > 0 && distance < 150) {
        setPullDistance(distance);
      }
    }
  };

  const handleTouchEnd = () => {
    if (pullDistance > 60 && !isRefreshing) {
      handlePullToRefresh();
    } else {
      setPullDistance(0);
    }
    setTouchStartY(0);
  };

  // Dedupe local temp-id copies vs synced server copies of the same
  // listing (created locally first, then inserted): keep the server-id /
  // draft copy so a pre-payment listing never shows twice.
  const dedupedItems = dedupePreferServer(items);

  const filteredItemsRaw = dedupedItems.filter((item) => {
    if (item.status === 'draft' && item.sellerId !== currentUser.id) return false;
    if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
    if (maxPrice !== '' && item.price > Number(maxPrice)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = item.title.toLowerCase().includes(q);
      const matchDesc = item.description.toLowerCase().includes(q);
      const matchLoc = item.location.town.toLowerCase().includes(q) || item.location.county.toLowerCase().includes(q);
      if (!matchTitle && !matchDesc && !matchLoc) return false;
    }
    return true;
  });

  const filteredItems = [...sortItems(filteredItemsRaw, sort, {date:x=>ts(x.createdAt),distanceKm:x=>calculateHaversineDistanceKm({latitude:currentLocation.latitude,longitude:currentLocation.longitude},{latitude:x.location.latitude,longitude:x.location.longitude}),price:x=>x.price,endsAt:x=>ts(x.boostExpiresAt)||undefined})]
    .sort((a,b)=>Number(Boolean(b.isBoosted))-Number(Boolean(a.isBoosted)));
  const photoLimit = (currentUser.premiumTier === 'master_contractor' || currentUser.businessTier === 'employer_pro' || currentUser.businessTier === 'manufacturer_showcase') ? 10 : 3;
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = ''; // allow re-selecting / adding more in batches
    if (!selected.length) return;
    setIsCompressing(true);
    const failures: string[] = [];
    try {
      let count = formImages.length;
      for (const f of selected) {
        if (count >= photoLimit) { failures.push(`Photo limit reached (${photoLimit}).`); break; }
        try { const { url } = await uploadImageFile(f); count += 1; setFormImages((prev) => [...prev, url].slice(0, photoLimit)); }
        catch (err: any) { failures.push(err?.message || 'A photo failed to upload.'); }
      }
      if (failures.length) alert(failures[0]);
    } finally { setIsCompressing(false); }
  };
  const moveFormImage = (i: number, dir: -1 | 1) => setFormImages((prev) => { const n=[...prev]; const j=i+dir; if (j<0||j>=n.length) return prev; [n[i],n[j]]=[n[j],n[i]]; return n; });

  const openCreateModal = () => {
    setEditingItem(null);
    setFormTitle('');
    setFormDesc('');
    setFormPrice(150);
    setFormCategory('Power Tools');
    setFormCondition('Good Working Order');
    setFormImages([]);
    setFormTierIndex(0);
    setShowCreateModal(true);
  };

  const openEditModal = (item: MarketplaceItem) => {
    setEditingItem(item);
    setSelectedItemDetail(null);
    setFormTitle(item.title);
    setFormDesc(item.description);
    setFormPrice(item.price);
    setFormCategory(item.category);
    setFormCondition(item.condition);
    setFormImages(realImages(item));
    setShowCreateModal(true);
  };

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formDesc.trim() || formPrice <= 0) return;

    if (editingItem) {
      // Edit only: placement tier/status/boost/expiry are untouched and
      // no payment is triggered.
      setIsSaving(true);
      try {
        await supabaseService.editMarketplaceItem(editingItem.id, {
          title: formTitle.trim(),
          description: formDesc.trim(),
          price: formPrice,
          category: formCategory,
          condition: formCondition,
          images: formImages,
        });
        setItems((prev) => prev.map((i) => (i.id === editingItem.id
          ? { ...i, title: formTitle.trim(), description: formDesc.trim(), price: formPrice, category: formCategory, condition: formCondition, images: formImages }
          : i)));
        setEditingItem(null);
        setShowCreateModal(false);
        // Keep mapped state: refreshItems() reads the local cache, which
        // may not contain this server item, making it vanish until reload.
      } catch (err: any) {
        console.error('Failed to edit marketplace item:', err);
        alert(`Could not save changes: ${err.message || 'Please check connection'}`);
      } finally {
        setIsSaving(false);
      }
      return;
    }

    const chosenTier = CLASSIFIEDS_TIERS[formTierIndex];
    const isBoosted = formTierIndex > 0;

    try {
      const newItem = await supabaseService.createMarketplaceItem({
        sellerId: currentUser.id,
        sellerName: currentUser.name,
        sellerAvatar: currentUser.avatar,
        sellerTrade: currentUser.trade,
        sellerPhone: currentUser.phone,
        title: formTitle.trim(),
        description: formDesc.trim(),
        price: formPrice,
        category: formCategory,
        condition: formCondition,
        location: currentLocation,
        images: formImages, // photo optional — category placeholder shown when empty
        tier: APP_CONFIG.IS_DEMO && formTierIndex === 2 ? 'premium' : APP_CONFIG.IS_DEMO && formTierIndex === 1 ? 'boosted' : 'standard',
        isBoosted: APP_CONFIG.IS_DEMO && isBoosted, // live: boost applied by Stripe webhook after payment
        boostExpiresAt: APP_CONFIG.IS_DEMO && isBoosted
          ? new Date(Date.now() + (formTierIndex === 2 ? 14 : 7) * 86400000).toISOString()
          : undefined,
        isSold: false,
      });

      // Trigger Stripe SaaS checkout for the selected tier ({formatMoney(pack, 0.99)} / {formatMoney(pack, 2.99)} / {formatMoney(pack, 4.99)})
      onTriggerStripeCheckout({
        title: `${chosenTier.name} for "${newItem.title}"`,
        priceEuros: chosenTier.priceEuros,
        type: 'boost',
        itemId: newItem.id,
        productId: chosenTier.id,
      });

      setFormTitle('');
      setFormDesc('');
      setFormImages([]);
      setFormTierIndex(0);
      setShowCreateModal(false);
      refreshItems();
    } catch (err: any) {
      console.error('Failed to create marketplace item:', err);
      alert(`Could not create classified listing in database: ${err.message || 'Please check connection'}`);
    }
  };

  const handleMessageSeller = (item: MarketplaceItem) => {
    const convId = storageService.startOrOpenConversationWithSeller(item);
    onOpenChatWithItem(convId);
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="pb-16 max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-4 relative"
    >
      {(pullDistance > 10 || isRefreshing) && (
        <div className="flex items-center justify-center py-2 text-xs text-amber-500 font-bold transition-all">
          <div className="animate-spin mr-1.5">⚡</div>
          <span>{isRefreshing ? 'Syncing latest classifieds from database...' : pullDistance > 60 ? 'Release to refresh items' : 'Pull down to refresh'}</span>
        </div>
      )}
      {/* Top Banner */}
      <div className={`rounded-2xl p-3 sm:p-5 border relative overflow-hidden shadow-sm ${
        isDark ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 border-slate-800' : 'bg-gradient-to-r from-slate-900 via-slate-900 to-amber-900 text-white border-slate-800'
      }`}>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-10 hidden sm:block">
          <Tag className="w-48 h-48 text-amber-500" />
        </div>
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="hidden sm:inline-flex items-center space-x-2 bg-amber-500/20 text-amber-400 border border-amber-500/30 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Gear & Tool Marketplace</span>
          </div>
          <h1 className="text-lg sm:text-2xl font-black tracking-tight text-white">
            Trades Classifieds
          </h1>
          <p className="hidden sm:block text-sm text-slate-300 leading-relaxed">
            Tools, vans, copper, and plant machinery from tradespeople.
          </p>

          <div className="pt-1">
            <button
              onClick={openCreateModal}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-xl text-xs transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-lg w-full sm:w-auto min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>Post Gear for Sale</span>
            </button>
          </div>
        </div>
      </div>

      {/* Search & Filter Card */}
      <div className={`rounded-2xl p-4 border space-y-3 shadow-sm ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
        {/* Search input and price filter */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="sm:col-span-2 relative">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
            <input
              type="text"
              placeholder="Search Makita, Rothenberger, Fluke, Transit vans, generators..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl text-xs border focus:outline-none focus:border-amber-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
              }`}
            />
          </div>

          <div className="relative">
            <span className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'} absolute left-3 top-1/2 -translate-y-1/2`}>
              Max {pack.currency.symbol}
            </span>
            <input
              type="number"
              placeholder="Max Price"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value === '' ? '' : Number(e.target.value))}
              className={`w-full min-h-[44px] pl-16 pr-3 py-2 rounded-xl text-xs border focus:outline-none focus:border-amber-500 ${
                isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
              }`}
            />
          </div>
        </div>

        {/* Category picker (pop-up list instead of a cramped pill row) */}
        <div className="flex items-center gap-2">
          <PickerField
            className="flex-1"
            ariaLabel="Filter classifieds by category"
            valueLabel={selectedCategory === 'All' ? 'All categories' : selectedCategory}
            onClick={() => setShowCategoryPicker(true)}
          />
          {selectedCategory !== 'All' && (
            <button type="button" onClick={() => setSelectedCategory('All')} className="min-h-[44px] px-2 text-xs font-bold text-amber-500 cursor-pointer shrink-0">
              Clear
            </button>
          )}
          <SortSelect value={sort} onChange={setSort} isDark={isDark} options={['newest','nearest','price_asc','price_desc','ending_soon']} />
        </div>
        <span className="c-result-count">{filteredItems.length} listing{filteredItems.length === 1 ? '' : 's'}</span>
        <PickerSheet
          open={showCategoryPicker}
          onClose={() => setShowCategoryPicker(false)}
          title="Category"
          groups={flatPickerGroup(CATEGORIES.map((c) => (c === 'All' ? 'All categories' : c)))}
          selected={[selectedCategory === 'All' ? 'All categories' : selectedCategory]}
          onApply={(v) => setSelectedCategory(v[0] === 'All categories' ? 'All' : (v[0] ?? 'All'))}
        />
      </div>

      {/* 2-Column Masonry Grid */}
      {filteredItems.length === 0 ? (
        <EmptyState
          title={dedupedItems.length === 0 ? 'No tools listed yet' : 'No classifieds match your criteria'}
          description={dedupedItems.length === 0
            ? 'Got a spare drill, ladder or van gear gathering dust? List the first item — local trades are the best buyers.'
            : 'Try clearing the price cap or category to see more gear near you.'}
          actionLabel="List a tool"
          onAction={openCreateModal}
          secondaryLabel="Clear filters"
          onSecondary={() => { setSelectedCategory('All'); setSearchQuery(''); setMaxPrice(''); }}
          inviteUser={currentUser}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const distanceKm = calculateHaversineDistanceKm(
              { latitude: currentLocation.latitude, longitude: currentLocation.longitude },
              { latitude: item.location.latitude, longitude: item.location.longitude }
            );
            const isMyItem = item.sellerId === currentUser.id;

            return (
              <div
                key={item.id}
                className={`${isDark ? 'bg-slate-900' : 'bg-white'} border rounded-2xl overflow-hidden shadow-sm flex flex-col transition hover:border-slate-500 ${
                  item.isBoosted
                    ? 'border-amber-500 ring-1 ring-amber-500/40'
                    : isDark ? 'border-slate-800' : 'border-slate-200'
                }`}
              >
                {/* Image Container with Badges */}
                <button
                  type="button"
                  onClick={() => openDetail(item)}
                  aria-label={`View details for ${item.title}`}
                  className="relative aspect-video bg-black/60 overflow-hidden block w-full text-left cursor-pointer"
                >
                  {realImages(item)[0]
                    ? <img src={realImages(item)[0]} alt={item.title} className="w-full h-full object-cover hover:scale-105 transition duration-300" loading="lazy" />
                    : <CategoryPlaceholder category={item.category} />}

                  {/* Boosted Gold Badge */}
                  {item.isBoosted && (
                    <div className="absolute top-2.5 left-2.5 max-w-[calc(100%-4rem)] bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full flex items-center space-x-1 shadow-md">
                      <Sparkles className="w-3 h-3 fill-slate-950" />
                      <span>BOOSTED — PINNED{item.boostExpiresAt ? ` UNTIL ${new Date(item.boostExpiresAt).toLocaleDateString()}` : ''}</span>
                    </div>
                  )}

                  {/* Condition badge */}
                  <span className="absolute bottom-2.5 left-2.5 bg-slate-900/80 backdrop-blur-sm text-slate-200 text-[10px] font-semibold px-2 py-0.5 rounded border border-slate-700/60">
                    {item.condition}
                  </span>

                  {realImages(item).length > 1 && (<span className="absolute top-2.5 right-2.5 bg-slate-950/85 text-white text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-1"><Camera className="w-3 h-3" />{realImages(item).length}</span>)}
                  {/* Price Tag */}
                  <div className="absolute bottom-2.5 right-2.5 bg-slate-950/90 text-amber-400 font-black text-sm px-2.5 py-1 rounded-lg border border-amber-500/40 shadow-lg">
                    {formatMoney(pack, item.price, { decimals: 0 })}
                  </div>
                </button>

                {/* Content */}
                <div className="p-3.5 flex-1 flex flex-col justify-between">
                  <div>
                    <button
                      type="button"
                      onClick={() => openDetail(item)}
                      className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'} text-sm line-clamp-1 mb-1 text-left cursor-pointer hover:text-amber-500`}
                    >
                      {item.title}
                    </button>
                    {item.status === 'draft' && (
                      <span className="inline-block text-[10px] bg-red-500/15 text-red-500 border border-red-500/40 px-2 py-0.5 rounded-full font-black uppercase mb-1.5">
                        Draft — payment pending, not public
                      </span>
                    )}
                    <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'} line-clamp-2 leading-relaxed mb-2.5`}>
                      {item.description}
                    </p>
                  </div>

                  <div className={`space-y-2 pt-2 border-t ${isDark ? 'border-slate-800/80' : 'border-slate-100'}`}>
                    {/* Location & Seller info */}
                    <div className={`flex items-center justify-between text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      <span className="flex items-center space-x-1 truncate">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{item.location.town} ({formatDistance(pack, distanceKm)})</span>
                      </span>
                      <button
                        onClick={() => {
                          const sellerUser = storageService.getUserById(item.sellerId);
                          if (sellerUser) onOpenUserProfile(sellerUser);
                        }}
                        className="text-amber-500 hover:underline font-medium truncate cursor-pointer text-left"
                        title="View Seller Profile"
                      >
                        {item.sellerName}
                      </button>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center space-x-2 pt-1">
                      {isMyItem ? (
                        <>
                          {item.status === 'draft' && (
                            <button
                              onClick={() => onTriggerStripeCheckout({
                                title: `Standard Classified for "${item.title}"`,
                                priceEuros: 0.99,
                                type: 'boost',
                                itemId: item.id,
                                productId: 'class_tier_1',
                              })}
                              className="flex-1 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black py-1.5 rounded-xl transition cursor-pointer"
                            >
                              Complete payment to publish
                            </button>
                          )}
                          {item.status !== 'draft' && item.isBoosted && (
                            <span className="flex-1 text-center text-amber-500 border border-amber-500/40 bg-amber-500/10 text-xs font-bold py-1.5 rounded-xl min-h-[44px] flex items-center justify-center">
                              Boosted{item.boostExpiresAt ? ` until ${new Date(item.boostExpiresAt).toLocaleDateString()}` : ''}
                            </span>
                          )}
                          {item.status !== 'draft' && !item.isBoosted && (
                            <button
                              onClick={() => {
                                onTriggerStripeCheckout({
                                  title: `7-Day Boost for "${item.title}"`,
                                  priceEuros: 2.99,
                                  type: 'boost',
                                  itemId: item.id,
                                  productId: 'class_tier_2',
                                });
                              }}
                              className="flex-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-500 border border-amber-500/40 text-xs font-bold py-1.5 rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer"
                            >
                              <Flame className="w-3.5 h-3.5 text-amber-500" />
                              <span>Boost ({formatMoney(pack, 2.99)})</span>
                            </button>
                          )}
                          <button
                            onClick={() => openEditModal(item)}
                            className={`${isDark ? 'bg-slate-800 hover:bg-amber-500/20 text-slate-300 border-slate-700' : 'bg-slate-100 hover:bg-amber-100 text-slate-700 border-slate-200'} hover:text-amber-600 text-xs font-bold py-1.5 px-3 rounded-xl border transition flex items-center space-x-1 cursor-pointer min-h-[44px]`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            onClick={() => {
                              storageService.deleteMarketplaceItem(item.id);
                              refreshItems();
                            }}
                            className={`${isDark ? 'bg-slate-800 hover:bg-red-500/20 text-slate-400 border-slate-700' : 'bg-slate-100 hover:bg-red-100 text-slate-600 border-slate-200'} hover:text-red-600 text-xs py-1.5 px-3 rounded-xl border transition`}
                          >
                            Remove
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => handleMessageSeller(item)}
                          className={`w-full ${isDark ? 'bg-slate-800 text-slate-200 border-slate-700' : 'bg-slate-100 text-slate-800 border-slate-200'} hover:bg-amber-500 hover:text-slate-950 border text-xs font-bold py-2 rounded-xl transition flex items-center justify-center space-x-1.5 cursor-pointer`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Message Seller</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <LoadMoreButton hasMore={hasMoreItems} loading={isLoadingMoreItems} onClick={loadMoreItems} label="Load more listings" />


      {/* Modal: Classified detail */}
      {selectedItemDetail && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={selectedItemDetail.title}>
          <div className={`${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'} border rounded-2xl max-w-lg w-full shadow-2xl relative max-h-[90vh] overflow-y-auto`}>
            <div className="relative aspect-video bg-black/60 overflow-hidden rounded-t-2xl">
              {realImages(selectedItemDetail)[detailImageIndex] || realImages(selectedItemDetail)[0]
                ? <img src={realImages(selectedItemDetail)[detailImageIndex] || realImages(selectedItemDetail)[0]} alt={selectedItemDetail.title} className="w-full h-full object-cover" />
                : <CategoryPlaceholder category={selectedItemDetail.category} />}
              <button
                onClick={() => setSelectedItemDetail(null)}
                aria-label="Close listing details"
                className="absolute top-2.5 right-2.5 bg-slate-950/80 text-white p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              {realImages(selectedItemDetail).length > 1 && (<>
                <button aria-label="Previous photo" onClick={() => setDetailImageIndex((i) => (i - 1 + realImages(selectedItemDetail).length) % realImages(selectedItemDetail).length)} className="absolute left-2 top-1/2 -translate-y-1/2 bg-slate-950/80 text-white p-2 rounded-full min-w-[44px] min-h-[44px]"><ChevronLeft className="w-5 h-5 mx-auto" /></button>
                <button aria-label="Next photo" onClick={() => setDetailImageIndex((i) => (i + 1) % realImages(selectedItemDetail).length)} className="absolute right-2 top-1/2 -translate-y-1/2 bg-slate-950/80 text-white p-2 rounded-full min-w-[44px] min-h-[44px]"><ChevronRight className="w-5 h-5 mx-auto" /></button>
                <span className="absolute bottom-2.5 left-2.5 bg-slate-950/85 text-white text-[11px] font-black px-2 py-0.5 rounded-full">{detailImageIndex + 1} / {realImages(selectedItemDetail).length}</span>
              </>)}
              <div className="absolute bottom-2.5 right-2.5 bg-slate-950/90 text-amber-400 font-black text-base px-3 py-1 rounded-lg border border-amber-500/40 shadow-lg">
                {formatMoney(pack, selectedItemDetail.price, { decimals: 0 })}
              </div>
            </div>
            {realImages(selectedItemDetail).length > 1 && (<div className="flex gap-2 px-5 pt-3 overflow-x-auto">{realImages(selectedItemDetail).map((src, i) => (<button key={src+i} onClick={() => setDetailImageIndex(i)} aria-label={`Photo ${i+1}`} className={`shrink-0 rounded-lg overflow-hidden border-2 ${i===detailImageIndex?'border-amber-500':'border-transparent opacity-70'}`}><img src={src} alt="" className="w-16 h-16 object-cover" /></button>))}</div>)}
            <div className="p-5 space-y-3">
              <h3 className={`text-base font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{selectedItemDetail.title}</h3>
              {selectedItemDetail.status === 'draft' && (
                <span className="inline-block text-[10px] bg-red-500/15 text-red-500 border border-red-500/40 px-2 py-0.5 rounded-full font-black uppercase">
                  Draft — payment pending, not public
                </span>
              )}
              <div className={`flex flex-wrap gap-x-3 gap-y-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                <span>{selectedItemDetail.category}</span>
                <span>•</span>
                <span>{selectedItemDetail.condition}</span>
                <span>•</span>
                <span className="flex items-center space-x-1">
                  <MapPin className="w-3 h-3" />
                  <span>{formatLocation(pack, selectedItemDetail.location)}</span>
                </span>
                {selectedItemDetail.createdAt && (<><span>•</span><span>{selectedItemDetail.createdAt}</span></>)}
              </div>
              <p className={`text-sm leading-relaxed whitespace-pre-wrap ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                {selectedItemDetail.description || 'No description provided.'}
              </p>
              <div className={`flex items-center justify-between pt-3 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                <div className="text-xs">
                  <div className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{selectedItemDetail.sellerName}</div>
                  <div className={isDark ? 'text-slate-400' : 'text-slate-500'}>{selectedItemDetail.sellerTrade}</div>
                </div>
                {selectedItemDetail.sellerId === currentUser.id && (
                  <button
                    onClick={() => openEditModal(selectedItemDetail)}
                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black px-4 py-2.5 rounded-xl transition flex items-center space-x-1.5 cursor-pointer min-h-[44px]"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Edit listing</span>
                  </button>
                )}
                {selectedItemDetail.sellerId !== currentUser.id && selectedItemDetail.status !== 'draft' && (
                  <button
                    onClick={() => { const it = selectedItemDetail; setSelectedItemDetail(null); handleMessageSeller(it); }}
                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black px-4 py-2.5 rounded-xl transition flex items-center space-x-1.5 cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Message Seller</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Post New Classified Item */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className={`${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'} border rounded-2xl max-w-lg w-full p-5 shadow-2xl relative max-h-[90vh] overflow-y-auto`}>
            <div className={`flex items-center justify-between pb-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'} mb-4`}>
              <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-slate-900'} flex items-center space-x-2`}>
                <span>{editingItem ? 'Edit your classified' : 'Post Gear or Vehicle on Classifieds'}</span>
              </h3>
              <button
                onClick={() => { setShowCreateModal(false); setEditingItem(null); }}
                aria-label="Close"
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateListing} className="space-y-4">
              <div>
                <label className={`block text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'} mb-1`}>
                  Item Title (Make, Model, Specs)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Milwaukee M18 Fuel Twin Kit with 2x 5Ah Batteries"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className={`w-full ${isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'} border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-400`}
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'} mb-1`}>
                    Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as any)}
                    className={`w-full ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'} border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-400`}
                  >
                    <option value="Tools">Tools</option>
                    <option value="Power Tools">Power Tools</option>
                    <option value="Vans & Vehicles">Vans & Vehicles</option>
                    <option value="Materials">Materials</option>
                    <option value="Plant & Machinery">Plant & Machinery</option>
                    <option value="Safety Gear">Safety Gear</option>
                  </select>
                </div>

                <div>
                  <label className={`block text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'} mb-1`}>
                    Condition
                  </label>
                  <select
                    value={formCondition}
                    onChange={(e) => setFormCondition(e.target.value as any)}
                    className={`w-full ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'} border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-400`}
                  >
                    <option value="Brand New">Brand New</option>
                    <option value="Like New">Like New</option>
                    <option value="Good Working Order">Good Working Order</option>
                    <option value="Needs Service">Needs Service</option>
                  </select>
                </div>
              </div>

              <div>
                <label className={`block text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'} mb-1`}>
                  Price ({pack.currency.code} {pack.currency.symbol})
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={formPrice}
                  onChange={(e) => setFormPrice(Number(e.target.value))}
                  className={`w-full ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'} border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-400`}
                  required
                />
              </div>

              <div>
                <label className={`block text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'} mb-1`}>
                  Description & Specs
                </label>
                <textarea
                  rows={3}
                  placeholder="Specify age, accessories, calibration dates, receipts, or inspection availability..."
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className={`w-full ${isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-400' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'} border rounded-xl p-3 text-xs focus:outline-none focus:border-amber-400 leading-relaxed`}
                  required
                />
              </div>

              {/* Photo Upload with Compression */}
              <div className={`border border-dashed ${isDark ? 'border-slate-700 bg-slate-800/40' : 'border-slate-300 bg-slate-50'} rounded-xl p-3 text-center`}>
                <input
                  type="file"
                  id="marketplace-photo"
                  accept="image/*"
                  onChange={handleImageUpload} multiple
                  className="sr-only absolute w-px h-px opacity-0"
                />
                <input type="file" id="marketplace-camera" accept="image/*" capture="environment"
                  onChange={handleImageUpload} className="sr-only absolute w-px h-px opacity-0" />
                <label htmlFor="marketplace-camera" className="cursor-pointer text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center justify-center gap-1.5 mb-1 min-h-[44px]"><Camera className="w-4 h-4"/> Take photo</label>
                <label
                  htmlFor="marketplace-photo"
                  className="cursor-pointer text-xs text-slate-500 hover:text-slate-700 dark:hover:text-white flex flex-col items-center justify-center space-y-1"
                >
                  <span className="font-semibold text-amber-600 dark:text-amber-400">Add photos (optional, up to {photoLimit})</span>
                  <span className="text-[11px] font-semibold">Listings with photos sell faster — but you can post without one.</span>
                  <span className="text-[10px] text-slate-400">
                    Automatically compressed client-side
                  </span>
                </label>
                {isCompressing && (
                  <p className="text-xs text-amber-500 mt-1">Compressing image...</p>
                )}
                <p className="text-[11px] text-slate-400 mt-1">{formImages.length} / {photoLimit} photos{formImages.length ? ' — first photo is the cover' : ''}</p>
                {formImages.length > 0 && (
                  <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                    {formImages.map((src, i) => (
                      <div key={src+i} className="relative shrink-0">
                        <img src={src} alt={`Photo ${i+1}`} className="w-24 h-24 object-cover rounded-lg border border-slate-300 dark:border-slate-700" />
                        {i===0 && <span className="absolute top-1 left-1 bg-amber-500 text-slate-950 text-[9px] font-black px-1.5 py-0.5 rounded">COVER</span>}
                        <button type="button" aria-label={`Remove photo ${i+1}`} onClick={() => setFormImages((prev)=>prev.filter((_,j)=>j!==i))} className="absolute top-1 right-1 bg-slate-950/85 text-white rounded-full p-1 min-w-[28px] min-h-[28px]"><X className="w-3.5 h-3.5 mx-auto" /></button>
                        <div className="flex justify-between mt-1">
                          <button type="button" aria-label="Move photo left" disabled={i===0} onClick={()=>moveFormImage(i,-1)} className="text-slate-400 disabled:opacity-30 px-2 py-1"><ChevronLeft className="w-4 h-4" /></button>
                          <button type="button" aria-label="Move photo right" disabled={i===formImages.length-1} onClick={()=>moveFormImage(i,1)} className="text-slate-400 disabled:opacity-30 px-2 py-1"><ChevronRight className="w-4 h-4" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3 TIERS of Pricing starting at {formatMoney(pack, 0.99)} */}
              {!editingItem && (
              <div className="pt-2">
                <label className="block text-xs font-bold text-amber-500 mb-1.5 uppercase tracking-wider">
                  Select Classified Placement Tier (From {formatMoney(pack, 0.99)})
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {classifiedTiers.map((tier, idx) => {
                    const isSelected = formTierIndex === idx;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => setFormTierIndex(idx)}
                        className={`text-left p-2.5 rounded-xl border transition cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? 'bg-amber-500/20 border-amber-500 ring-1 ring-amber-500'
                            : isDark
                            ? 'bg-slate-800/70 hover:bg-slate-800 border-slate-700 text-slate-300'
                            : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className={`font-bold text-xs ${isDark ? 'text-white' : 'text-slate-900'}`}>{tier.name}</span>
                            {tier.isPopular && (
                              <span className="bg-amber-500 text-slate-950 font-black text-[9px] px-1.5 py-0.2 rounded">
                                POPULAR
                              </span>
                            )}
                          </div>
                          <div className="text-base font-black text-amber-500 font-mono mt-1">
                            {formatMoney(pack, tier.priceEuros)}
                          </div>
                          <div className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{tier.durationText}</div>
                        </div>
                        <ul className={`text-[10px] ${isDark ? 'text-slate-300' : 'text-slate-600'} mt-2 space-y-0.5`}>
                          {tier.features.slice(0, 2).map((f, i) => (
                            <li key={i}>• {f}</li>
                          ))}
                        </ul>
                      </button>
                    );
                  })}
                </div>
              </div>
              )}
              {editingItem && (
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Editing is free — your placement, boost and expiry stay exactly as they are.
                </p>
              )}

              <div className={`flex items-center justify-end space-x-2 pt-2 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                <button
                  type="button"
                  onClick={() => { setShowCreateModal(false); setEditingItem(null); }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-white min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!formTitle.trim() || !formDesc.trim() || formPrice <= 0 || isCompressing || isSaving}
                  className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs transition cursor-pointer shadow-md min-h-[44px]"
                >
                  {editingItem ? (isSaving ? 'Saving…' : 'Save changes') : `Proceed & Pay ${formatMoney(pack, classifiedTiers[formTierIndex].priceEuros)}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
