import React, { useState } from 'react';
import { GraduationCap, HardHat, Briefcase, ArrowRight, MapPin, Award, Wrench, Hammer, History } from 'lucide-react';
import { GeoLocation, TradeStatus, TradeType, UserProfile } from '../types';
import { getCountryPack, selectableCountryPacks, formatLocation, tradeStatusLabel, tradeStatusOptions, type CountryCode } from '../config/countries';
import { applyTradeStatus, tradeStatusOf } from '../utils/tradeStatus';
import { useTheme } from '../context/ThemeContext';
import { landingTabForUserType, OnboardingUserType } from '../services/onboarding';
import { TabType } from './TabBar';
import { PickerSheet, PickerField, tradePickerGroups, locationPickerGroups } from './PickerSheet';

interface OnboardingFlowProps {
  user: UserProfile;
  onComplete: (updated: UserProfile, landingTab: TabType) => void;
}

const STATUS_ICONS: Record<TradeStatus, React.ElementType> = {
  apprentice: GraduationCap,
  qualified_tradesperson: Award,
  experienced_tradesperson: HardHat,
  self_taught_handyman: Wrench,
  labourer_general_operative: Hammer,
  retired_tradesperson: History,
  employer_business: Briefcase,
};

/**
 * First-run setup for new accounts only. Every step is skippable; the goal
 * is a relevant home tab and enough profile detail for local matching.
 */
