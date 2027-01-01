export interface FoundingOffer {
  enabled: boolean;
  percent: number;
  months: number;
  places: number;
  claimed: number;
  left: number;
  freeBoost?: boolean;
}

/** Single source of truth for founding copy: live /api/offers values only.
 *  Never hardcode percent/months/places in UI — admin can change them. */
export async function fetchFoundingOffer(): Promise<FoundingOffer | null> {
  try {
    const r = await fetch('/api/offers', { cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    return (d?.founding as FoundingOffer) ?? null;
  } catch {
    return null;
  }
}

export function foundingBannerText(f: FoundingOffer | null | undefined): string | null {
  if (!f?.enabled || !(f.left > 0)) return null;
  return `Founding member offer — ${f.percent}% off for ${f.months} months. ${f.left} of ${f.places} places left, applied automatically at checkout.`;
}
