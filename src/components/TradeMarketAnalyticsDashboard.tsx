import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line,
  XAxis, YAxis, Tooltip, CartesianGrid, Cell,
} from 'recharts';
import { TrendingUp, MapPin, Briefcase, Award, Filter, ArrowUpRight } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { JobListing } from '../types';
import { useCountryPack } from '../context/CountryContext';
import { formatMoney } from '../config/countries';
import { APP_CONFIG } from '../config/appConfig';
import { computeJobRadar, CountyJobStats } from '../utils/jobRadar';

interface Props {
  /** Real job listings from the site (server-fetched in live, seed in demo). */
  jobs: JobListing[];
  onClose?: () => void;
  onSelectCounty?: (county: string) => void;
}

/**
 * Demand & day-rate radar computed ONLY from actual Crafted job listings.
 * No benchmarks: counties appear when they have active jobs, rates are
 * medians of rates stated on those listings, and thin data says so.
 */
export const TradeMarketAnalyticsDashboard: React.FC<Props> = ({ jobs, onSelectCounty }) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const [activeTab, setActiveTab] = useState<'demandVsRate' | 'dayRates' | 'opportunityMap'>('demandVsRate');
  const [selectedRegion, setSelectedRegion] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'demand' | 'rate'>('demand');

  const stats = useMemo(() => computeJobRadar(jobs), [jobs]);

  const displayData = useMemo(() => {
    let list = stats.counties;
    if (selectedRegion !== 'All') list = list.filter((c) => c.province === selectedRegion);
    return [...list].sort((a, b) =>
      sortBy === 'rate'
        ? (b.medianDayRate ?? -1) - (a.medianDayRate ?? -1)
        : b.jobCount - a.jobCount,
    );
  }, [stats, selectedRegion, sortBy]);

  const money = (n: number) => formatMoney(pack, n, { decimals: n % 1 ? 2 : 0 });
  const rateLabel = (c: CountyJobStats) =>
    c.medianDayRate !== null
      ? `${money(c.medianDayRate)}/day median (${c.dayRateSamples} listing${c.dayRateSamples === 1 ? '' : 's'})`
      : c.medianHourlyRate !== null
        ? `${money(c.medianHourlyRate)}/hr median (${c.hourlyRateSamples} listing${c.hourlyRateSamples === 1 ? '' : 's'})`
        : 'No rate stated yet';

  const CustomTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const d: CountyJobStats = payload[0].payload;
    return (
      <div className={`p-3.5 rounded-2xl shadow-xl border text-xs space-y-1.5 ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
        <div className="font-bold text-amber-500 text-sm">Co. {d.county}{d.province ? ` (${d.province})` : ''}</div>
        <div>Active jobs on Crafted: <strong>{d.jobCount}</strong></div>
        <div>Day rate: <strong>{d.medianDayRate !== null ? `${money(d.medianDayRate)}/day median of ${d.dayRateSamples}` : 'not stated'}</strong></div>
        <div>Hourly rate: <strong>{d.medianHourlyRate !== null ? `${money(d.medianHourlyRate)}/hr median of ${d.hourlyRateSamples}` : 'not stated'}</strong></div>
        {d.topTrade && <div>Most-listed trade: <strong>{d.topTrade}</strong></div>}
      </div>
    );
  };

  const card = (border: string) =>
    `p-3.5 rounded-2xl border ${isDark ? `bg-slate-950/60 ${border}` : 'bg-slate-50 border-slate-200'}`;
  const heading = isDark ? 'text-white' : 'text-slate-900';

  return (
    <div className={`rounded-3xl border p-4 sm:p-6 space-y-5 shadow-xl ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-700/40">
        <div>
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <h3 className={`text-base font-black ${heading}`}>Irish Trade Job Demand & Day-Rate Radar</h3>
          </div>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'} mt-1`}>
            {APP_CONFIG.IS_DEMO
              ? 'Sample data from the demo listings — not live market figures.'
              : `Live from Crafted job listings: ${stats.totalActiveJobs} active job${stats.totalActiveJobs === 1 ? '' : 's'} across ${stats.counties.length} count${stats.counties.length === 1 ? 'y' : 'ies'}. Rates are medians of rates stated on those listings.`}
          </p>
        </div>
        <div className="flex items-center space-x-1 p-1 rounded-2xl bg-slate-800/60 border border-slate-700/60 text-xs shrink-0">
          {([['demandVsRate', 'Demand vs Rates'], ['dayRates', 'Subbie Day Rates'], ['opportunityMap', 'County Hotspots']] as const).map(([tab, label]) => (
            <button key={tab} onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${activeTab === tab ? 'bg-amber-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {stats.totalActiveJobs === 0 ? (
        <div className={`p-6 rounded-2xl border text-center text-sm ${isDark ? 'bg-slate-950/60 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
          <p className="font-bold">No active jobs on Crafted yet</p>
          <p className="text-xs mt-1 text-slate-400">The radar fills in from real listings as jobs are posted — demand by county and the day/hourly rates employers state. Post a job to put your county on it.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className={card('border-amber-500/30')}>
              <div className="flex items-center justify-between text-xs text-amber-500 font-bold mb-1">
                <span className="flex items-center space-x-1"><Briefcase className="w-3.5 h-3.5" /><span>Highest Job Demand Hub</span></span>
                <span className="text-[10px] bg-amber-500/20 px-2 py-0.5 rounded-full">Most active jobs</span>
              </div>
              <div className={`text-lg font-black ${heading}`}>Co. {stats.topHub!.county}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                <strong>{stats.topHub!.jobCount} active listing{stats.topHub!.jobCount === 1 ? '' : 's'}</strong>
                {stats.topHub!.topTrade ? ` • mostly ${stats.topHub!.topTrade}` : ''}
              </div>
            </div>

            <div className={card('border-emerald-500/30')}>
              <div className="flex items-center justify-between text-xs text-emerald-500 font-bold mb-1">
                <span className="flex items-center space-x-1"><Award className="w-3.5 h-3.5" /><span>Top Day Rate on Crafted</span></span>
                <span className="text-[10px] bg-emerald-500/20 px-2 py-0.5 rounded-full">Median of listings</span>
              </div>
              {stats.topDayRate ? (
                <>
                  <div className={`text-lg font-black ${heading}`}>Co. {stats.topDayRate.county}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5"><strong>{rateLabel(stats.topDayRate)}</strong></div>
                </>
              ) : (
                <>
                  <div className={`text-lg font-black ${heading}`}>Not enough data yet</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {stats.totalDayRateSamples} day-rate listing{stats.totalDayRateSamples === 1 ? '' : 's'} so far — a county needs at least 2 before we rank it.
                    {stats.topHourlyRate ? ` Top hourly: Co. ${stats.topHourlyRate.county} ${money(stats.topHourlyRate.medianHourlyRate!)}/hr median.` : ''}
                  </div>
                </>
              )}
            </div>

            <div className={card('border-sky-500/30')}>
              <div className="flex items-center justify-between text-xs text-sky-500 font-bold mb-1">
                <span className="flex items-center space-x-1"><MapPin className="w-3.5 h-3.5" /><span>Counties With Jobs</span></span>
                <span className="text-[10px] bg-sky-500/20 px-2 py-0.5 rounded-full">Live count</span>
              </div>
              <div className={`text-lg font-black ${heading}`}>{stats.counties.length} of 32</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {stats.totalActiveJobs} active jobs • {stats.totalDayRateSamples} with a day rate • {stats.totalHourlyRateSamples} with an hourly rate
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
            <div className="flex items-center space-x-1.5 flex-wrap">
              <span className="text-slate-400 flex items-center space-x-1 font-semibold mr-1">
                <Filter className="w-3.5 h-3.5 text-amber-500" /><span>Region:</span>
              </span>
              {['All', 'Leinster', 'Munster', 'Connacht', 'Ulster'].map((r) => (
                <button key={r} onClick={() => setSelectedRegion(r)}
                  className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${selectedRegion === r ? 'bg-amber-500 border-amber-500 text-slate-950' : isDark ? 'bg-slate-800/80 border-slate-700 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'}`}>
                  {r}
                </button>
              ))}
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-slate-400 font-semibold">Sort by:</span>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}
                className={`text-xs px-2.5 py-1 rounded-xl border font-medium ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`}>
                <option value="demand">Active jobs (High → Low)</option>
                <option value="rate">Median day rate (High → Low)</option>
              </select>
            </div>
          </div>

          {displayData.length === 0 ? (
            <p className="text-xs text-slate-400">No active Crafted jobs in {selectedRegion} yet.</p>
          ) : (
            <div className={`p-4 rounded-2xl border ${isDark ? 'bg-slate-950/80 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              {activeTab === 'demandVsRate' && (
                <div className="space-y-3">
                  <span className={`text-xs font-bold ${heading}`}>Active Crafted jobs vs median stated day rate by county</span>
                  <div className="w-full h-72 pt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={displayData} margin={{ top: 10, right: 5, bottom: 45, left: -20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#334155' : '#e2e8f0'} opacity={0.6} />
                        <XAxis dataKey="county" stroke="#94a3b8" fontSize={10} tickLine={false} interval={0} angle={-35} textAnchor="end" height={45} />
                        <YAxis yAxisId="left" orientation="left" stroke="#f59e0b" fontSize={11} allowDecimals={false} />
                        <YAxis yAxisId="right" orientation="right" stroke="#10b981" fontSize={11} tickFormatter={(v) => `${pack.currency.symbol}${v}`} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar yAxisId="left" dataKey="jobCount" name="Active jobs" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={36} />
                        <Line yAxisId="right" type="monotone" dataKey="medianDayRate" name="Median day rate" stroke="#10b981" strokeWidth={3} connectNulls={false} dot={{ r: 4, fill: '#10b981' }} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-[11px] text-slate-400">Counties without a stated day rate have no green point — hourly rates are listed in the table, not converted.</p>
                </div>
              )}

              {activeTab === 'dayRates' && (
                <div className="space-y-3">
                  <span className={`text-xs font-bold ${heading}`}>Median stated day rates ({pack.currency.symbol}/day) from Crafted listings</span>
                  {displayData.some((c) => c.medianDayRate !== null) ? (
                    <div className="w-full h-72 pt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={displayData.filter((c) => c.medianDayRate !== null)} margin={{ top: 10, right: 5, bottom: 45, left: -20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#334155' : '#e2e8f0'} opacity={0.6} />
                          <XAxis dataKey="county" stroke="#94a3b8" fontSize={10} tickLine={false} interval={0} angle={-35} textAnchor="end" height={45} />
                          <YAxis stroke="#10b981" fontSize={11} tickFormatter={(v) => `${pack.currency.symbol}${v}`} />
                          <Tooltip content={<CustomTooltip />} />
                          <Bar dataKey="medianDayRate" name="Median day rate" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={36} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">No day rates stated on active listings{selectedRegion !== 'All' ? ` in ${selectedRegion}` : ''} yet — hourly rates are in the table below.</p>
                  )}
                </div>
              )}

              {activeTab === 'opportunityMap' && (
                <div className="space-y-3">
                  <span className={`text-xs font-bold ${heading}`}>County hotspots — share of active Crafted jobs (tap to filter)</span>
                  <div className="w-full h-72 pt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={displayData} margin={{ top: 10, right: 5, bottom: 45, left: -20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#334155' : '#e2e8f0'} opacity={0.6} />
                        <XAxis dataKey="county" stroke="#94a3b8" fontSize={10} tickLine={false} interval={0} angle={-35} textAnchor="end" height={45} />
                        <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={(v) => `${v}%`} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar dataKey="shareOfJobs" name="Share of active jobs" radius={[6, 6, 0, 0]} maxBarSize={36}
                          onClick={(entry: any) => { const county = entry?.county || entry?.payload?.county; if (county) onSelectCounty?.(county); }}>
                          {displayData.map((entry, i) => (
                            <Cell key={i} fill={i === 0 ? '#f59e0b' : '#0ea5e9'} className="cursor-pointer hover:opacity-80" />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className={heading}>Counties on Crafted right now</span>
              <span className="text-slate-400 font-normal text-[11px]">Showing {displayData.length} of {stats.counties.length} counties with jobs</span>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-700/50">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className={`border-b border-slate-700/50 ${isDark ? 'bg-slate-950/80 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
                    <th className="py-2.5 px-3 font-bold">County</th>
                    <th className="py-2.5 px-3 font-bold">Active Jobs</th>
                    <th className="py-2.5 px-3 font-bold">Stated Rate (median)</th>
                    <th className="py-2.5 px-3 font-bold">Most-Listed Trade</th>
                    <th className="py-2.5 px-3 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {displayData.map((item) => (
                    <tr key={item.county} className={isDark ? 'hover:bg-slate-800/40 text-slate-300' : 'hover:bg-slate-50 text-slate-800'}>
                      <td className="py-2.5 px-3 font-bold"><span className="inline-flex items-center space-x-1.5"><MapPin className="w-3.5 h-3.5 text-amber-500" /><span>Co. {item.county}</span></span></td>
                      <td className="py-2.5 px-3"><span className="bg-amber-500/15 text-amber-500 px-2 py-0.5 rounded-full font-mono font-bold text-[10px]">{item.jobCount} active</span></td>
                      <td className="py-2.5 px-3 font-mono text-emerald-500 font-semibold">{rateLabel(item)}</td>
                      <td className="py-2.5 px-3">{item.topTrade ?? '—'}</td>
                      <td className="py-2.5 px-3 text-right">
                        <button onClick={() => onSelectCounty?.(item.county)} className="text-[11px] font-bold text-amber-500 hover:underline cursor-pointer inline-flex items-center space-x-0.5">
                          <span>Filter Jobs</span><ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
