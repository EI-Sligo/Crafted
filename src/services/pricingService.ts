// Public pricing from /api/pricing (admin-editable table, server catalogue
// fallback). Client labels must match checkout amounts; static tier prices
// are only a fallback when the endpoint is unreachable.
let cache: Map<string, number> | null = null;
let inflight: Promise<Map<string, number>> | null = null;

export async function fetchPricingEuros(): Promise<Map<string, number>> {
  if (cache) return cache;
  if (!inflight) {
    inflight = fetch('/api/pricing')
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const data = await r.json();
        const map = new Map<string, number>();
        for (const row of data?.pricing || []) {
          if (row?.product_id && Number.isFinite(row.amount_cents)) map.set(row.product_id, row.amount_cents / 100);
        }
        cache = map;
        return map;
      })
      .catch(() => new Map<string, number>())
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export function priceEuros(pricing: Map<string, number>, productId: string, fallback: number): number {
  return pricing.get(productId) ?? fallback;
}
