import type { JobListing } from '../types';

/**
 * Real-data aggregation for the Jobs demand / day-rate radar.
 * Everything here is computed from actual Crafted job listings —
 * no benchmarks, no invented counts. Counties with no active jobs
 * simply do not appear.
 */

export type IrishProvince = 'Leinster' | 'Munster' | 'Connacht' | 'Ulster';

const COUNTY_PROVINCE: Record<string, IrishProvince> = {
  carlow: 'Leinster', dublin: 'Leinster', kildare: 'Leinster', kilkenny: 'Leinster',
  laois: 'Leinster', longford: 'Leinster', louth: 'Leinster', meath: 'Leinster',
  offaly: 'Leinster', westmeath: 'Leinster', wexford: 'Leinster', wicklow: 'Leinster',
  clare: 'Munster', cork: 'Munster', kerry: 'Munster', limerick: 'Munster',
  tipperary: 'Munster', waterford: 'Munster',
  galway: 'Connacht', leitrim: 'Connacht', mayo: 'Connacht', roscommon: 'Connacht',
  sligo: 'Connacht',
  antrim: 'Ulster', armagh: 'Ulster', cavan: 'Ulster', derry: 'Ulster',
  donegal: 'Ulster', down: 'Ulster', fermanagh: 'Ulster', monaghan: 'Ulster',
  tyrone: 'Ulster',
};

export function provinceForCounty(county: string): IrishProvince | null {
  const key = county.trim().toLowerCase().replace(/^co\.?\s+/, '').replace(/^county\s+/, '');
  return COUNTY_PROVINCE[key] ?? null;
}

export interface CountyJobStats {
  county: string;
  province: IrishProvince | null;
  /** Active job listings in this county. */
  jobCount: number;
  /** Median of daily rates actually stated on listings, null if none. */
  medianDayRate: number | null;
  dayRateSamples: number;
  /** Median of hourly rates actually stated, shown separately — never converted. */
  medianHourlyRate: number | null;
  hourlyRateSamples: number;
  /** Most common trade among the county's active jobs. */
  topTrade: string | null;
  /** Share of all active jobs, 0–100, for hotspot bars. */
  shareOfJobs: number;
}

export interface JobRadarStats {
  totalActiveJobs: number;
  counties: CountyJobStats[];
  /** County with the most active jobs, null when there are none. */
  topHub: CountyJobStats | null;
  /** Highest median day rate, only when a county has >= 2 day-rate samples. */
  topDayRate: CountyJobStats | null;
  /** Highest median hourly rate, only when a county has >= 2 hourly samples. */
  topHourlyRate: CountyJobStats | null;
  totalDayRateSamples: number;
  totalHourlyRateSamples: number;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Rate kind + amount from a listing; null when no usable rate is stated. */
export function parseJobRate(job: Pick<JobListing, 'rateType' | 'rateAmount' | 'rateText'>): { kind: 'daily' | 'hourly'; amount: number } | null {
  const amount = typeof job.rateAmount === 'number' && Number.isFinite(job.rateAmount) ? job.rateAmount : NaN;
  if (job.rateType === 'daily' && amount > 0) return { kind: 'daily', amount };
  if (job.rateType === 'hourly' && amount > 0) return { kind: 'hourly', amount };
  if (job.rateType === 'salary' || job.rateType === 'piece-rate') return null;
  // Legacy rows without a rateType: only trust explicit text like "€300/day".
  const text = (job.rateText || '').toLowerCase();
  const match = text.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const parsed = parseFloat(match[1]);
  if (!(parsed > 0)) return null;
  if (/(\/\s*day|per day|daily|a day)/.test(text)) return { kind: 'daily', amount: parsed };
  if (/(\/\s*(hr|hour)|per hour|hourly|an hour)/.test(text)) return { kind: 'hourly', amount: parsed };
  return null;
}

export function isActiveJob(job: Pick<JobListing, 'status'>): boolean {
  // Drafts are unpaid/unpublished. Legacy/demo rows have no status and are live.
  return job.status !== 'draft';
}

export function computeJobRadar(jobs: readonly JobListing[]): JobRadarStats {
  const active = jobs.filter(isActiveJob);
  const byCounty = new Map<string, { county: string; jobs: JobListing[] }>();
  for (const job of active) {
    const raw = (job.location?.county || '').trim();
    if (!raw) continue;
    const county = raw.replace(/^co\.?\s+/i, '').replace(/^county\s+/i, '');
    const key = county.toLowerCase();
    const entry = byCounty.get(key) ?? { county, jobs: [] };
    entry.jobs.push(job);
    byCounty.set(key, entry);
  }

  const total = active.length;
  const counties: CountyJobStats[] = [...byCounty.values()].map(({ county, jobs: countyJobs }) => {
    const dayRates: number[] = [];
    const hourlyRates: number[] = [];
    const tradeCounts = new Map<string, number>();
    for (const job of countyJobs) {
      const rate = parseJobRate(job);
      if (rate?.kind === 'daily') dayRates.push(rate.amount);
      if (rate?.kind === 'hourly') hourlyRates.push(rate.amount);
      if (job.trade) tradeCounts.set(job.trade, (tradeCounts.get(job.trade) ?? 0) + 1);
    }
    const topTrade = [...tradeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return {
      county,
      province: provinceForCounty(county),
      jobCount: countyJobs.length,
      medianDayRate: median(dayRates),
      dayRateSamples: dayRates.length,
      medianHourlyRate: median(hourlyRates),
      hourlyRateSamples: hourlyRates.length,
      topTrade,
      shareOfJobs: total ? Math.round((countyJobs.length / total) * 100) : 0,
    };
  }).sort((a, b) => b.jobCount - a.jobCount || a.county.localeCompare(b.county));

  const topDayRate = counties
    .filter((c) => c.dayRateSamples >= 2 && c.medianDayRate !== null)
    .sort((a, b) => (b.medianDayRate ?? 0) - (a.medianDayRate ?? 0))[0] ?? null;
  const topHourlyRate = counties
    .filter((c) => c.hourlyRateSamples >= 2 && c.medianHourlyRate !== null)
    .sort((a, b) => (b.medianHourlyRate ?? 0) - (a.medianHourlyRate ?? 0))[0] ?? null;

  return {
    totalActiveJobs: total,
    counties,
    topHub: counties[0] ?? null,
    topDayRate,
    topHourlyRate,
    totalDayRateSamples: counties.reduce((n, c) => n + c.dayRateSamples, 0),
    totalHourlyRateSamples: counties.reduce((n, c) => n + c.hourlyRateSamples, 0),
  };
}
