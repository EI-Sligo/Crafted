import React, { useMemo, useState } from 'react';
import { X, FileText, Plus, Trash2 } from 'lucide-react';
import {
  AvailabilityStatus,
  CredentialRecord,
  GENERATION_APPRENTICESHIP_SECTORS,
  ProfileTestimonial,
  TradeStatus,
  TradeType,
  UserProfile,
  WorkHistoryItem,
} from '../types';
import { storageService } from '../services/storage';
import { supabaseService } from '../services/supabaseService';
import { useTheme } from '../context/ThemeContext';
import { useCountryPack } from '../context/CountryContext';
import { credentialsForTrades, tradeStatusOptions } from '../config/countries';
import { applyTradeStatus, tradeStatusOf } from '../utils/tradeStatus';
import { AVAILABILITY_LABELS, contactPreferencesOf, normalizeProfileCv } from '../utils/cv';
import { PickerSheet, PickerField, SelectedChips, tradePickerGroups } from './PickerSheet';

interface EditDigitalCvModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  onSave: (updated: UserProfile) => void;
}


/**
 * Full CV editor for every trade: headline, secondary trades, availability,
 * contact preferences, qualifications & tickets from the country-pack
 * catalogue (with expiry dates) plus free-text certs, skills, apprentice
 * block, external CV link and work history.
 */
