import { GeoLocation, TradeStatus, TradeType, UserProfile } from '../types';
import { applyTradeStatus, deriveTradeStatus, isTradeStatus } from '../utils/tradeStatus';
import { storageService } from './storage';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { supabaseService } from './supabaseService';
import { IRISH_LOCATIONS } from '../data/locations';
import { APP_CONFIG } from '../config/appConfig';
import { getReferralSource, markOnboardingPending } from './onboarding';

const STORAGE_KEY_AUTH_DEMO = 'crafted_auth_session_demo_v2';
const STORAGE_KEY_AUTH_LIVE = 'crafted_auth_session_live_v2';

export interface AuthSession {
  isAuthenticated: boolean;
  userId: string;
  email: string;
  token: string;
}

export const authService = {
  getSession(): AuthSession {
    const isLive = storageService.getAppMode() === 'live';
    const authKey = isLive ? STORAGE_KEY_AUTH_LIVE : STORAGE_KEY_AUTH_DEMO;
    try {
      const raw = localStorage.getItem(authKey);
      if (raw) {
        return JSON.parse(raw);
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
              accountType: data.user.user_metadata?.accountType === 'business' ? 'business' : 'personal',
              hasSafePass: Boolean(data.user.user_metadata?.hasSafePass ?? false),
              safePassExpiry: '',
              hasCifBadge: false, // badges are granted after verification, never from client metadata
              avatar: data.user.user_metadata?.avatar || '',
              phone: data.user.user_metadata?.phone || '',
              email: data.user.email || email,
              location: (data.user.user_metadata?.location as GeoLocation) || IRISH_LOCATIONS[0],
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
      accountType: 'personal' | 'business';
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
      bio: `${data.name} — ${data.trade}.`,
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
      accountType: tradeStatus === 'employer_business' ? 'business' : 'personal',
      businessCategory: tradeStatus === 'employer_business' ? data.businessCategory || 'contractor_employer' : undefined,
      businessTier: 'standard',
      premiumTier: 'none', // paid tiers come from Stripe webhook entitlements only
      followingUserIds: [],
      followersCount: 0,
      userType: tradeStatus === 'employer_business' ? 'employer' : isApprentice ? 'apprentice' : 'tradesperson',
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
      const { data: authData, error } = await supabase.auth.signUp({
        email: data.email,
        password: data.password,
        options: {
          data: {
            name: data.name,
            trade: data.trade,
            accountType: data.accountType === 'business' ? 'business' : 'individual',
            phone: data.phone || '',
            town: data.location?.town || 'Dublin City',
            county: data.location?.county || 'Dublin',
            location: data.location,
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