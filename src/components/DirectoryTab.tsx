import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck, MapPin, MessageSquare, Search, Star } from 'lucide-react';
import { supabaseService } from '../services/supabaseService';
import { supabase } from '../services/supabaseClient';
import { useTheme } from '../context/ThemeContext';
import type { GeoLocation, UserProfile } from '../types';
import { TRADE_STATUSES } from '../types';

const input = 'c-input px-3 py-2.5 text-sm min-h-[44px]';
const btn2 = 'c-btn-secondary px-3 py-2 min-h-[44px] text-sm';
const card = 'c-card p-4 space-y-2';

const haversineKm = (a: GeoLocation, b: GeoLocation) => {
  if (!a?.latitude || !b?.latitude) return null;
  const R = 6371; const dLat = (b.latitude - a.latitude) * Math.PI / 180;
  const dLon = (b.longitude - a.longitude) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a.latitude * Math.PI / 180) * Math.cos(b.latitude * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const STATUS_LABEL: Record<string, string> = {
  apprentice: 'Apprentice', qualified_tradesperson: 'Qualified tradesperson',
  experienced_tradesperson: 'Experienced tradesperson', self_taught_handyman: 'Self-taught / handyman',
  labourer_general_operative: 'Labourer / general operative', retired_tradesperson: 'Retired tradesperson',
  employer_business: 'Employer / business',
};
const AVAIL_LABEL: Record<string, string> = {
  available_now: 'Available now', available_soon: 'Available soon',
  booked_out: 'Booked out', not_specified: 'Availability not specified',
};

interface Props {
  currentUser: UserProfile;
  currentLocation: GeoLocation;
  onOpenUserProfile: (u: UserProfile) => void;
  onMessage: (u: UserProfile) => void;
}

/** Public Find a Tradesperson directory. */
export const DirectoryTab: React.FC<Props> = ({ currentUser, currentLocation, onOpenUserProfile, onMessage }) => {
  const { isDark } = useTheme();
  const [people, setPeople] = useState<UserProfile[]>([]);
  const [ratings, setRatings] = useState<Record<string, { avg: number; count: number }>>({});
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [query, setQuery] = useState('');
  const [trade, setTrade] = useState('All');
  const [town, setTown] = useState('');
  const [maxKm, setMaxKm] = useState('any');
  const [minRating, setMinRating] = useState('0');
  const [availability, setAvailability] = useState('all');
  const [status, setStatus] = useState('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [sort, setSort] = useState<'distance' | 'rating' | 'experience'>('distance');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [page, revRes, savedRes] = await Promise.all([
          supabaseService.searchProfilesPage('', { limit: 200, offset: 0 }),
          supabase.from('tool_reviews').select('owner_id,rating').eq('is_hidden', false).limit(2000),
          supabase.from('saved_tradespeople').select('saved_id').eq('owner_id', currentUser.id),
        ]);
        if (cancelled) return;
        setPeople(page.items.filter((p) => p.accountType !== 'homeowner'));
        const agg: Record<string, { sum: number; count: number }> = {};
        (revRes.data || []).forEach((r: any) => {
          agg[r.owner_id] = agg[r.owner_id] || { sum: 0, count: 0 };
          agg[r.owner_id].sum += Number(r.rating) || 0; agg[r.owner_id].count += 1;
        });
        setRatings(Object.fromEntries(Object.entries(agg)
          .map(([id, v]) => [id, { avg: v.sum / v.count, count: v.count }])));
        setSaved(new Set((savedRes.data || []).map((r: any) => r.saved_id)));
      } catch (e: any) { if (!cancelled) setMsg(e.message || 'Could not load directory.'); }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [currentUser.id]);

  const trades = useMemo(() => ['All', ...Array.from(new Set(people.map((p) => p.trade).filter(Boolean))).sort()], [people]);

  const toggleSaved = async (p: UserProfile) => {
    try {
      if (saved.has(p.id)) {
        await supabase.from('saved_tradespeople').delete().eq('owner_id', currentUser.id).eq('saved_id', p.id);
        setSaved((s) => { const n = new Set(s); n.delete(p.id); return n; });
      } else {
        const { error } = await supabase.from('saved_tradespeople')
          .insert({ owner_id: currentUser.id, saved_id: p.id });
        if (error) throw error;
        setSaved((s) => new Set(s).add(p.id));
      }
    } catch (e: any) { setMsg(e.message || 'Could not save.'); }
  };

  const visible = people
    .map((p) => ({ p, km: haversineKm(currentLocation, p.location), rating: ratings[p.id] }))
    .filter(({ p, km, rating }) =>
      (trade === 'All' || p.trade === trade || (p.secondaryTrades || []).includes(trade as any))
      && (!town || `${p.location?.town || ''} ${p.location?.county || ''}`.toLowerCase().includes(town.toLowerCase()))
      && (maxKm === 'any' || (km != null && km <= Number(maxKm)))
      && (Number(minRating) === 0 || (rating && rating.avg >= Number(minRating)))
      && (availability === 'all' || (p.availability || 'not_specified') === availability)
      && (status === 'all' || p.tradeStatus === status)
      && (!savedOnly || saved.has(p.id))
      && (!query || `${p.name} ${p.trade} ${(p.secondaryTrades || []).join(' ')} ${p.headline || ''} ${p.companyName || ''}`
        .toLowerCase().includes(query.toLowerCase())))
    .sort((a, b) => sort === 'rating'
      ? (b.rating?.avg || 0) - (a.rating?.avg || 0) || (b.rating?.count || 0) - (a.rating?.count || 0)
      : sort === 'experience'
        ? (b.p.yearsExperience || 0) - (a.p.yearsExperience || 0)
        : (a.km ?? Infinity) - (b.km ?? Infinity));

  return (
    <div className="w-full max-w-3xl mx-auto px-3 py-4 space-y-4">
      <div>
        <h1 className={`text-xl font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>Find a Tradesperson</h1>
        <p className={`text-sm mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Search by trade and town, check customer reviews, save favourites and message directly.
        </p>
      </div>
      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 c-muted pointer-events-none" />
        <input className={`${input} w-full pl-10`} placeholder="Name, trade, company…"
          value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search tradespeople" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <select className={input} value={trade} onChange={(e) => setTrade(e.target.value)} aria-label="Trade">
          {trades.map((t) => <option key={t}>{t}</option>)}
        </select>
        <input className={input} placeholder="Town / county" value={town}
          onChange={(e) => setTown(e.target.value)} aria-label="Town or county" />
        <select className={input} value={maxKm} onChange={(e) => setMaxKm(e.target.value)} aria-label="Distance">
          <option value="any">Any distance</option><option value="10">Within 10 km</option>
          <option value="25">Within 25 km</option><option value="50">Within 50 km</option>
          <option value="100">Within 100 km</option>
        </select>
        <select className={input} value={minRating} onChange={(e) => setMinRating(e.target.value)} aria-label="Minimum rating">
          <option value="0">Any rating</option><option value="3">3 stars +</option>
          <option value="4">4 stars +</option><option value="4.5">4.5 stars +</option>
        </select>
        <select className={input} value={availability} onChange={(e) => setAvailability(e.target.value)} aria-label="Availability">
          <option value="all">Any availability</option>
          {Object.entries(AVAIL_LABEL).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <select className={input} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">Any status</option>
          {TRADE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select className={input} value={sort} onChange={(e) => setSort(e.target.value as any)} aria-label="Sort by">
          <option value="distance">Nearest first</option>
          <option value="rating">Highest rated</option>
          <option value="experience">Most experienced</option>
        </select>
        <label className="inline-flex items-center gap-2 text-sm font-semibold min-h-[44px]">
          <input type="checkbox" checked={savedOnly} onChange={(e) => setSavedOnly(e.target.checked)} />
          Saved only ({saved.size})
        </label>
      </div>
      {msg && <div className="c-surface-2 rounded-xl px-3 py-2 text-sm">{msg}</div>}
      {loading && <p className="text-sm c-muted">Loading tradespeople…</p>}
      {!loading && visible.length === 0 && (
        <p className="text-sm c-muted">No tradespeople match — widen the distance or clear a filter.</p>
      )}
      <div className="space-y-3">
        {visible.map(({ p, km, rating }) => (
          <div key={p.id} className={card}>
            <div className="flex items-start gap-3">
              {p.avatar
                ? <img src={p.avatar} alt="" className="w-14 h-14 rounded-2xl object-cover shrink-0" />
                : <div className="w-14 h-14 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 font-black flex items-center justify-center shrink-0">
                    {p.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</div>}
              <div className="flex-1 min-w-0">
                <button className="font-black text-left break-words" onClick={() => onOpenUserProfile(p)}>
                  {p.companyName || p.name}
                </button>
                <p className="text-xs c-muted">
                  {p.trade}{(p.secondaryTrades || []).length ? ` · ${p.secondaryTrades!.join(', ')}` : ''}
                  {p.tradeStatus ? ` · ${STATUS_LABEL[p.tradeStatus] || p.tradeStatus}` : ''}
                </p>
                <p className="text-xs c-muted flex items-center gap-1 flex-wrap">
                  <MapPin size={12} /> {p.location?.town}, Co. {p.location?.county}
                  {km != null ? ` · ${km.toFixed(0)} km away` : ''}
                  {p.yearsExperience ? ` · ${p.yearsExperience} yrs experience` : ''}
                  {` · ${AVAIL_LABEL[p.availability || 'not_specified']}`}
                </p>
                {rating
                  ? <p className="text-xs font-bold flex items-center gap-1">
                      <Star size={13} className="text-amber-500 fill-amber-500" />
                      {rating.avg.toFixed(1)} ({rating.count} review{rating.count === 1 ? '' : 's'})
                    </p>
                  : <p className="text-xs c-muted">No reviews yet</p>}
                {p.headline && <p className="text-xs c-muted break-words">{p.headline}</p>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className={btn2} onClick={() => onOpenUserProfile(p)}>View profile & reviews</button>
              {p.id !== currentUser.id && (
                <button className={`${btn2} inline-flex items-center gap-1.5`} onClick={() => onMessage(p)}>
                  <MessageSquare size={15} /> Message / job enquiry</button>
              )}
              {p.id !== currentUser.id && (
                <button className={`${btn2} inline-flex items-center gap-1.5`} onClick={() => void toggleSaved(p)}
                  aria-pressed={saved.has(p.id)}>
                  {saved.has(p.id) ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
                  {saved.has(p.id) ? 'Saved' : 'Save'}</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
