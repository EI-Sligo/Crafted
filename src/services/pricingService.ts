// Public pricing/offerings from /api/pricing — the single source for plan
// copy. Name/tagline/description/benefits/duration shown anywhere in the
// app come from here (admin Prices & offerings), never from hard-coded
// component text. Static tier lists are only an offline fallback and
// mirror the seeded copy exactly.
export interface Offering { productId: string; name: string; priceEuros: number; tagline: string; description: string; durationText: string; benefits: string[]; annualMonthsFree: number; annualEnabled: boolean; annualPriceEuros: number; sortOrder: number; }
let inflight: Promise<Map<string, Offering>> | null = null;

export async function fetchOfferings(): Promise<Map<string, Offering>> {
  // No caching across calls: an admin edit to plan name/tagline/description/
  // benefits must appear the next time a screen opens. Concurrent calls
  // still share one in-flight request.
  if (!inflight) {
    inflight = fetch('/api/pricing', { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const data = await r.json();
        const map = new Map<string, Offering>();
        for (const row of data?.pricing || []) {
          if (row?.product_id && Number.isFinite(row.amount_cents)) {
            map.set(row.product_id, { productId: row.product_id, name: row.label || row.product_id,
              priceEuros: row.amount_cents / 100, tagline: row.tagline || '', description: row.description || '',
              durationText: row.duration_text || '', benefits: Array.isArray(row.benefits) ? row.benefits : [],
              annualMonthsFree: row.annual_months_free ?? 2, annualEnabled: row.annual_enabled !== false,
              annualPriceEuros: (row.annual_amount_cents ?? row.amount_cents * 10) / 100, sortOrder: Number(row.sort_order) || 0 });
          }
        }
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
      durationText: o.durationText || t.durationText, features: o.benefits };
  });
}
