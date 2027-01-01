import type { UserProfile } from '../types';

/**
 * Training-provider pricing (Declan-approved 2027-01-01). No provider
 * type is free: state/ETB/TU providers pay a reduced rate, private
 * providers the full rate. Prices mirror the server catalogue in
 * functions/_lib.ts (provider_public / provider_private).
 */
export type ProviderPlan = 'provider_public' | 'provider_private';
export type TrainingProviderCategory =
  | 'government_nonprofit' | 'etb' | 'technological_university' | 'private_provider';

export const PROVIDER_PLANS: Record<ProviderPlan, { name: string; priceEuros: number; blurb: string }> = {
  provider_public: {
    name: 'Training Provider — Public / Reduced Rate',
    priceEuros: 19.99,
    blurb: 'Reduced rate for SOLAS / state agencies, ETBs and technological universities/colleges. List and edit courses on the Courses Hub.',
  },
  provider_private: {
    name: 'Training Provider — Private',
    priceEuros: 49.99,
    blurb: 'For private training providers. List and edit courses on the Courses Hub.',
  },
};

/** State/ETB/TU categories: reduced rate, but identity must be verified. */
export function isPublicProviderCategory(category?: string | null): boolean {
  return category === 'government_nonprofit' || category === 'etb' || category === 'technological_university';
}

export function providerPlanForCategory(category?: string | null): ProviderPlan {
  return isPublicProviderCategory(category) ? 'provider_public' : 'provider_private';
}

/** Active = plan set by the Stripe webhook and not past its expiry. */
export function hasActiveProviderPlan(
  user: Pick<UserProfile, 'providerPlan' | 'providerExpiresAt'> | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!user?.providerPlan || user.providerPlan === 'none') return false;
  if (!user.providerExpiresAt) return true;
  const expiry = new Date(user.providerExpiresAt).getTime();
  return Number.isFinite(expiry) && expiry > now.getTime();
}
