export interface FoundingOffer {
  slug?: string;
  name?: string;
  bannerText?: string;
  appliesTo?: string[];
  autoApply?: boolean;
  isFounding?: boolean;
  enabled: boolean;
  percent: number;
  months: number;
  places: number;
  claimed: number;
  left: number;
  freeBoost?: boolean;
}

/** Single source of truth for offer copy: live /api/offers (active plan). */
export async function fetchFoundingOffer(): Promise<FoundingOffer | null> {
  try {
    const r = await fetch('/api/offers', { cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    return (d?.activeOffer as FoundingOffer) ?? (d?.founding as FoundingOffer) ?? null;
  } catch {
    return null;
  }
}

export function foundingBannerText(f: FoundingOffer | null | undefined): string | null {
  if (!f?.enabled || !(f.left > 0)) return null;
  const name = f.name || 'Founding Members';
  if (f.bannerText?.trim()) {
    return f.bannerText.trim()
      .replaceAll('{name}', name).replaceAll('{percent}', String(f.percent))
      .replaceAll('{months}', String(f.months)).replaceAll('{left}', String(f.left))
      .replaceAll('{places}', String(f.places));
  }
  return `${name} — ${f.percent}% off for ${f.months} months. ${f.left} of ${f.places} places left, applied automatically at checkout.`;
}

export interface BenefitPackage { slug: string; name: string; description: string; credit_type: string; quantity: number; period: string; duration_months: number; applies_to: string[]; active: boolean; }
export async function fetchBenefitPackages(): Promise<BenefitPackage[]> {
  try { const r = await fetch('/api/offers', { cache: 'no-store' }); if (!r.ok) return []; const d = await r.json(); return Array.isArray(d?.benefitPackages) ? d.benefitPackages : []; } catch { return []; }
}