export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({ user, onComplete }) => {
  const { isDark } = useTheme();
  const [step, setStep] = useState(0);
  const [userType, setUserType] = useState<OnboardingUserType>(tradeStatusOf(user));
  const [trade, setTrade] = useState<TradeType>(user.trade);
  const [location, setLocation] = useState<GeoLocation>(user.location || getCountryPack(user.countryCode).locations[0]);
  const [phase, setPhase] = useState<number>(user.apprenticePhase || 1);
  const [countryCode, setCountryCode] = useState<CountryCode>(user.countryCode || 'IE');
  const [picker, setPicker] = useState<null | 'trade' | 'location'>(null);
  const pack = getCountryPack(countryCode);

  const finish = (skipped = false) => {
    const updated: UserProfile = skipped
      ? { ...user, onboardingCompletedAt: new Date().toISOString() }
      : applyTradeStatus(
          {
            ...user,
            trade,
            location,
            apprenticePhase: userType === 'apprentice' ? phase : user.apprenticePhase,
            countryCode,
            onboardingCompletedAt: new Date().toISOString(),
          },
          userType,
        );
    onComplete(updated, landingTabForUserType(skipped ? user : userType));
  };

  const card = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const input = `w-full rounded-xl border px-3 py-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'}`;

  return (
    <div className={`flex min-h-screen items-center justify-center p-4 ${isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'}`}>
      <div className={`w-full max-w-xl rounded-3xl border p-6 shadow-xl sm:p-8 ${card}`} role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-500">Welcome to Crafted · Step {step + 1} of 3</p>
        <h1 id="onboarding-title" className="mt-1 text-xl font-black">
          {step === 0 ? 'What best describes you?' : step === 1 ? 'Your trade and area' : 'Nearly there'}
        </h1>
        <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
          This tunes your feed, jobs and stolen-gear alerts to people near you. Skip anything you like.
        </p>

        {step === 0 && (
          <div className="mt-5 max-h-[52vh] space-y-2 overflow-y-auto pr-1" role="radiogroup" aria-label="Trade status">
            {tradeStatusOptions(pack).map(({ id, label, description }) => {
              const Icon = STATUS_ICONS[id];
              return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={userType === id}
                onClick={() => setUserType(id)}
                className={`flex min-h-[56px] w-full items-center gap-3 rounded-2xl border p-4 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer ${userType === id ? 'border-amber-500 bg-amber-500/10' : isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-50'}`}
              >
                <Icon className="h-6 w-6 shrink-0 text-amber-500" aria-hidden />
                <span>
                  <span className="block text-sm font-bold">{label}</span>
                  <span className={`block text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>{description}</span>
                </span>
              </button>
              );
            })}
            <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              Every status gets the same feed, jobs, marketplace, CV and stolen-gear alerts. Tickets are optional add-ons.
            </p>
          </div>
        )}

        {step === 1 && (
          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="onboarding-country" className="mb-1 block text-xs font-semibold">Country</label>
              <select id="onboarding-country" value={countryCode} onChange={(e) => { const c = e.target.value as CountryCode; setCountryCode(c); setLocation(getCountryPack(c).locations[0]); }} className={input}>
                {selectableCountryPacks(import.meta.env as any).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="onboarding-trade" className="mb-1 block text-xs font-semibold">Trade</label>
              <PickerField ariaLabel="Trade" valueLabel={trade} onClick={() => setPicker('trade')} />
              <PickerSheet
                open={picker === 'trade'}
                onClose={() => setPicker(null)}
                title="Your trade"
                groups={tradePickerGroups()}
                selected={[trade]}
                searchPlaceholder="Search trades…"
                onApply={(v) => { if (v[0]) setTrade(v[0] as TradeType); }}
              />
            </div>
            <div>
              <label htmlFor="onboarding-location" className="mb-1 block text-xs font-semibold">{pack.regionLabel} / area</label>
              <PickerField
                ariaLabel={`${pack.regionLabel} / area`}
                valueLabel={formatLocation(pack, location)}
                onClick={() => setPicker('location')}
              />
              <PickerSheet
                open={picker === 'location'}
                onClose={() => setPicker(null)}
                title="Your area"
                subtitle="Search by town or county."
                groups={locationPickerGroups(pack.locations)}
                selected={[`${location.town}|${location.county}`]}
                searchPlaceholder="Search town or county…"
                onApply={(v) => {
                  if (!v[0]) return;
                  const [town, county] = v[0].split('|');
                  const found = pack.locations.find((l) => l.town === town && l.county === county);
                  if (found) setLocation(found);
                }}
              />
              <p className={`mt-1 flex items-center gap-1 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                <MapPin className="h-3 w-3 text-amber-500" aria-hidden />
                Jobs, classifieds and stolen-gear alerts are matched around this area. Exact location is never shown publicly.
              </p>
            </div>
            {userType === 'apprentice' && (
              <div>
                <label htmlFor="onboarding-phase" className="mb-1 block text-xs font-semibold">{pack.apprenticeStageLabel}</label>
                <select id="onboarding-phase" value={phase} onChange={(e) => setPhase(Number(e.target.value))} className={input}>
                  {pack.apprenticeStages.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className={`mt-5 space-y-2 rounded-2xl border p-4 text-sm ${isDark ? 'border-slate-700 bg-slate-800/60' : 'border-slate-200 bg-slate-50'}`}>
            <p><strong>Home tab:</strong> {userType === 'employer_business' ? 'Jobs — post your first role' : userType === 'apprentice' ? 'Courses — training for your phase' : 'Feed — tradespeople near you'}</p>
            <p><strong>Status:</strong> {tradeStatusLabel(pack, userType)}</p>
            <p><strong>Trade:</strong> {trade}{userType === 'apprentice' ? ` · ${pack.apprenticeStages.find(s=>s.value===phase)?.label || phase}` : ''}</p>
            <p><strong>Area:</strong> {formatLocation(pack, location)} ({pack.name})</p>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>You can change all of this later in your profile.</p>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => finish(true)} className="min-h-[44px] px-3 text-xs font-bold text-slate-400 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer">
            Skip setup
          </button>
          <div className="flex gap-2">
            {step > 0 && (
              <button type="button" onClick={() => setStep(step - 1)} className={`min-h-[44px] rounded-xl border px-4 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer ${isDark ? 'border-slate-700' : 'border-slate-300'}`}>
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (step < 2 ? setStep(step + 1) : finish())}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-500 px-5 text-xs font-black text-slate-950 transition hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 cursor-pointer"
            >
              {step < 2 ? 'Continue' : 'Start using Crafted'} <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
