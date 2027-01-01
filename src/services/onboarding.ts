import { TradeStatus, UserProfile } from '../types';
import { tradeStatusOf } from '../utils/tradeStatus';
import { shareContent } from './native';

/** Onboarding asks for inclusive trade status, not just apprentice/tradesperson/employer. */
export type OnboardingUserType = TradeStatus;

const PENDING_PREFIX = 'crafted_onboarding_pending_v1:';
const DONE_PREFIX = 'crafted_onboarding_done_v1:';
const REFERRAL_KEY = 'crafted_referral_source_v1';

function safeGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSet(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}
function safeRemove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* private mode */ }
}

/** Capture ?ref= / ?invite= once so registration can attribute the invite. */
export function captureReferralFromUrl(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref') || params.get('invite');
    if (ref) safeSet(REFERRAL_KEY, ref.slice(0, 80));
  } catch { /* non-browser */ }
}

export function getReferralSource(): string | undefined {
  return safeGet(REFERRAL_KEY) || undefined;
}

/**
 * Only accounts explicitly marked pending (new registrations, or a profile
 * created from registration metadata after email confirmation) see the
 * first-run flow. Existing profiles have no pending marker and are treated
 * as already onboarded, so current users are never interrupted.
 */
export function markOnboardingPending(userId: string): void {
  if (userId) safeSet(`${PENDING_PREFIX}${userId}`, '1');
}

export function needsOnboarding(user: UserProfile | null | undefined): boolean {
  if (!user?.id || user.onboardingCompletedAt) return false;
  if (safeGet(`${DONE_PREFIX}${user.id}`)) return false;
  return safeGet(`${PENDING_PREFIX}${user.id}`) === '1';
}

export function markOnboardingComplete(userId: string): void {
  safeRemove(`${PENDING_PREFIX}${userId}`);
  safeSet(`${DONE_PREFIX}${userId}`, new Date().toISOString());
}

export function landingTabForUserType(
  type?: OnboardingUserType | UserProfile['userType'] | Partial<UserProfile>,
): 'feed' | 'jobs' | 'courses' {
  const status = type && typeof type === 'object' ? tradeStatusOf(type) : type;
  if (status === 'employer' || status === 'employer_business') return 'jobs';
  if (status === 'apprentice') return 'courses';
  return 'feed';
}

export function inviteUrlForUser(user?: Pick<UserProfile, 'id' | 'handle'> | null): string {
  const base = typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}`
    : 'https://crafted.ie/';
  const ref = user?.handle?.replace(/^@/, '') || user?.id;
  return ref ? `${base}?ref=${encodeURIComponent(ref)}` : base;
}

export async function shareInvite(
  user?: Pick<UserProfile, 'id' | 'handle' | 'name'> | null,
  context?: string,
): Promise<'shared' | 'copied' | 'cancelled'> {
  return shareContent({
    title: 'Join me on Crafted',
    text: context || 'Join me on Crafted — the trade network for jobs, tools, courses and stolen-gear alerts near you.',
    url: inviteUrlForUser(user),
  });
}
