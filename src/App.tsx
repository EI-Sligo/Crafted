import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { TabType, TabBar } from './components/TabBar';
import { Navbar } from './components/Navbar';
import { storageService, subscribeToStore } from './services/storage';
import { authService } from './services/authService';
import { stripeService } from './services/stripeService';
import { IRISH_LOCATIONS } from './data/locations';
import { GeoLocation, StolenGearAlert, UserProfile } from './types';
import { useTheme } from './context/ThemeContext';
import { autoDetectLocation } from './services/locationService';
import { APP_CONFIG } from './config/appConfig';
import { initPushNotifications } from './services/pushNotifications';
import { captureReferralFromUrl, landingTabForUserType, markOnboardingComplete, needsOnboarding } from './services/onboarding';
import { supabaseService } from './services/supabaseService';
import { isSupabaseConfigured, supabase } from './services/supabaseClient';
import { CountryProvider } from './context/CountryContext';
import { healLocation, townLevelLocation, shouldPersistLocation } from './utils/locationHeal';
import { SESSION_EXPIRED_EVENT } from './services/sessionToken';
import { getPublicSettings, type AdminSettings } from './services/adminService';

// Lazy-loaded major tab components for effective bundle splitting & faster load times
const FeedTab = lazy(() => import('./components/FeedTab').then((m) => ({ default: m.FeedTab })));
const MarketplaceTab = lazy(() => import('./components/MarketplaceTab').then((m) => ({ default: m.MarketplaceTab })));
const JobsTab = lazy(() => import('./components/JobsTab').then((m) => ({ default: m.JobsTab })));
const CoursesTab = lazy(() => import('./components/CoursesTab').then((m) => ({ default: m.CoursesTab })));
const MessagesTab = lazy(() => import('./components/MessagesTab').then((m) => ({ default: m.MessagesTab })));
const ProfileTab = lazy(() => import('./components/ProfileTab').then((m) => ({ default: m.ProfileTab })));
const DirectoryTab = lazy(() => import('./components/DirectoryTab').then((m) => ({ default: m.DirectoryTab })));

// Lazy-loaded authentication & secondary modals
const LoginPage = lazy(() => import('./components/LoginPage').then((m) => ({ default: m.LoginPage })));
const UserProfileModal = lazy(() => import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal })));
const StolenGearAlertModal = lazy(() => import('./components/StolenGearAlertModal').then((m) => ({ default: m.StolenGearAlertModal })));
const StripeCheckoutModal = lazy(() => import('./components/StripeCheckoutModal').then((m) => ({ default: m.StripeCheckoutModal })));
const BuildInfoModal = lazy(() => import('./components/BuildInfoModal').then((m) => ({ default: m.BuildInfoModal })));
const OnboardingFlow = lazy(() => import('./components/OnboardingFlow').then((m) => ({ default: m.OnboardingFlow })));
const PublicDocumentPage = lazy(() => import('./components/BusinessDocuments').then((m) => ({ default: m.PublicDocumentPage })));
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const ToolsTab = lazy(() => import('./components/ToolsTab').then((m) => ({ default: m.ToolsTab })));
const PublicToolPage = lazy(() => import('./components/PublicToolPage').then((m) => ({ default: m.PublicToolPage })));

const TabLoadingFallback: React.FC = () => (
  <div className="flex-1 w-full flex flex-col items-center justify-center min-h-[50vh] p-8 space-y-3">
    <div className="relative">
      <div className="w-9 h-9 border-2 border-amber-500/20 border-t-amber-500 rounded-full animate-spin" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="w-2 h-2 bg-amber-500 rounded-full animate-pulse" />
      </div>
    </div>
    <span className="text-[11px] font-semibold text-slate-400 tracking-wider uppercase">
      Loading TradeNet...
    </span>
  </div>
);

