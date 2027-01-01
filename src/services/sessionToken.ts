import { supabase, isSupabaseConfigured } from './supabaseClient';

export const SESSION_EXPIRED_MESSAGE = 'Your session expired — sign in again.';
export const SESSION_EXPIRED_EVENT = 'crafted:session-expired';

export class SessionExpiredError extends Error {
  constructor() {
    super(SESSION_EXPIRED_MESSAGE);
    this.name = 'SessionExpiredError';
  }
}

export function notifySessionExpired(): void {
  try {
    sessionStorage.setItem('crafted_session_expired', '1');
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  } catch { /* non-browser */ }
}

/**
 * Fresh access token for authed API calls. Refreshes when the stored
 * token is missing/near expiry instead of sending a stale one and
 * surfacing a raw Authorization error. Throws SessionExpiredError
 * (friendly message + app routes to sign-in) when no valid session.
 */
export async function getFreshAccessToken(): Promise<string> {
  if (!isSupabaseConfigured()) throw new SessionExpiredError();
  try {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    const expiresAtMs = (session?.expires_at ?? 0) * 1000;
    if (session?.access_token && expiresAtMs > Date.now() + 60_000) {
      return session.access_token;
    }
    if (session?.refresh_token) {
      const { data: refreshed, error } = await supabase.auth.refreshSession();
      if (!error && refreshed.session?.access_token) return refreshed.session.access_token;
    }
  } catch { /* fall through to expired */ }
  notifySessionExpired();
  throw new SessionExpiredError();
}

export async function freshAuthHeaders(): Promise<Record<string, string>> {
  return { Authorization: `Bearer ${await getFreshAccessToken()}` };
}

/** Map any 401 / raw auth error to the friendly session-expired flow. */
export function throwIfSessionExpired(status: number, serverError?: string): void {
  if (status === 401 || /authorization|bearer|jwt|token.*(expired|invalid)/i.test(serverError || '')) {
    notifySessionExpired();
    throw new SessionExpiredError();
  }
}