export const EditDigitalCvModal: React.FC<EditDigitalCvModalProps> = ({
  isOpen,
  onClose,
  user,
  onSave,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const initial = useMemo(() => normalizeProfileCv(user, pack), [user, pack]);

  const [headline, setHeadline] = useState(initial.headline || '');
  const [tradeStatus, setTradeStatus] = useState<TradeStatus>(tradeStatusOf(initial));
  const [yearsExperience, setYearsExperience] = useState<number>(initial.yearsExperience || 0);
  const [trainedVia, setTrainedVia] = useState(initial.trainedVia || '');
  const [testimonials, setTestimonials] = useState<ProfileTestimonial[]>(initial.testimonials || []);
  const [newTestimonialName, setNewTestimonialName] = useState('');
  const [newTestimonialContext, setNewTestimonialContext] = useState('');
  const [newTestimonialQuote, setNewTestimonialQuote] = useState('');
  const [showTradePicker, setShowTradePicker] = useState(false);
  const [secondaryTrades, setSecondaryTrades] = useState<TradeType[]>(initial.secondaryTrades || []);
  const [availability, setAvailability] = useState<AvailabilityStatus>(initial.availability || 'not_specified');
  const [prefs, setPrefs] = useState(contactPreferencesOf(initial));
  const [skillsText, setSkillsText] = useState((initial.cvSkills || []).join(', '));
  const [records, setRecords] = useState<CredentialRecord[]>(initial.credentialRecords || []);
  const [customCert, setCustomCert] = useState('');
  const [cvLink, setCvLink] = useState(initial.cvLink || '');
  const [workHistory, setWorkHistory] = useState<WorkHistoryItem[]>(initial.workHistory || []);
  const [apprenticeEmployer, setApprenticeEmployer] = useState(initial.apprenticeEmployer || '');
  const [apprenticeHours, setApprenticeHours] = useState<string>(
    typeof initial.apprenticeHours === 'number' ? String(initial.apprenticeHours) : '',
  );
  const [apprenticePhase, setApprenticePhase] = useState<number>(initial.apprenticePhase || 1);

  const [newRole, setNewRole] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newPeriod, setNewPeriod] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newSummary, setNewSummary] = useState('');

  const catalogue = credentialsForTrades(pack, [user.trade, ...secondaryTrades]);
  const isApprentice = tradeStatus === 'apprentice';

  if (!isOpen) return null;

  const input = `w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`;
  const label = 'block text-xs font-semibold mb-1';

  const toggleSecondaryTrade = (trade: TradeType) => {
    setSecondaryTrades((prev) =>
      prev.includes(trade) ? prev.filter((t) => t !== trade) : [...prev, trade].slice(0, 3),
    );
  };

  const toggleCredential = (credentialId: string) => {
    setRecords((prev) =>
      prev.some((r) => r.credentialId === credentialId)
        ? prev.filter((r) => r.credentialId !== credentialId)
        : [...prev, { credentialId }],
    );
  };

  const setExpiry = (credentialId: string, expiryDate: string) => {
    setRecords((prev) =>
      prev.map((r) => (r.credentialId === credentialId ? { ...r, expiryDate: expiryDate || undefined } : r)),
    );
  };

  const addCustomCert = () => {
    const labelText = customCert.trim();
    if (!labelText) return;
    if (!records.some((r) => r.credentialId === 'custom' && (r.label ?? '').toLowerCase() === labelText.toLowerCase())) {
      setRecords([...records, { credentialId: 'custom', label: labelText }]);
    }
    setCustomCert('');
  };

  const handleAddWorkHistory = () => {
    if (!newRole.trim() || !newCompany.trim()) return;
    setWorkHistory([
      {
        id: `wh_${Date.now()}`,
        role: newRole.trim(),
        company: newCompany.trim(),
        period: newPeriod.trim() || 'Present',
        location: newLocation.trim(),
        summary: newSummary.trim(),
      },
      ...workHistory,
    ]);
    setNewRole('');
    setNewCompany('');
    setNewPeriod('');
    setNewLocation('');
    setNewSummary('');
  };

  const handleAddTestimonial = () => {
    if (!newTestimonialName.trim() || !newTestimonialQuote.trim()) return;
    setTestimonials([
      { id: `tm_${Date.now()}`, name: newTestimonialName.trim(), context: newTestimonialContext.trim() || undefined, quote: newTestimonialQuote.trim() },
      ...testimonials,
    ]);
    setNewTestimonialName('');
    setNewTestimonialContext('');
    setNewTestimonialQuote('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const siteSafety = records.find((r) => r.credentialId === 'site_safety');
    const updated: UserProfile = applyTradeStatus({
      ...user,
      headline: headline.trim() || undefined,
      yearsExperience: Math.max(0, Number(yearsExperience) || 0),
      trainedVia: trainedVia.trim() || undefined,
      testimonials,
      secondaryTrades,
      availability,
      contactPreferences: prefs,
      cvSkills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
      credentialRecords: records,
      // Keep legacy fields in sync for badges / older clients.
      hasSafePass: Boolean(siteSafety),
      safePassExpiry: siteSafety?.expiryDate || user.safePassExpiry,
      certifications: records.map((r) =>
        r.credentialId === 'custom'
          ? r.label ?? 'Custom qualification'
          : pack.credentials.find((c) => c.id === r.credentialId)?.legacyValue ??
            pack.credentials.find((c) => c.id === r.credentialId)?.label ??
            r.credentialId,
      ),
      cvLink: cvLink.trim() || undefined,
      workHistory,
      apprenticeEmployer: isApprentice ? apprenticeEmployer.trim() || undefined : user.apprenticeEmployer,
      apprenticeHours: isApprentice && apprenticeHours ? Math.max(0, parseInt(apprenticeHours, 10) || 0) : user.apprenticeHours,
      apprenticePhase: isApprentice ? apprenticePhase : user.apprenticePhase,
    }, tradeStatus);
    storageService.updateCurrentUser(updated);
    supabaseService.upsertProfile(updated).catch(() => undefined);
    onSave(updated);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className={`border rounded-3xl max-w-lg w-full p-6 shadow-2xl relative max-h-[92vh] flex flex-col ${isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
        <div className="flex items-center justify-between pb-3 border-b border-slate-700/40 mb-3">
          <h3 className="text-base font-black flex items-center space-x-2">
            <FileText className="w-5 h-5 text-amber-500" />
            <span>Edit CV & Portfolio</span>
          </h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-white p-1 cursor-pointer rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
          <div>
            <label className={label} htmlFor="cv-headline">Headline</label>
            <input
              id="cv-headline"
              type="text"
              placeholder={`e.g. ${user.trade} — domestic & commercial, ${pack.name}`}
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className={input}
            />
          </div>

          <fieldset className={`p-3.5 rounded-2xl border space-y-3 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <legend className="text-xs font-bold px-1">Trade status & experience</legend>
            <div>
              <label className={label} htmlFor="cv-trade-status">Trade status</label>
              <select id="cv-trade-status" value={tradeStatus} onChange={(e) => setTradeStatus(e.target.value as TradeStatus)} className={input}>
                {tradeStatusOptions(pack).map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
              </select>
              <p className="mt-1 text-[11px] text-slate-400">{tradeStatusOptions(pack).find((status) => status.id === tradeStatus)?.description}. Status is self-declared and never limits what you can do on Crafted.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className={label} htmlFor="cv-years">Years of experience</label>
                <input id="cv-years" type="number" min="0" max="70" value={yearsExperience} onChange={(e) => setYearsExperience(Math.max(0, Number(e.target.value) || 0))} className={input} />
              </div>
              <div>
                <label className={label} htmlFor="cv-trained-via">Trained via (optional)</label>
                <input id="cv-trained-via" type="text" placeholder={pack.trainedViaPlaceholder} value={trainedVia} onChange={(e) => setTrainedVia(e.target.value)} className={input} />
              </div>
            </div>
          </fieldset>

          <div>
            <span className={label}>Secondary trades (up to 3)</span>
            <PickerField
              ariaLabel="Choose secondary trades"
              valueLabel={secondaryTrades.length ? `${secondaryTrades.length} of 3 chosen` : 'Add secondary trades'}
              placeholder={secondaryTrades.length === 0}
              onClick={() => setShowTradePicker(true)}
            />
            <div className="pt-2">
              <SelectedChips
                values={secondaryTrades}
                onRemove={(t) => toggleSecondaryTrade(t as typeof secondaryTrades[number])}
                emptyLabel="Optional — other trades you also work in."
              />
            </div>
            <PickerSheet
              open={showTradePicker}
              onClose={() => setShowTradePicker(false)}
              title="Secondary trades"
              subtitle="Pick up to 3 other trades you work in."
              groups={tradePickerGroups([user.trade])}
              selected={secondaryTrades}
              multi
              max={3}
              searchPlaceholder="Search trades…"
              onApply={(values) => setSecondaryTrades(values as typeof secondaryTrades)}
            />
          </div>

          <div>
            <label className={label} htmlFor="cv-availability">Availability</label>
            <select
              id="cv-availability"
              value={availability}
              onChange={(e) => setAvailability(e.target.value as AvailabilityStatus)}
              className={input}
            >
              {(Object.keys(AVAILABILITY_LABELS) as AvailabilityStatus[]).map((a) => (
                <option key={a} value={a}>{AVAILABILITY_LABELS[a]}</option>
              ))}
            </select>
          </div>

          <fieldset className={`p-3.5 rounded-2xl border space-y-2 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <legend className="text-xs font-bold px-1">Contact preferences</legend>
            <p className="text-[11px] text-slate-400">Your phone and email stay private unless you choose to show them.</p>
            {([
              ['allowMessages', 'Allow Crafted messages'],
              ['showPhone', 'Show my phone number publicly'],
              ['showEmail', 'Show my email publicly'],
            ] as const).map(([key, text]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })}
                  className="h-5 w-5 shrink-0 rounded text-amber-500 focus:ring-amber-400"
                />
                <span>{text}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className={`p-3.5 rounded-2xl border space-y-2 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <legend className="text-xs font-bold px-1">Qualifications & tickets (optional)</legend>
            <p className="text-[11px] text-slate-400">
              Optional add-ons shown for {user.trade}{secondaryTrades.length ? ` + ${secondaryTrades.join(', ')}` : ''}. Leaving this blank never affects your CV completeness or access. Add expiry dates so renewals don't catch you out.
            </p>
            {catalogue.map((cred) => {
              const rec = records.find((r) => r.credentialId === cred.id);
              return (
                <div key={cred.id} className="flex min-h-[44px] items-center gap-2 flex-wrap">
                  <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-[180px]">
                    <input
                      type="checkbox"
                      checked={Boolean(rec)}
                      onChange={() => toggleCredential(cred.id)}
                      className="h-5 w-5 shrink-0 rounded text-amber-500 focus:ring-amber-400"
                    />
                    <span className="font-semibold">{cred.label}</span>
                  </label>
                  {rec && cred.hasExpiry && (
                    <input
                      type="date"
                      aria-label={`${cred.label} expiry date`}
                      value={rec.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(rec.expiryDate) ? rec.expiryDate : ''}
                      onChange={(e) => setExpiry(cred.id, e.target.value)}
                      className={`border rounded-lg px-2 py-1 text-[11px] ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
                    />
                  )}
                </div>
              );
            })}
            {records.filter((r) => r.credentialId === 'custom').map((r) => (
              <div key={r.label} className="flex items-center justify-between gap-2">
                <span className="font-semibold">{r.label}</span>
                <button
                  type="button"
                  aria-label={`Remove ${r.label}`}
                  onClick={() => setRecords(records.filter((x) => x !== r))}
                  className="text-slate-400 hover:text-red-400 p-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                placeholder="Other qualification / ticket"
                value={customCert}
                onChange={(e) => setCustomCert(e.target.value)}
                className={input}
              />
              <button type="button" onClick={addCustomCert} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 rounded-xl text-xs cursor-pointer shrink-0">
                Add
              </button>
            </div>
          </fieldset>

          <div>
            <label className={label} htmlFor="cv-skills">Skills (comma separated)</label>
            <input
              id="cv-skills"
              type="text"
              placeholder="e.g. First fix, Bathroom fitting, Reading drawings"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              className={input}
            />
          </div>

          {isApprentice && (
            <fieldset className={`p-3.5 rounded-2xl border space-y-2.5 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <legend className="text-xs font-bold px-1">Apprentice details</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className={label} htmlFor="cv-phase">{pack.apprenticeStageLabel}</label>
                  <select id="cv-phase" value={apprenticePhase} onChange={(e) => setApprenticePhase(Number(e.target.value))} className={input}>
                    {pack.apprenticeStages.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label} htmlFor="cv-hours">On-site hours (optional)</label>
                  <input id="cv-hours" type="number" min="0" value={apprenticeHours} onChange={(e) => setApprenticeHours(e.target.value)} className={input} />
                </div>
              </div>
              <div>
                <label className={label} htmlFor="cv-employer">Employer / sponsor</label>
                <input id="cv-employer" type="text" value={apprenticeEmployer} onChange={(e) => setApprenticeEmployer(e.target.value)} className={input} />
              </div>
            </fieldset>
          )}

          <fieldset className={`p-3.5 rounded-2xl border space-y-2.5 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <legend className="text-xs font-bold px-1">References & testimonials (optional)</legend>
            <p className="text-[11px] text-slate-400">Add a customer, employer or colleague reference. Testimonials are self-declared and shown as such.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="text" placeholder="Name" value={newTestimonialName} onChange={(e) => setNewTestimonialName(e.target.value)} className={input} />
              <input type="text" placeholder="Context (e.g. Homeowner, Sligo)" value={newTestimonialContext} onChange={(e) => setNewTestimonialContext(e.target.value)} className={input} />
            </div>
            <textarea rows={2} placeholder="What they said about your work…" value={newTestimonialQuote} onChange={(e) => setNewTestimonialQuote(e.target.value)} className={input} />
            <button type="button" onClick={handleAddTestimonial} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-1.5 rounded-xl text-xs transition cursor-pointer">Add testimonial</button>
            {testimonials.map((item) => (
              <div key={item.id} className={`p-3 rounded-xl border flex items-start justify-between gap-2 ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                <div><div className="font-bold text-xs">{item.name}{item.context ? ` · ${item.context}` : ''}</div><p className="text-xs text-slate-400">“{item.quote}”</p></div>
                <button type="button" aria-label={`Remove testimonial from ${item.name}`} onClick={() => setTestimonials(testimonials.filter((t) => t.id !== item.id))} className="text-slate-400 hover:text-red-400 p-1 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </fieldset>

          <div>
            <label className={label} htmlFor="cv-link">External CV link (optional)</label>
            <input
              id="cv-link"
              type="url"
              placeholder="https://… (PDF, LinkedIn, or web CV)"
              value={cvLink}
              onChange={(e) => setCvLink(e.target.value)}
              className={input}
            />
          </div>

          <div className={`p-3.5 rounded-2xl border space-y-2.5 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <h4 className="font-bold text-xs flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-amber-500" /> Add work history
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input type="text" placeholder="Role / job title" value={newRole} onChange={(e) => setNewRole(e.target.value)} className={input} />
              <input type="text" placeholder="Company / contractor" value={newCompany} onChange={(e) => setNewCompany(e.target.value)} className={input} />
              <input type="text" placeholder="Period (e.g. 2024 - Present)" value={newPeriod} onChange={(e) => setNewPeriod(e.target.value)} className={input} />
              <input type="text" placeholder="Location" value={newLocation} onChange={(e) => setNewLocation(e.target.value)} className={input} />
            </div>
            <textarea rows={2} placeholder="What you did on site…" value={newSummary} onChange={(e) => setNewSummary(e.target.value)} className={input} />
            <button type="button" onClick={handleAddWorkHistory} className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-1.5 rounded-xl text-xs transition cursor-pointer">
              Add to work history
            </button>
          </div>

          <div className="space-y-2">
            <h4 className="font-bold text-xs">Work history ({workHistory.length})</h4>
            {workHistory.map((item) => (
              <div key={item.id} className={`p-3 rounded-xl border flex items-start justify-between ${isDark ? 'bg-slate-800/40 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                <div>
                  <div className="font-bold text-xs">{item.role} · <span className="text-amber-500">{item.company}</span></div>
                  <div className="text-[10px] text-slate-400">{item.period}{item.location ? ` | ${item.location}` : ''}</div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${item.role} at ${item.company}`}
                  onClick={() => setWorkHistory(workHistory.filter((i) => i.id !== item.id))}
                  className="text-slate-400 hover:text-red-400 p-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className={`sticky bottom-0 flex items-center justify-end gap-2 border-t border-slate-700/40 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-3 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
            <button type="button" onClick={onClose} className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-5 py-2 rounded-xl text-xs transition cursor-pointer shadow-md">
              Save CV
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