export default function App() {
  const { isDark } = useTheme();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(authService.getSession().isAuthenticated);
  // Live mode: don't trust localStorage until Supabase confirms the session.
  const [authChecking, setAuthChecking] = useState<boolean>(
    () => storageService.getAppMode() === 'live' && isSupabaseConfigured()
  );
  const [currentUser, setCurrentUser] = useState<UserProfile>(storageService.getCurrentUser());

  // Cached or initial location
  const cachedLocationPrefs = storageService.getLocationPrefs();
  const [currentLocation, setCurrentLocation] = useState<GeoLocation>(
    healLocation(cachedLocationPrefs?.location || currentUser.location) || IRISH_LOCATIONS[0]
  );
  const [activeTab, setActiveTab] = useState<TabType>(() => landingTabForUserType(currentUser));
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => needsOnboarding(currentUser));
  const [unreadCount, setUnreadCount] = useState<number>(storageService.getTotalUnreadMessages());
  const [activeChatConvId, setActiveChatConvId] = useState<string | null>(null);

  // GPS / Network Auto-location state
  const [isGpsAuto, setIsGpsAuto] = useState<boolean>(cachedLocationPrefs?.isAuto ?? false);
  const [locationSource, setLocationSource] = useState<string>(cachedLocationPrefs?.source || 'manual');
  const [locationMethodDesc, setLocationMethodDesc] = useState<string>('');
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsSuccessMessage, setGpsSuccessMessage] = useState<string | null>(null);

  // Selected user for profile modal & follow/bucket actions
  const [selectedUserProfile, setSelectedUserProfile] = useState<UserProfile | null>(null);

  // Modals state
  const [isStolenModalOpen, setIsStolenModalOpen] = useState(false);
  const [isReportingStolen, setIsReportingStolen] = useState(false);
  const [isBuildInfoOpen, setIsBuildInfoOpen] = useState(false);
  const [stripeItem, setStripeItem] = useState<{
    title: string;
    priceEuros: number;
    type: 'boost' | 'subscription' | 'job' | 'stolen';
    itemId?: string;
    productId?: string;
    billingInterval?: 'month' | 'year';
  } | null>(null);

  // Stolen radar alerts: derived from LIVE server alerts, never stale cache.
  const [liveStolenAlerts, setLiveStolenAlerts] = useState<StolenGearAlert[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    supabaseService.getStolenAlerts({ limit: 100, offset: 0 })
      .then((alerts) => { if (!cancelled) setLiveStolenAlerts(alerts); })
      .catch(() => { if (!cancelled) setLiveStolenAlerts(null); });
    return () => { cancelled = true; };
  }, [isStolenModalOpen, currentLocation.town]);
  const nearbyAlerts = storageService.getNearbyStolenAlerts(
    currentLocation, 50, liveStolenAlerts ?? undefined,
  );
  const [stripeBannerMsg, setStripeBannerMsg] = useState<string | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    (window.location.search.includes('password_recovery=true') || window.location.hash.includes('type=recovery'))
  );
  const [newPassword, setNewPassword] = useState('');
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  // Public settings (maintenance banner / registration open). Fail open:
  // defaults keep registration available if /api/settings is unreachable.
  const [publicSettings, setPublicSettings] = useState<AdminSettings>({
    registration_open: true,
    maintenance_banner: null,
  });
  const isAdminRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/admin' || window.location.pathname === '/admin/');

  useEffect(() => { captureReferralFromUrl(); }, []);

  useEffect(() => {
    let cancelled = false;
    getPublicSettings()
      .then((settings) => {
        if (!cancelled) setPublicSettings(settings);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  // Refresh the server-set admin/suspension flags on the cached profile
  // so the Profile "Admin Dashboard" link appears without re-login.
  useEffect(() => {
    if (!isAuthenticated || storageService.getAppMode() !== 'live' || !isSupabaseConfigured()) return;
    let cancelled = false;
    supabaseService
      .getProfileById(currentUser.id)
      .then((profile) => {
        if (cancelled || !profile) return;
        const cached = storageService.getCurrentUser();
        if (!cached || cached.id !== profile.id) return;
        const next = { ...cached };
        let changed = false;
        if (typeof profile.is_admin === 'boolean' && cached.is_admin !== profile.is_admin) {
          next.is_admin = profile.is_admin;
          changed = true;
        }
        if (typeof profile.is_suspended === 'boolean' && cached.is_suspended !== profile.is_suspended) {
          next.is_suspended = profile.is_suspended;
          changed = true;
        }
        if (changed) {
          storageService.updateCurrentUser(next);
          setCurrentUser(next);
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, currentUser.id]);

  // Session expired mid-use (e.g. stale token at checkout): route to
  // sign-in with a friendly message instead of raw auth errors.
  useEffect(() => {
    const onExpired = () => {
      authService.clearLiveSession();
      setIsAuthenticated(false);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  // Re-validate when returning to the app (tab visible / window focus),
  // throttled; an expired session goes to sign-in, network errors keep it.
  useEffect(() => {
    if (storageService.getAppMode() !== 'live' || !isSupabaseConfigured()) return;
    let last = 0;
    const revalidate = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      if (!authService.getSession().isAuthenticated) return;
      authService.validateLiveSession().then((valid) => {
        if (!valid) {
          try { sessionStorage.setItem('crafted_session_expired', '1'); } catch { /* ignore */ }
          setIsAuthenticated(false);
        }
      });
    };
    document.addEventListener('visibilitychange', revalidate);
    window.addEventListener('focus', revalidate);
    return () => {
      document.removeEventListener('visibilitychange', revalidate);
      window.removeEventListener('focus', revalidate);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (storageService.getAppMode() === 'live' && isSupabaseConfigured()) {
      authService.validateLiveSession().then((valid) => {
        if (cancelled) return;
        setIsAuthenticated(valid);
        if (valid) {
          const u = storageService.getCurrentUser();
          setCurrentUser(u);
          // Distances use currentLocation: heal/sync it from the profile
          // unless the user manually picked a different town.
          setCurrentLocation((prev) => {
            const prefs = storageService.getLocationPrefs();
            if (prefs?.isAuto) return healLocation(prev); // GPS effect below refreshes + persists
            if (prefs?.location) return healLocation(prefs.location); // manual override
            if (u.location) return healLocation(u.location);
            return healLocation(prev);
          });
        }
        setAuthChecking(false);
      });
      const { data: listener } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
        if (event === 'SIGNED_OUT') {
          authService.clearLiveSession();
          setIsAuthenticated(false);
        }
      });
      return () => { cancelled = true; listener.subscription.unsubscribe(); };
    }
    setAuthChecking(false);
  }, []);

  // Handle return from Stripe hosted checkout. The return URL grants
  // nothing: entitlements are applied server-side by the signature-verified
  // Stripe webhook. Here we only ask the server whether the session was
  // paid (owner-checked) to show an honest banner.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('stripe_success') === 'true') {
      const sessionId = params.get('session_id') || '';
      window.history.replaceState({}, document.title, window.location.pathname);
      if (!sessionId) return;
      stripeService
        .verifySession(sessionId)
        .then((result) => {
          setStripeBannerMsg(
            result.paid
              ? '✓ Payment confirmed — your placement will be live shortly.'
              : 'Payment not completed yet. If you were charged, it will activate once Stripe confirms.'
          );
          setTimeout(() => setStripeBannerMsg(null), 6000);
          if (result.paid) {
            // Refresh own profile so webhook-applied entitlements (e.g.
            // provider plan) lift paywalls without re-login. Webhook may
            // lag a few seconds, so retry once.
            const refreshProfile = () => {
              const me = storageService.getCurrentUser();
              if (!me?.id) return;
              supabaseService.getProfileById(me.id).then((fresh) => {
                if (fresh) { storageService.updateCurrentUser({ ...me, ...fresh }); setCurrentUser({ ...me, ...fresh }); }
              }).catch(() => {});
            };
            refreshProfile();
            setTimeout(refreshProfile, 4000);
          }
        })
        .catch(() => {
          setStripeBannerMsg('We could not confirm that payment yet. It will activate once Stripe confirms.');
          setTimeout(() => setStripeBannerMsg(null), 6000);
        });
    } else if (params.get('stripe_cancelled') === 'true') {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToStore(() => {
      const session = authService.getSession();
      setIsAuthenticated(session.isAuthenticated);
      setCurrentUser(storageService.getCurrentUser());
      setUnreadCount(storageService.getTotalUnreadMessages());
      if (session.isAuthenticated) setShowOnboarding(needsOnboarding(storageService.getCurrentUser()));
    });
    return () => unsubscribe();
  }, []);

  // Apply a detected/manual location everywhere it matters:
  // - currentLocation (precise GPS this session) drives distances,
  //   radar radius and the header town immediately;
  // - the profile (local + Supabase) gets the town-level version only,
  //   so DB town/coords finally match Auto GPS instead of staying on
  //   the registration default (Dublin) and filtering out local alerts.
  const applyLocation = (
    sessionLocation: GeoLocation,
    opts: { isAuto: boolean; source: string; methodDesc: string; persist: boolean }
  ) => {
    const townLoc = townLevelLocation(sessionLocation);
    setCurrentLocation(sessionLocation);
    setIsGpsAuto(opts.isAuto);
    setLocationSource(opts.source);
    setLocationMethodDesc(opts.methodDesc);
    storageService.saveLocationPrefs({ location: townLoc, isAuto: opts.isAuto, source: opts.source });
    const me = storageService.getCurrentUser();
    if (me?.id) {
      const updated = { ...me, location: townLoc };
      storageService.updateCurrentUser(updated);
      setCurrentUser(updated);
      if (opts.persist && storageService.getAppMode() === 'live' && isSupabaseConfigured()
          && authService.getSession().isAuthenticated) {
        supabaseService.updateProfileLocation(me.id, townLoc).catch((err) =>
          console.warn('[location] profile location sync failed:', err));
      }
    }
  };

  // Automatic location detection only after the user has opted in
  // (previously chose auto-detect). Never prompt for GPS/IP location
  // unprompted on first launch — consent first, especially on native
  // where the OS permission dialog would appear without context.
  // Runs once per signed-in user so the profile sync has a real account.
  const gpsSyncedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isAuthenticated || authChecking) return;
    const prefs = storageService.getLocationPrefs();
    if (!prefs?.isAuto) return;
    const me = storageService.getCurrentUser();
    if (!me?.id || gpsSyncedForRef.current === me.id) return;
    gpsSyncedForRef.current = me.id;
    setGpsLoading(true);
    autoDetectLocation({ gpsTimeoutMs: 10000 })
      .then((result) => {
        setGpsLoading(false);
        if (result.isAuto) {
          applyLocation(result.location, {
            isAuto: true,
            source: result.source,
            methodDesc: result.methodDescription,
            persist: shouldPersistLocation(result.source),
          });
          if (!shouldPersistLocation(result.source)) {
            setGpsError('GPS unavailable — showing approximate network location. Your profile town was not changed.');
          }
        }
      })
      .catch((err) => {
        setGpsLoading(false);
        console.warn('Initial auto-location detection error:', err);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, authChecking, currentUser.id]);

  // Push notifications (native): stolen-gear alerts open the radar,
  // message notifications jump to Messages. No-op on web.
  useEffect(() => {
    if (!isAuthenticated) return;
    void initPushNotifications((payload) => {
      if (payload.type === 'stolen') {
        setIsReportingStolen(false);
        setIsStolenModalOpen(true);
      } else if (payload.type === 'message') {
        setActiveTab('messages');
      }
    });
  }, [isAuthenticated]);

  const handleDetectGpsLocation = async () => {
    setGpsLoading(true);
    setGpsError(null);
    setGpsSuccessMessage(null);

    try {
      const result = await autoDetectLocation({ preferGps: true, gpsTimeoutMs: 12000 });
      setGpsLoading(false);
      if (!result.isAuto) {
        setGpsError('Could not retrieve location via GPS or Network. Please pick your town from the list.');
        return;
      }
      applyLocation(result.location, {
        isAuto: true,
        source: result.source,
        methodDesc: result.methodDescription,
        persist: shouldPersistLocation(result.source),
      });
      setGpsSuccessMessage(
        shouldPersistLocation(result.source)
          ? `Auto-detected: ${result.townLocation.town}, Co. ${result.townLocation.county} — profile updated`
          : `Approximate network location: ${result.townLocation.town} (GPS unavailable, profile not changed)`
      );
      setTimeout(() => setGpsSuccessMessage(null), 5000);
    } catch {
      setGpsLoading(false);
      setGpsError('Could not retrieve location via GPS or Network. Please pick your town from the list.');
    }
  };

  const handleLocationChange = (newLoc: GeoLocation) => {
    // Manual pick overrides Auto GPS and persists to the profile.
    gpsSyncedForRef.current = storageService.getCurrentUser()?.id || null;
    setGpsError(null);
    setGpsSuccessMessage(null);
    applyLocation(newLoc, {
      isAuto: false,
      source: 'manual',
      methodDesc: 'Manually selected',
      persist: true,
    });
  };

  const handleOpenChatWithItem = (conversationId: string) => {
    setActiveChatConvId(conversationId);
    setActiveTab('messages');
  };

  const handleOpenUserProfile = (user: UserProfile) => {
    setSelectedUserProfile(user);
  };

  const maintenanceBanner = publicSettings.maintenance_banner ? (
    <div className="w-full bg-amber-500 text-slate-950 py-2.5 px-4 text-xs font-bold text-center shadow-md" role="status">
      {publicSettings.maintenance_banner}
    </div>
  ) : null;

  // /admin renders the lazy admin dashboard instead of the main app.
  // The dashboard itself shows sign-in / access-denied states; the
  // server enforces admin-only access on every /api/admin/* call.
  // Public share links (documents, snag sign-off, reviews): no login.
  const docToken = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('doc') : null;
  if (docToken) return (<Suspense fallback={<TabLoadingFallback />}><PublicDocumentPage token={docToken} /></Suspense>);
  const toolToken = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tool') : null;
  if (toolToken) return (<Suspense fallback={<TabLoadingFallback />}><PublicToolPage token={toolToken} /></Suspense>);

  if (isAdminRoute) {
    if (authChecking) return <TabLoadingFallback />;
    return (
      <>
        {maintenanceBanner}
        <Suspense fallback={<TabLoadingFallback />}>
          <AdminDashboard isAuthenticated={isAuthenticated} />
        </Suspense>
      </>
    );
  }

  // If not authenticated, render Login & Registration screen
  if (passwordRecovery) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-4 ${isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'}`}>
        <form className={`max-w-md w-full rounded-3xl p-6 border shadow-xl space-y-4 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}
          onSubmit={async (e) => {
            e.preventDefault(); setRecoveryBusy(true); setRecoveryMsg(null);
            const res = await authService.updatePassword(newPassword);
            setRecoveryBusy(false);
            if (res.success) {
              setRecoveryMsg('Password updated — you can now sign in with your new password.');
              window.history.replaceState({}, document.title, window.location.pathname);
              setTimeout(() => setPasswordRecovery(false), 1500);
            } else setRecoveryMsg(res.error || 'Could not update password. The reset link may have expired — request a new one from the sign-in screen.');
          }}>
          <h1 className="text-xl font-black">Set a new password</h1>
          <label className="block text-xs font-semibold">New password (at least 8 characters)</label>
          <input type="password" value={newPassword} onChange={(e)=>setNewPassword(e.target.value)} required minLength={8}
            className={`w-full px-3 py-2.5 rounded-xl border text-xs ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'}`} />
          {recoveryMsg && <p className="text-xs font-semibold">{recoveryMsg}</p>}
          <button type="submit" disabled={recoveryBusy} className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black py-3 rounded-xl text-xs cursor-pointer min-h-[44px]">
            {recoveryBusy ? 'Updating…' : 'Update password'}
          </button>
          <button type="button" onClick={()=>setPasswordRecovery(false)} className="w-full text-xs font-bold text-amber-500 hover:underline cursor-pointer min-h-[44px]">Back to sign in</button>
        </form>
      </div>
    );
  }

  if (authChecking) return <TabLoadingFallback />;

  if (!isAuthenticated) {
    return (
      <>
      {maintenanceBanner}
      <CountryProvider countryCode={currentUser.countryCode || currentUser.location?.countryCode}>
      <Suspense fallback={<TabLoadingFallback />}>
        <LoginPage
          registrationOpen={publicSettings.registration_open}
          onLoginSuccess={(user) => {
            setCurrentUser(user);
            const prefs = storageService.getLocationPrefs();
            if (!prefs?.isAuto) {
              setCurrentLocation(healLocation(prefs?.location || user.location) || IRISH_LOCATIONS[0]);
              setIsGpsAuto(false);
            }
            setIsAuthenticated(true);
            setActiveTab(landingTabForUserType(user));
            setShowOnboarding(needsOnboarding(user));
          }}
        />
      </Suspense>
      </CountryProvider>
      </>
    );
  }

  if (showOnboarding) {
    return (
      <>
      {maintenanceBanner}
      <CountryProvider countryCode={currentUser.countryCode || currentUser.location?.countryCode}>
      <Suspense fallback={<TabLoadingFallback />}>
        <OnboardingFlow
          user={currentUser}
          onComplete={(updated, landingTab) => {
            markOnboardingComplete(updated.id);
            storageService.updateCurrentUser(updated);
            setCurrentUser(updated);
            setCurrentLocation(updated.location);
            setActiveTab(landingTab);
            setShowOnboarding(false);
            if (APP_CONFIG.IS_LIVE && isSupabaseConfigured()) {
              void supabaseService.upsertProfile(updated).catch(() => undefined);
            }
          }}
        />
      </Suspense>
      </CountryProvider>
      </>
    );
  }

  const isHomeowner = currentUser.accountType === 'homeowner';
  const renderActiveTabContent = () => {
    // Homeowners have no Feed/Courses/Business Tools unless they upgrade.
    if (isHomeowner && ['feed', 'courses', 'tools'].includes(activeTab)) {
      return (
        <DirectoryTab currentUser={currentUser} currentLocation={currentLocation}
          onOpenUserProfile={handleOpenUserProfile}
          onMessage={(u) => handleOpenChatWithItem(storageService.startOrOpenConversationWithUser(u, { tag: 'Job enquiry', type: 'general' }))} />
      );
    }
    switch (activeTab) {
      case 'find':
        return (
          <DirectoryTab currentUser={currentUser} currentLocation={currentLocation}
            onOpenUserProfile={handleOpenUserProfile}
            onMessage={(u) => handleOpenChatWithItem(storageService.startOrOpenConversationWithUser(u, { tag: 'Job enquiry', type: 'general' }))} />
        );
      case 'feed':
        return (
          <FeedTab
            currentUser={currentUser}
            currentLocation={currentLocation}
            onOpenUserProfile={handleOpenUserProfile}
            onOpenConversation={handleOpenChatWithItem}
            onTriggerStripeCheckout={(item) => setStripeItem(item)}
          />
        );
      case 'marketplace':
        return (
          <MarketplaceTab
            currentUser={currentUser}
            currentLocation={currentLocation}
            onOpenChatWithItem={handleOpenChatWithItem}
            onOpenUserProfile={handleOpenUserProfile}
            onTriggerStripeCheckout={(item) => setStripeItem(item)}
          />
        );
      case 'jobs':
        return (
          <JobsTab
            currentUser={currentUser}
            currentLocation={currentLocation}
            onOpenChatWithJob={handleOpenChatWithItem}
            onOpenUserProfile={handleOpenUserProfile}
            onTriggerStripeCheckout={(item) => setStripeItem(item)}
          />
        );
      case 'courses':
        return (
          <CoursesTab
            currentUser={currentUser}
            currentLocation={currentLocation}
            onOpenUserProfile={handleOpenUserProfile}
            onTriggerStripeCheckout={(item) => setStripeItem(item)}
            onMessageProvider={(course) => {
              const convId = storageService.startOrOpenConversationWithUser(
                {
                  id: course.providerId,
                  name: course.providerName,
                  avatar: course.providerAvatar,
                  trade: currentUser.trade,
                } as UserProfile,
                { tag: course.title, type: 'general' },
              );
              handleOpenChatWithItem(convId);
            }}
          />
        );
      case 'messages':
        return (
          <MessagesTab
            currentUser={currentUser}
            initialConversationId={activeChatConvId}
            onSelectConversation={(id) => setActiveChatConvId(id)}
          />
        );
      case 'tools':
        return <ToolsTab currentUser={currentUser} currentLocation={currentLocation} />;
      case 'profile':
        return (
          <ProfileTab
            currentUser={currentUser}
            currentLocation={currentLocation}
            onTriggerStripeCheckout={(item) => setStripeItem(item)}
            onOpenUserProfile={handleOpenUserProfile}
            onOpenConversation={handleOpenChatWithItem}
            isGpsAuto={isGpsAuto}
            onDetectGpsLocation={handleDetectGpsLocation}
            gpsLoading={gpsLoading}
            locationMethodDesc={locationMethodDesc}
            onLogout={() => {
              authService.logout();
              setIsAuthenticated(false);
            }}
            onNavigateFind={() => setActiveTab('find')}
          />
        );
      default:
        return (
          <FeedTab
            currentUser={currentUser}
            currentLocation={currentLocation}
            onOpenUserProfile={handleOpenUserProfile}
            onOpenConversation={handleOpenChatWithItem}
            onTriggerStripeCheckout={(item) => setStripeItem(item)}
          />
        );
    }
  };

  return (
    <CountryProvider countryCode={currentUser.countryCode || currentUser.location?.countryCode}>
    <div
      className={`min-h-screen flex flex-col font-sans selection:bg-amber-500 selection:text-slate-950 transition-colors pb-[calc(5rem+env(safe-area-inset-bottom))] ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {maintenanceBanner}
      {/* Global Navbar */}
      <Navbar
        currentUser={currentUser}
        currentLocation={currentLocation}
        onLocationChange={handleLocationChange}
        nearbyAlertsCount={nearbyAlerts.length}
        onOpenStolenAlerts={() => {
          setIsReportingStolen(false);
          setIsStolenModalOpen(true);
        }}
        onOpenReportStolen={() => {
          setIsReportingStolen(true);
          setIsStolenModalOpen(true);
        }}
        isMobileFrameMode={false}
        onToggleFrameMode={() => {}}
        onOpenBuildInfo={() => setIsBuildInfoOpen(true)}
        isGpsAuto={isGpsAuto}
        onDetectGpsLocation={handleDetectGpsLocation}
        gpsLoading={gpsLoading}
        gpsError={gpsError}
        locationMethodDesc={locationMethodDesc}
        gpsSuccessMessage={gpsSuccessMessage}
        onNavigateToProfile={() => setActiveTab('profile')}
        onNavigateToMessages={() => setActiveTab('messages')}
        onNavigateToJobs={() => setActiveTab('jobs')}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onOpenConversation={handleOpenChatWithItem}
        onLogout={() => {
          authService.logout();
          setIsAuthenticated(false);
        }}
      />

      {/* Main Responsive Container */}
      <main className="flex-1 flex flex-col items-center justify-start w-full">
        {stripeBannerMsg && (
          <div className="w-full bg-emerald-600 text-white py-2.5 px-4 text-xs font-bold flex items-center justify-center space-x-2 shadow-md">
            <span>{stripeBannerMsg}</span>
          </div>
        )}
        <div className="w-full flex-1 flex flex-col">
          <Suspense fallback={<TabLoadingFallback />}>
            <div className="flex-1 w-full">{renderActiveTabContent()}</div>
          </Suspense>
        </div>
      </main>

      {/* Fixed Bottom Tab Bar locked to viewport */}
      <div className="fixed bottom-0 left-0 right-0 z-40 w-full">
        <TabBar
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            if (tab !== 'messages') setActiveChatConvId(null);
          }}
          unreadCount={unreadCount}
          hasSafePass={currentUser.hasSafePass}
          isHomeowner={isHomeowner}
        />
      </div>

      {/* Modals wrapped in Suspense for zero initial bundle overhead */}
      <Suspense fallback={null}>
        {/* User Profile & Follow / Custom Bucket Modal */}
        {selectedUserProfile && (
          <UserProfileModal
            isOpen={Boolean(selectedUserProfile)}
            user={selectedUserProfile}
            currentUser={currentUser}
            onClose={() => setSelectedUserProfile(null)}
            onOpenDirectMessage={(targetUser: UserProfile) => {
              setSelectedUserProfile(null);
              const convId = storageService.startOrOpenConversationWithUser(targetUser, {
                tag: 'Direct Chat',
                type: 'general',
              });
              handleOpenChatWithItem(convId);
            }}
          />
        )}

        {/* Stolen Gear Red Alert Modal */}
        {isStolenModalOpen && (
          <StolenGearAlertModal
            isOpen={isStolenModalOpen}
            onClose={() => setIsStolenModalOpen(false)}
            currentUser={currentUser}
            currentLocation={currentLocation}
            isReportingMode={isReportingStolen}
            onCloseReportMode={() => setIsReportingStolen(false)}
            onTriggerStripeCheckout={(item) => setStripeItem(item)}
          />
        )}

        {/* Stripe SaaS Checkout Modal */}
        {stripeItem && (
          <StripeCheckoutModal
            isOpen={Boolean(stripeItem)}
            onClose={() => setStripeItem(null)}
            item={stripeItem}
            onSuccess={() => {
              setCurrentUser(storageService.getCurrentUser());
            }}
          />
        )}

        {/* Architecture & Local Build Docs Modal */}
        {isBuildInfoOpen && (
          <BuildInfoModal
            isOpen={isBuildInfoOpen}
            onClose={() => setIsBuildInfoOpen(false)}
          />
        )}

      </Suspense>
    </div>
    </CountryProvider>
  );
}
