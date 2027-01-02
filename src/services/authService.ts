import { GeoLocation, TradeStatus, TradeType, UserProfile } from '../types';
import { applyTradeStatus, deriveTradeStatus, isTradeStatus } from '../utils/tradeStatus';
import { storageService } from './storage';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { supabaseService } from './supabaseService';
import { IRISH_LOCATIONS } from '../data/locations';
import { APP_CONFIG } from '../config/appConfig';
import { getReferralSource, markOnboardingPending } from './onboarding';
import { healLocation } from '../utils/locationHeal';

const STORAGE_KEY_AUTH_DEMO = 'crafted_auth_session_demo_v2';
const STORAGE_KEY_AUTH_LIVE = 'crafted_auth_session_live_v2';

export interface AuthSession {
  isAuthenticated: boolean;
  userId: string;
  email: string;
  token: string;
}


function isPlausibleSupabaseToken(token: unknown): boolean {
  return typeof token === 'string' && token.split('.').length === 3 && token.length > 40;
}

export const authService = {
  getSession(): AuthSession {
    const isLive = storageService.getAppMode() === 'live';
    const authKey = isLive ? STORAGE_KEY_AUTH_LIVE : STORAGE_KEY_AUTH_DEMO;
    try {
      const raw = localStorage.getItem(authKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        // Live mode: only a real Supabase JWT counts. Guest/demo/local
        // tokens left in storage must never look like a signed-in account.
        if (isLive && parsed?.isAuthenticated && !isPlausibleSupabaseToken(parsed.token)) {
          localStorage.removeItem(authKey);
          localStorage.removeItem('crafted_live_current_user_v2');
        } else {
          return parsed;
        }
      }
    } catch (e) {
      console.error(e);
    }

    // On fresh install of the Demo Showcase build, auto-authenticate with the default showcase persona
    if (!isLive || APP_CONFIG.IS_DEMO) {
      const defaultUser = storageService.getCurrentUser();
      const defaultSession: AuthSession = {
        isAuthenticated: true,
        userId: defaultUser.id,
        email: defaultUser.email,
        token: `demo_token_${defaultUser.id}`,
      };
      this.setSession(defaultSession);
      return defaultSession;
    }

    // On fresh install of the Live build, default to unauthenticated
    return {
      isAuthenticated: false,
      userId: '',
      email: '',
      token: '',
    };
  },

  loginAsGuest(): UserProfile {
    // Guest/preview is a demo-edition feature only. In live it previously
    // resurrected whatever stale local profile was in storage as a
    // "signed-in" user with no Supabase account behind it.
    if (!APP_CONFIG.IS_DEMO) {
      throw new Error('Guest preview is not available in the live app. Please sign in or register.');
    }
    storageService.setAppMode('demo');
    const defaultUser = storageService.getCurrentUser();
    this.setSession({
      isAuthenticated: true,
      userId: defaultUser.id,
      email: defaultUser.email,
      token: `guest_token_${defaultUser.id}`,
    });
    return defaultUser;
  },

  setSession(session: AuthSession): void {
    const isLive = storageService.getAppMode() === 'live';
    const authKey = isLive ? STORAGE_KEY_AUTH_LIVE : STORAGE_KEY_AUTH_DEMO;
    try {
      localStorage.setItem(authKey, JSON.stringify(session));
    } catch (e) {
      console.error('Failed to save auth session:', e);
    }
  },

  getAppMode(): 'demo' | 'live' {
    return storageService.getAppMode();
  },

  setAppMode(mode: 'demo' | 'live'): void {
    storageService.setAppMode(mode);
  },

  async login(
    email: string,
    password?: string,
    mode?: 'demo' | 'live'
  ): Promise<{ success: boolean; error?: string; user?: UserProfile }> {
    const activeMode = mode || storageService.getAppMode();
    storageService.setAppMode(activeMode);

    // 1. LIVE PRODUCTION MODE (Talks to Supabase)
    if (activeMode === 'live') {
      if (!isSupabaseConfigured()) {
        return {
          success: false,
          error:
            'Live Production Mode requires a provisioned Supabase database. Please set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in your environment, or switch to Sandbox Demo Mode to test with pre-loaded mock data.',
        };
      }

      if (!password) {
        return { success: false, error: 'Please enter your password.' };
      }
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error) {
          return { success: false, error: error.message };
        } else if (data.user) {
          const userId = data.user.id;
          let profile = await supabaseService.getProfileById(userId);

          if (!profile) {
            const userName = data.user.user_metadata?.name || data.user.email?.split('@')[0] || 'Tradesperson';
            profile = {
              id: userId,
              name: userName,
              handle: `@${userName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
              trade: (data.user.user_metadata?.trade as TradeType) || 'General Contractor',
              accountType: data.user.user_metadata?.accountType === 'homeowner' ? 'homeowner' : data.user.user_metadata?.accountType === 'business' ? 'business' : 'personal',
              hasSafePass: Boolean(data.user.user_metadata?.hasSafePass ?? false),
              safePassExpiry: '',
              hasCifBadge: false, // badges are granted after verification, never from client metadata
              avatar: data.user.user_metadata?.avatar || '',
              phone: data.user.user_metadata?.phone || '',
              email: data.user.email || email,
              location: healLocation(data.user.user_metadata?.location as GeoLocation) || IRISH_LOCATIONS[0],
              followingUserIds: [],
              followersCount: 0,
              bio: data.user.user_metadata?.bio || 'Tradesperson active on site.',
              yearsExperience: Number(data.user.user_metadata?.yearsExperience || 0),
              certifications: [],
              portfolio: [],
              workHistory: [],
              skills: [],
              tradeStatus: isTradeStatus(data.user.user_metadata?.tradeStatus) ? data.user.user_metadata.tradeStatus : undefined,
              trainedVia: data.user.user_metadata?.trainedVia || undefined,
              isApprentice: Boolean(data.user.user_metadata?.isApprentice),
              apprenticePhase: data.user.user_metadata?.apprenticePhase,
              solasId: data.user.user_metadata?.solasId,
              userType: data.user.user_metadata?.userType,
              countryCode: (data.user.user_metadata?.countryCode as UserProfile['countryCode']) || 'IE',
            };
            profile = applyTradeStatus(profile, deriveTradeStatus(profile));
            // Profile created from registration metadata (e.g. after email
            // confirmation): first-run onboarding still applies.
            if (data.user.user_metadata?.onboardingPending) markOnboardingPending(userId);
            await supabaseService.upsertProfile(profile);
          } else {
            // Backfill fields the auth trigger may have missed (email-
            // confirmation signups never ran the client upsert): phone,
            // years and true location coordinates from signup metadata.
            const meta = data.user.user_metadata || {};
            const metaLoc = (meta.location as GeoLocation) || undefined;
            let dirty = false;
            if (!profile.phone && meta.phone) { profile.phone = meta.phone; dirty = true; }
            if (!profile.yearsExperience && Number(meta.yearsExperience) > 0) {
              profile.yearsExperience = Number(meta.yearsExperience); dirty = true;
            }
            if (metaLoc?.town && (profile.location?.town !== metaLoc.town ||
                (profile.location?.latitude === 53.3498 && metaLoc.latitude !== 53.3498))) {
              profile.location = metaLoc; dirty = true;
            }
            if (dirty) await supabaseService.upsertProfile(profile);
            // Sanitize any stale demo IDs from existing profiles
            if (Array.isArray(profile.followingUserIds)) {
              const DEMO_IDS = new Set(['usr_me', 'usr_1', 'usr_2', 'usr_3', 'usr_4', 'usr_sisk', 'usr_makita', 'usr_chloe']);
              profile.followingUserIds = profile.followingUserIds.filter((id) => !DEMO_IDS.has(id));
            }
          }

          storageService.updateCurrentUser(profile);
          this.setSession({
            isAuthenticated: true,
            userId: profile.id,
            email: profile.email,
            token: data.session?.access_token || `token_${profile.id}`,
          });

          return { success: true, user: profile };
        }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : 'Failed to authenticate with Supabase' };
      }
    }

    // 2. SANDBOX DEMO MODE (Local instant mock data)
    const users = storageService.getUsers();
    const found = users.find((u) => u.email.toLowerCase() === email.toLowerCase());

    if (!found) {
      const currentUser = storageService.getCurrentUser();
      storageService.updateCurrentUser(currentUser);
      this.setSession({
        isAuthenticated: true,
        userId: currentUser.id,
        email: currentUser.email,
        token: `token_${currentUser.id}`,
      });
      return { success: true, user: currentUser };
    }

    storageService.updateCurrentUser(found);
    this.setSession({
      isAuthenticated: true,
      userId: found.id,
      email: found.email,
      token: `token_${found.id}`,
    });

    return { success: true, user: found };
  },

  loginAsDemoUser(userId: string): UserProfile {
    storageService.setAppMode('demo');
    const users = storageService.getUsers();
    let user = users.find((u) => u.id === userId);
    if (!user) {
      user = storageService.getCurrentUser();
    }
    storageService.updateCurrentUser(user);
    this.setSession({
      isAuthenticated: true,
      userId: user.id,
      email: user.email,
      token: `token_${user.id}`,
    });
    return user;
  },

  async registerNewUser(
    data: {
      name: string;
      email: string;
      password?: string;
      trade: TradeType;
      accountType: 'personal' | 'business' | 'supplier' | 'homeowner';
      supplierType?: UserProfile['supplierType']; companyName?: string; website?: string; supplierCategories?: string[]; brands?: string[]; openingHours?: string;
      businessCategory?: UserProfile['businessCategory'];
      phone: string;
      location: GeoLocation;
      userType?: UserProfile['userType'];
      tradeStatus?: TradeStatus;
      trainedVia?: string;
      apprenticePhase?: number;
      yearsExperience?: number;
      countryCode?: UserProfile['countryCode'];
    },
    mode?: 'demo' | 'live'
  ): Promise<UserProfile> {
    const activeMode = mode || storageService.getAppMode();
    storageService.setAppMode(activeMode);
    const tradeStatus = deriveTradeStatus({
      tradeStatus: data.tradeStatus,
      accountType: data.accountType,
      userType: data.userType,
      trade: data.trade,
      yearsExperience: data.yearsExperience,
    });
    const isApprentice = tradeStatus === 'apprentice';
    const userId = `usr_${Date.now()}`;
    const newUser: UserProfile = {
      id: userId,
      name: data.name,
      handle: `@${data.name.toLowerCase().replace(/\s+/g, '_')}`,
      trade: data.trade,
      tradeStatus,
      trainedVia: data.trainedVia,
      testimonials: [],
      isApprentice,
      apprenticePhase: isApprentice ? (data.apprenticePhase || 1) : undefined,
      avatar: '',
      bio: data.accountType === 'homeowner' ? `${data.name} — homeowner.` : `${data.name} — ${data.trade}.`,
      phone: data.phone || '',
      email: data.email,
      location: data.location,
      yearsExperience:
        data.yearsExperience !== undefined
          ? Math.max(0, Number(data.yearsExperience))
          : isApprentice
          ? 1
          : 0,
      hasSafePass: false,
      safePassExpiry: '',
      solasId: undefined, // never fabricate an apprentice registration ID
      hasCifBadge: false, // granted only after verification
      portfolio: [],
      workHistory: [],
      certifications: [],
      accountType: data.accountType === 'homeowner' ? 'homeowner' : data.accountType === 'supplier' ? 'supplier' : tradeStatus === 'employer_business' ? 'business' : 'personal',
      supplierType: data.accountType==='supplier' ? (data.supplierType||'supplier') : undefined,
      supplierStatus: data.accountType==='supplier' ? 'pending_verification' : 'none',
      companyName: data.companyName, website: data.website, supplierCategories: data.supplierCategories||[], brands: data.brands||[], openingHours: data.openingHours,
      supplierContactEmail: data.accountType==='supplier' ? data.email : undefined, supplierContactPhone: data.accountType==='supplier' ? data.phone : undefined,
      branches: data.accountType==='supplier' ? [{town:data.location.town,county:data.location.county}] : [],
      businessCategory: data.accountType==='supplier' ? (data.supplierType||'supplier') : tradeStatus === 'employer_business' ? data.businessCategory || 'contractor_employer' : undefined,
      businessTier: 'standard',
      premiumTier: 'none', // paid tiers come from Stripe webhook entitlements only
      followingUserIds: [],
      followersCount: 0,
      userType: data.accountType === 'homeowner' ? 'homeowner' : tradeStatus === 'employer_business' ? 'employer' : isApprentice ? 'apprentice' : 'tradesperson',
      countryCode: data.countryCode || (data.location?.countryCode as UserProfile['countryCode']) || 'IE',
    };

    // Live mode: register with Supabase Auth. Errors surface to the caller
    // and stop registration — a failed sign-up must never produce a session.
    if (activeMode === 'live') {
      if (!data.password || data.password.length < 8) {
        throw new Error('Please choose a password of at least 8 characters.');
      }
      if (!isSupabaseConfigured()) {
        throw new Error('Live registration is not configured. Please try again later or use the demo edition.');
      }
      const healedRegLocation = healLocation(data.location) || IRISH_LOCATIONS[0];
      newUser.location = healedRegLocation;
      const { data: authData, error } = await supabase.auth.signUp({
        email: data.email,
        password: data.password,
        options: {
          data: {
            name: data.name,
            trade: data.trade,
            accountType: data.accountType === 'homeowner' ? 'homeowner' : data.accountType === 'business' || data.accountType==='supplier' ? 'business' : 'individual', supplierType: data.supplierType, companyName: data.companyName,
            phone: data.phone || '',
            town: healedRegLocation.town,
            county: healedRegLocation.county,
            // The auth trigger reads these top-level keys; without them it
            // stored Dublin coordinates next to a non-Dublin town.
            latitude: healedRegLocation.latitude,
            longitude: healedRegLocation.longitude,
            location: healedRegLocation,
            isApprentice,
            tradeStatus: newUser.tradeStatus,
            trainedVia: newUser.trainedVia,
            yearsExperience: newUser.yearsExperience,
            userType: newUser.userType,
            apprenticePhase: newUser.apprenticePhase,
            countryCode: newUser.countryCode,
            onboardingPending: true,
            referredBy: getReferralSource(),
          },
        },
      });
      if (error) throw new Error(error.message);
      if (!authData.user) throw new Error('Registration failed. Please try again.');
      newUser.id = authData.user.id;
      if (!authData.session) {
        // Email confirmation is on: no session until they click the link.
        throw new Error('Account created — check your email to confirm your account, then sign in.');
      }
      await supabaseService.upsertProfile(newUser);
      if (newUser.accountType === 'supplier' && authData.session?.access_token) {
        // Free start: 1 tracked Standard ad credit, granted server-side once.
        try { await fetch('/api/supplier/claim', { method:'POST', headers:{'content-type':'application/json', authorization:`Bearer ${authData.session.access_token}`}, body:'{}' }); } catch { /* credit can be granted by admin */ }
      }
      markOnboardingPending(newUser.id);
      storageService.updateCurrentUser(newUser);
      this.setSession({
        isAuthenticated: true,
        userId: newUser.id,
        email: newUser.email,
        token: authData.session.access_token,
      });
      return newUser;
    }

    // Demo mode: local-only profile, no real credentials involved.
    markOnboardingPending(newUser.id);
    storageService.updateCurrentUser(newUser);
    this.setSession({
      isAuthenticated: true,
      userId: newUser.id,
      email: newUser.email,
      token: `demo_token_${newUser.id}`,
    });
    return newUser;
  },

  async requestPasswordReset(email: string): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: false, error: 'Password reset is not configured in this build.' };
    const redirectTo = `${window.location.origin}/?password_recovery=true`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) {
      const rate = /rate|limit|too many/i.test(error.message);
      return { success: false, error: rate
        ? 'Too many reset emails have been sent recently (email rate limit). Please wait a while and try again.'
        : error.message };
    }
    return { success: true };
  },

  async updatePassword(newPassword: string): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: false, error: 'Password reset is not configured in this build.' };
    if (newPassword.length < 8) return { success: false, error: 'Please choose a password of at least 8 characters.' };
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return error ? { success: false, error: error.message } : { success: true };
  },

  clearLiveSession(): void {
    try {
      localStorage.removeItem(STORAGE_KEY_AUTH_LIVE);
      localStorage.removeItem('crafted_live_current_user_v2');
      localStorage.removeItem('crafted_auth_session_v1');
    } catch (e) {
      console.error(e);
    }
  },

  /**
   * Live mode source of truth is Supabase, not localStorage. On load we
   * verify the stored session against the auth server; a deleted user,
   * revoked session or stale local profile clears local state so the
   * sign-in screen shows instead of a phantom account.
   */
  async validateLiveSession(): Promise<boolean> {
    if (storageService.getAppMode() !== 'live') return this.getSession().isAuthenticated;
    if (!isSupabaseConfigured()) {
      this.clearLiveSession();
      return false;
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData?.session;
      if (!session?.user) {
        this.clearLiveSession();
        return false;
      }
      const { data: userData, error } = await supabase.auth.getUser();
      if (error || !userData?.user) {
        // Network failure is not proof the account is gone; keep the
        // session and let the next load re-validate.
        if ((error as any)?.name === 'AuthRetryableFetchError') return true;
        try { await supabase.auth.signOut(); } catch { /* already invalid */ }
        this.clearLiveSession();
        return false;
      }
      this.setSession({
        isAuthenticated: true,
        userId: userData.user.id,
        email: userData.user.email || '',
        token: session.access_token,
      });
      return true;
    } catch {
      return this.getSession().isAuthenticated;
    }
  },

  async logout(): Promise<void> {
    const isLive = storageService.getAppMode() === 'live';
    if (isLive && isSupabaseConfigured()) {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.error(e);
      }
    }
    localStorage.removeItem(STORAGE_KEY_AUTH_LIVE);
    localStorage.removeItem(STORAGE_KEY_AUTH_DEMO);
    localStorage.removeItem('crafted_auth_session_v1');
    if (isLive) {
      localStorage.removeItem('crafted_live_current_user_v2');
    }
  },
};