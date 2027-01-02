import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  Mail,
  User,
  Phone,
  MapPin,
  Briefcase,
  Sparkles,
  ArrowRight,
  CheckCircle,
  Wrench,
  Zap,
  Play,
  CheckCircle2,
  AlertTriangle,
  Database,
  Key,
  RefreshCw,
  Globe,
  Navigation,
  Settings,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { authService } from '../services/authService';
import { storageService } from '../services/storage';
import { UserProfile, TradeStatus, TradeType, GeoLocation } from '../types';
import { IRISH_LOCATIONS } from '../data/locations';
import { useTheme } from '../context/ThemeContext';
import { autoDetectLocation } from '../services/locationService';
import { APP_CONFIG } from '../config/appConfig';
import { getCountryPack, selectableCountryPacks, formatLocation, tradeStatusOptions, type CountryCode } from '../config/countries';
import { PickerSheet, PickerField, tradePickerGroups, locationPickerGroups } from './PickerSheet';

interface LoginPageProps {
  onLoginSuccess: (user: UserProfile) => void;
  /** From public /api/settings; defaults open (fail open). */
  registrationOpen?: boolean;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess, registrationOpen = true }) => {
  const { isDark } = useTheme();
  const [appMode, setAppMode] = useState<'demo' | 'live'>(APP_CONFIG.EDITION);
  const [authMode, setAuthMode] = useState<'signin' | 'register' | 'forgot'>('signin');
  const [resetSent, setResetSent] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    try {
      if (sessionStorage.getItem('crafted_session_expired')) {
        sessionStorage.removeItem('crafted_session_expired');
        return 'Your session expired — sign in again.';
      }
    } catch { /* ignore */ }
    return null;
  });

  // Registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regTrade, setRegTrade] = useState<TradeType | ''>('');
  const [picker, setPicker] = useState<null | 'trade' | 'location'>(null);
  const [regTradeStatus, setRegTradeStatus] = useState<TradeStatus>('experienced_tradesperson');
  const [regSupplier, setRegSupplier] = useState(false);
  const [regHomeowner, setRegHomeowner] = useState(false);
  const [regSupplierType, setRegSupplierType] = useState<'supplier'|'manufacturer'|'wholesaler'>('wholesaler');
  const [regCompany, setRegCompany] = useState(''); const [regWebsite, setRegWebsite] = useState('');
  const [regCategories, setRegCategories] = useState(''); const [regBrands, setRegBrands] = useState(''); const [regHours, setRegHours] = useState('');
  const regAccountType: 'personal' | 'business' | 'supplier' | 'homeowner' = regHomeowner ? 'homeowner' : regSupplier ? 'supplier' : regTradeStatus === 'employer_business' ? 'business' : 'personal';
  const [regPhase, setRegPhase] = useState(1);
  const [regBusinessCategory, setRegBusinessCategory] = useState<'contractor_employer' | 'tool_manufacturer' | 'material_supplier'>('contractor_employer');
  const [regCountry, setRegCountry] = useState<CountryCode>('IE');
  const regPack = getCountryPack(regCountry);
  const [regLocation, setRegLocation] = useState<GeoLocation>(IRISH_LOCATIONS[0]);
  const [regExperience, setRegExperience] = useState<number>(0);
  const [detectingRegGps, setDetectingRegGps] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = await authService.login(email, password, appMode);
    if (res.success && res.user) {
      onLoginSuccess(res.user);
    } else {
      setErrorMsg(res.error || 'Invalid credentials. Please check your email and password.');
    }
  };

  const handleDetectRegLocation = async () => {
    setDetectingRegGps(true);
    try {
      const res = await autoDetectLocation({ preferGps: true });
      setRegLocation(res.location);
    } catch {
      setErrorMsg('Could not detect GPS location. Please select your hub from the list.');
    } finally {
      setDetectingRegGps(false);
    }
  };

  const handleDemoLogin = (userId: string) => {
    const user = authService.loginAsDemoUser(userId);
    onLoginSuccess(user);
  };

  // Registration closed by an admin: keep people on sign-in.
  useEffect(() => {
    if (!registrationOpen) {
      setAuthMode((mode) => (mode === 'register' ? 'signin' : mode));
    }
  }, [registrationOpen]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registrationOpen) {
      setErrorMsg('Registration is currently closed. Existing members can sign in.');
      return;
    }
    if (!regName.trim() || !regEmail.trim()) {
      setErrorMsg('Please enter your name and email address.');
      return;
    }
    if (!regHomeowner && !regTrade) {
      setErrorMsg('Please select your trade.');
      return;
    }

    if (appMode === 'live' && regPassword.length < 8) {
      setErrorMsg('Please choose a password of at least 8 characters.');
      return;
    }
    try {
    const newUser = await authService.registerNewUser({
      name: regName.trim(),
      email: regEmail.trim(),
      password: regPassword.trim() || undefined,
      trade: (regHomeowner ? 'General Contractor' : regTrade) as TradeType,
      accountType: regAccountType,
      businessCategory: regAccountType === 'business' ? regBusinessCategory : undefined,
      supplierType: regSupplier ? regSupplierType : undefined, companyName: regSupplier ? (regCompany.trim() || regName.trim()) : undefined,
      website: regSupplier ? regWebsite.trim() : undefined,
      supplierCategories: regSupplier ? regCategories.split(',').map(s=>s.trim()).filter(Boolean) : undefined,
      brands: regSupplier ? regBrands.split(',').map(s=>s.trim()).filter(Boolean) : undefined,
      openingHours: regSupplier ? regHours.trim() : undefined,
      phone: regPhone.trim(),
      location: regLocation,
      yearsExperience: Number(regExperience),
      tradeStatus: regTradeStatus,
      apprenticePhase: regTradeStatus === 'apprentice' ? regPhase : undefined,
      countryCode: regCountry,
    }, appMode);

    onLoginSuccess(newUser);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed. Please try again.');
    }
  };

  // Demo users available for quick login
  const demoUsers = storageService.getUsers();

  return (
    <div className={`min-h-screen flex items-center justify-center p-4 py-10 transition-colors ${
      isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
    }`}>
      <div className="max-w-xl w-full space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20 mb-1">
            <Wrench className="w-8 h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">{APP_CONFIG.APP_NAME}</h1>
          <p className={`text-xs sm:text-sm ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
            {APP_CONFIG.APP_TAGLINE}
          </p>
        </div>

        {/* Card */}
        <div className={`rounded-3xl p-4 sm:p-8 border shadow-xl ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}>
          {/* Tab Switcher */}
          <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-800/40 border border-slate-700/50 mb-6">
            <button
              type="button"
              onClick={() => { setAuthMode('signin'); setErrorMsg(null); }}
              className={`py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                authMode === 'signin'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              disabled={!registrationOpen}
              title={registrationOpen ? undefined : 'Registration is currently closed'}
              onClick={() => { setAuthMode('register'); setErrorMsg(null); }}
              className={`py-2 rounded-xl text-xs font-bold transition min-h-[44px] ${
                !registrationOpen
                  ? 'text-slate-500 cursor-not-allowed opacity-60'
                  : authMode === 'register'
                    ? 'bg-amber-500 text-slate-950 shadow-sm cursor-pointer'
                    : 'text-slate-400 hover:text-white cursor-pointer'
              }`}
            >
              Register New Account
            </button>
          </div>

          {!registrationOpen && (
            <div className="mb-4 p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-semibold">
              Registration is currently closed. Existing members can sign in below — check back soon to join.
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 text-xs font-semibold">
              {errorMsg}
            </div>
          )}

          {authMode === 'forgot' ? (
            <form onSubmit={async (e) => {
              e.preventDefault(); setErrorMsg(null); setResetBusy(true);
              const res = await authService.requestPasswordReset(email);
              setResetBusy(false);
              if (res.success) setResetSent(true); else setErrorMsg(res.error || 'Could not send reset email.');
            }} className="space-y-4">
              <p className="text-xs">Enter your account email and we will send a password reset link.</p>
              <div>
                <label className="block text-xs font-semibold mb-1">Email Address</label>
                <input type="email" value={email} onChange={(e)=>setEmail(e.target.value)} required
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'}`} />
              </div>
              {resetSent && <p className="text-xs text-emerald-500 font-semibold">Reset link sent — check your email (including spam). The link brings you back here to set a new password.</p>}
              <button type="submit" disabled={resetBusy} className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black py-3 rounded-xl text-xs cursor-pointer min-h-[44px]">
                {resetBusy ? 'Sending…' : 'Send password reset link'}
              </button>
              <button type="button" onClick={()=>{setAuthMode('signin');setResetSent(false);setErrorMsg(null);}} className="w-full text-xs font-bold text-amber-500 hover:underline cursor-pointer min-h-[44px]">Back to sign in</button>
            </form>
          ) : authMode === 'signin' ? (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.ie"
                    className={`w-full pl-10 pr-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className={`w-full pl-10 pr-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                    required
                  />
                </div>
              </div>

              <div className="text-right">
                <button type="button" onClick={()=>{setAuthMode('forgot');setErrorMsg(null);}} className="text-xs font-bold text-amber-500 hover:underline cursor-pointer min-h-[44px] px-2">Forgot password?</button>
              </div>
              <button
                type="submit"
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3 rounded-xl text-xs transition cursor-pointer shadow-md flex items-center justify-center space-x-2"
              >
                <span>Sign In to {APP_CONFIG.APP_NAME}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {/* Quick Guest / Preview exploration for testing on device */}
              {APP_CONFIG.IS_DEMO && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const guest = authService.loginAsGuest();
                      onLoginSuccess(guest);
                    }}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer border flex items-center justify-center space-x-1.5 ${
                      isDark
                        ? 'bg-slate-800/60 hover:bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                        : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>Explore App in Preview / Guest Mode</span>
                  </button>
                </div>
              )}

              {/* Demo Persona Login - Only rendered when running the dedicated Demo build */}
              {APP_CONFIG.IS_DEMO && (
                <div className="pt-4 border-t border-slate-700/40 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Instant Demo Persona Login:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {demoUsers.map((usr) => (
                      <button
                        key={usr.id}
                        type="button"
                        onClick={() => handleDemoLogin(usr.id)}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center space-x-2.5 ${
                          isDark
                            ? 'bg-slate-800/60 border-slate-700/80 hover:border-amber-500/60 text-slate-200'
                            : 'bg-slate-50 border-slate-200 hover:border-amber-500 text-slate-800'
                        }`}
                      >
                        <img src={usr.avatar} alt={usr.name} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold truncate">{usr.name}</div>
                          <div className="text-[10px] text-amber-500 truncate">{usr.trade}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </form>
          ) : !registrationOpen ? (
            <div className="space-y-4 text-center py-4">
              <p className="text-sm font-semibold">Registration is currently closed.</p>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                Existing members can sign in. New registrations will reopen soon.
              </p>
              <button
                type="button"
                onClick={() => { setAuthMode('signin'); setErrorMsg(null); }}
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3 rounded-xl text-xs cursor-pointer min-h-[44px]"
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">I am joining as</label>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Account type">
                  <button type="button" role="radio" aria-checked={!regHomeowner}
                    onClick={() => setRegHomeowner(false)}
                    className={`rounded-xl border px-3 py-3 text-xs font-black min-h-[44px] ${!regHomeowner ? 'bg-amber-500 text-slate-950 border-amber-500' : isDark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-800'}`}>
                    Tradesperson / business
                  </button>
                  <button type="button" role="radio" aria-checked={regHomeowner}
                    onClick={() => { setRegHomeowner(true); setRegSupplier(false); }}
                    className={`rounded-xl border px-3 py-3 text-xs font-black min-h-[44px] ${regHomeowner ? 'bg-amber-500 text-slate-950 border-amber-500' : isDark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-800'}`}>
                    Homeowner / customer
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {regHomeowner
                    ? 'Find tradespeople, post job enquiries, message, and keep quotes/invoices and saved tradespeople. Upgrade anytime.'
                    : 'Full access for every trade status — Business Tools, jobs, classifieds and courses.'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Full Name</label>
                  <input
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Connor Kelly"
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Email Address</label>
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="connor@trades.ie"
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Create Password</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  <input
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="••••••••"
                    className={`w-full pl-10 pr-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                    required
                  />
                </div>
              </div>

              {!regHomeowner && (<>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Trade status</label>
                  <select
                    value={regTradeStatus}
                    onChange={(e) => setRegTradeStatus(e.target.value as TradeStatus)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  >
                    {tradeStatusOptions(regPack).map((status) => (
                      <option key={status.id} value={status.id}>{status.label}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-400">Every status gets full access — tickets are optional add-ons.</p>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Trade Discipline</label>
                  <PickerField
                    ariaLabel="Trade discipline"
                    valueLabel={regTrade || 'Select your trade'}
                    placeholder={!regTrade}
                    onClick={() => setPicker('trade')}
                  />
                  <PickerSheet
                    open={picker === 'trade'}
                    onClose={() => setPicker(null)}
                    title="Your trade"
                    groups={tradePickerGroups()}
                    selected={regTrade ? [regTrade] : []}
                    searchPlaceholder="Search trades…"
                    onApply={(v) => { if (v[0]) setRegTrade(v[0] as TradeType); }}
                  />
                </div>
              </div>

              {/* Supplier self-serve */}
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-3">
                <label className="flex items-center gap-2 text-xs font-black cursor-pointer min-h-[44px]">
                  <input type="checkbox" checked={regSupplier} onChange={(e)=>{setRegSupplier(e.target.checked); if(e.target.checked) setRegTradeStatus('employer_business');}} className="w-5 h-5" />
                  Supplier / Manufacturer / Wholesaler account — free profile + 1 free Standard feed ad
                </label>
                {regSupplier && (<div className="space-y-2">
                  <select aria-label="Supplier type" value={regSupplierType} onChange={(e)=>setRegSupplierType(e.target.value as any)} className={`w-full px-3 py-2.5 rounded-xl border text-xs ${isDark?'bg-slate-800 border-slate-700 text-white':'bg-slate-50 border-slate-300'}`}>
                    <option value="wholesaler">Wholesaler (e.g. electrical wholesaler)</option><option value="supplier">Supplier / merchant</option><option value="manufacturer">Manufacturer / brand</option>
                  </select>
                  {([['Company name',regCompany,setRegCompany,'e.g. Sligo Electrical Wholesale'],['Website',regWebsite,setRegWebsite,'https://…'],['Categories supplied (comma separated)',regCategories,setRegCategories,'Electrical, Lighting, Cable'],['Brands stocked (comma separated)',regBrands,setRegBrands,'Brand A, Brand B'],['Opening hours',regHours,setRegHours,'Mon–Fri 7:30–17:30, Sat 8–13']] as const).map(([label,val,set,ph])=>(
                    <div key={label}><label className="block text-[11px] font-semibold mb-1">{label}</label>
                    <input value={val} onChange={(e)=>set(e.target.value)} placeholder={ph} className={`w-full px-3 py-2.5 rounded-xl border text-xs ${isDark?'bg-slate-800 border-slate-700 text-white':'bg-slate-50 border-slate-300'}`} /></div>))}
                  <p className="text-[11px] text-slate-400">Free to start. Verified badge after admin approval. Upgrade anytime to Manufacturer Showcase €49.99/mo (founding discount may apply).</p>
                </div>)}
              </div>
              </>)}
              {regAccountType === 'business' && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Business Category</label>
                  <select
                    value={regBusinessCategory}
                    onChange={(e) => setRegBusinessCategory(e.target.value as typeof regBusinessCategory)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  >
                    <option value="contractor_employer">Contractor & Employer (Hiring site crews)</option>
                    <option value="tool_manufacturer">Tool Manufacturer (Power tools & equipment)</option>
                    <option value="material_supplier">Material Supplier (Building supplies & cables)</option>
                  </select>
                </div>
              )}

              {!regHomeowner && regTradeStatus === 'apprentice' && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Apprentice Phase</label>
                  <select value={regPhase} onChange={(e) => setRegPhase(Number(e.target.value))} className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'}`}>
                    {regPack.apprenticeStages.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Phone Number</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    pattern="[0-9+ ]*"
                    placeholder={`e.g. ${regPack.phone.example}`}
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 font-mono ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-500' : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
                    }`}
                    required
                  />
                </div>

                {!regHomeowner && (<div>
                  <label className="block text-xs font-semibold mb-1">Years on Site / Experience</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={regExperience}
                    onChange={(e) => setRegExperience(Math.max(0, parseInt(e.target.value) || 0))}
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 font-mono ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>)}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold">{regHomeowner ? "Your area" : "Location / Base of Operations"}</label>
                  <button
                    type="button"
                    onClick={handleDetectRegLocation}
                    disabled={detectingRegGps}
                    className="inline-flex items-center space-x-1 text-[11px] font-bold text-amber-500 hover:text-amber-400 cursor-pointer disabled:opacity-50"
                  >
                    <Navigation className={`w-3 h-3 ${detectingRegGps ? 'animate-spin' : ''}`} />
                    <span>{detectingRegGps ? 'Detecting GPS...' : 'Auto-Detect My GPS'}</span>
                  </button>
                </div>

                <select
                  aria-label="Country"
                  value={regCountry}
                  onChange={(e) => { const c = e.target.value as CountryCode; setRegCountry(c); setRegLocation(getCountryPack(c).locations[0]); }}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none focus:border-amber-500 mb-2 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                >
                  {selectableCountryPacks(import.meta.env as any).map((pack) => (
                    <option key={pack.code} value={pack.code}>{pack.name}</option>
                  ))}
                </select>
                <PickerField
                  ariaLabel="Location / base of operations"
                  valueLabel={`${formatLocation(regPack, regLocation)} (${regPack.name})`}
                  onClick={() => setPicker('location')}
                />
                <PickerSheet
                  open={picker === 'location'}
                  onClose={() => setPicker(null)}
                  title="Your area"
                  subtitle="Search by town or county."
                  groups={locationPickerGroups(regPack.locations)}
                  selected={[`${regLocation.town}|${regLocation.county}`]}
                  searchPlaceholder="Search town or county…"
                  onApply={(v) => {
                    if (!v[0]) return;
                    const [town, county] = v[0].split('|');
                    const found = regPack.locations.find((l) => l.town === town && l.county === county);
                    if (found) setRegLocation(found);
                  }}
                />

                <div className="flex items-center space-x-1.5 text-[11px] text-slate-400 pt-0.5">
                  <MapPin className="w-3 h-3 text-amber-500 shrink-0" />
                  <span className="truncate">
                    Current: <strong className="text-slate-200">{regLocation.town}</strong>, {regLocation.county} {regLocation.country ? `(${regLocation.country})` : ''}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3 rounded-xl text-xs transition cursor-pointer shadow-md flex items-center justify-center space-x-2"
              >
                <span>Register & Access Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {APP_CONFIG.IS_DEMO && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const guest = authService.loginAsGuest();
                      onLoginSuccess(guest);
                    }}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer border flex items-center justify-center space-x-1.5 ${
                      isDark
                        ? 'bg-slate-800/60 hover:bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                        : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>Explore App in Preview / Guest Mode</span>
                  </button>
                </div>
              )}
            </form>
          )}
        </div>

        <div className={`text-center text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
          Crafted • The Trade Network
        </div>
      </div>
    </div>
  );
};