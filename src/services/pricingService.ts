// Public pricing/offerings from /api/pricing (admin-editable table, server
// catalogue fallback). Names/taglines/benefits/durations shown in the app
// come from here so Declan can edit them in admin without a deploy.
export interface Offering { productId: string; name: string; priceEuros: number; tagline: string; durationText: string; benefits: string[]; annualMonthsFree: number; annualEnabled: boolean; annualPriceEuros: number; }
let cache: Map<string, Offering> | null = null;
let inflight: Promise<Map<string, Offering>> | null = null;

export async function fetchOfferings(): Promise<Map<string, Offering>> {
  if (cache) return cache;
  if (!inflight) {
    inflight = fetch('/api/pricing')
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const data = await r.json();
        const map = new Map<string, Offering>();
        for (const row of data?.pricing || []) {
          if (row?.product_id && Number.isFinite(row.amount_cents)) {
            map.set(row.product_id, { productId: row.product_id, name: row.label || row.product_id,
              priceEuros: row.amount_cents / 100, tagline: row.tagline || '',
              durationText: row.duration_text || '', benefits: Array.isArray(row.benefits) ? row.benefits : [],
              annualMonthsFree: row.annual_months_free ?? 2, annualEnabled: row.annual_enabled !== false,
              annualPriceEuros: (row.annual_amount_cents ?? row.amount_cents * 10) / 100 });
          }
        }
        cache = map;
        return map;
      })
      .catch(() => new Map<string, Offering>())
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export async function fetchPricingEuros(): Promise<Map<string, number>> {
  const offerings = await fetchOfferings();
  return new Map([...offerings].map(([id, o]) => [id, o.priceEuros]));
}

export function priceEuros(pricing: Map<string, number>, productId: string, fallback: number): number {
  return pricing.get(productId) ?? fallback;
}

/** Overlay DB offering copy onto a static tier list (fallback when offline). */
export function applyOfferings<T extends { id: string; name: string; priceEuros: number; durationText: string; features: string[] }>(
  tiers: T[], offerings: Map<string, Offering>,
): T[] {
  return tiers.map((t) => {
    const o = offerings.get(t.id);
    if (!o) return t;
    return { ...t, name: o.name || t.name, priceEuros: o.priceEuros,
      durationText: o.durationText || t.durationText, features: o.benefits.length ? o.benefits : t.features };
  });
}
