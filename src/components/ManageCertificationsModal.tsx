import React, { useState } from 'react';
import { X, Award, Plus, Trash2, ShieldCheck } from 'lucide-react';
import { TradeStatus, UserProfile } from '../types';
import { storageService } from '../services/storage';
import { useTheme } from '../context/ThemeContext';
import { useCountryPack } from '../context/CountryContext';
import { credentialById, tradeStatusLabel, tradeStatusOptions } from '../config/countries';
import { applyTradeStatus, tradeStatusOf } from '../utils/tradeStatus';
import { supabaseService } from '../services/supabaseService';

interface ManageCertificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  onSave: (updated: UserProfile) => void;
}

export const ManageCertificationsModal: React.FC<ManageCertificationsModalProps> = ({
  isOpen,
  onClose,
  user,
  onSave,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const [hasSafePass, setHasSafePass] = useState(user.hasSafePass);
  const [safePassExpiry, setSafePassExpiry] = useState(user.safePassExpiry || '2028-09-15');
  const [solasId, setSolasId] = useState(user.solasId || '');
  const [apprenticePhase, setApprenticePhase] = useState(user.apprenticePhase || 1);
  const [tradeStatus, setTradeStatus] = useState<TradeStatus>(tradeStatusOf(user));
  const [yearsExperience, setYearsExperience] = useState<number>(user.yearsExperience || 0);
  const [trainedVia, setTrainedVia] = useState(user.trainedVia || '');
  const isApprentice = tradeStatus === 'apprentice';
  const [certifications, setCertifications] = useState<string[]>(
    user.certifications || []
  );
  const [newCert, setNewCert] = useState('');

  if (!isOpen) return null;

  const handleAddCert = () => {
    if (!newCert.trim()) return;
    if (!certifications.includes(newCert.trim())) {
      setCertifications([...certifications, newCert.trim()]);
    }
    setNewCert('');
  };

  const handleRemoveCert = (cert: string) => {
    setCertifications(certifications.filter((c) => c !== cert));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const keptRecords = (user.credentialRecords ?? []).filter(
      (r) => r.credentialId !== 'site_safety' && r.credentialId !== 'custom',
    );
    const updated: UserProfile = applyTradeStatus({
      ...user,
      yearsExperience: Math.max(0, Number(yearsExperience) || 0),
      trainedVia: trainedVia.trim() || undefined,
      hasSafePass,
      safePassExpiry,
      credentialRecords: [
        ...keptRecords,
        ...(hasSafePass ? [{ credentialId: 'site_safety', expiryDate: safePassExpiry }] : []),
        ...certifications
          .filter((c) => c.toLowerCase() !== (credentialById(pack, 'site_safety')?.label ?? '').toLowerCase())
          .map((c) => {
            const match = pack.credentials.find(
              (cred) => cred.label.toLowerCase() === c.toLowerCase() || (cred.legacyValue ?? '').toLowerCase() === c.toLowerCase(),
            );
            return match ? { credentialId: match.id } : { credentialId: 'custom', label: c };
          }),
      ],
      apprenticePhase: isApprentice ? apprenticePhase : user.apprenticePhase,
      solasId: isApprentice ? solasId.trim() || undefined : user.solasId,
      certifications,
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
            <Award className="w-5 h-5 text-amber-500" />
            <span>Trade Status, Certifications & Tickets</span>
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1 cursor-pointer rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
          {/* Safe Pass */}
          <div className={`p-3.5 rounded-2xl border space-y-2 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="modal-safepass"
                checked={hasSafePass}
                onChange={(e) => setHasSafePass(e.target.checked)}
                className="w-4 h-4 rounded border-slate-700 text-amber-500 focus:ring-amber-500"
              />
              <label htmlFor="modal-safepass" className="font-bold text-xs cursor-pointer">
                {(credentialById(pack, 'site_safety')?.label ?? '')} card (optional to list)
              </label>
            </div>
            {hasSafePass && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">{(credentialById(pack, 'site_safety')?.shortLabel ?? '')} Expiry Date</label>
                <input
                  type="date"
                  value={safePassExpiry}
                  onChange={(e) => setSafePassExpiry(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-1.5 text-xs ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
                />
              </div>
            )}
          </div>

          {/* Inclusive trade status: certification is optional, experience counts */}
          <div className={`p-3.5 rounded-2xl border space-y-3 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="font-bold text-xs" htmlFor="trade-status">Trade status</label>
              <span className="text-[10px] text-amber-500 font-semibold">{tradeStatusLabel(pack, tradeStatus)} · self-declared</span>
            </div>
            <select
              id="trade-status"
              value={tradeStatus}
              onChange={(e) => setTradeStatus(e.target.value as TradeStatus)}
              className={`min-h-[44px] w-full border rounded-xl px-3 py-2 text-xs ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
            >
              {tradeStatusOptions(pack).map((status) => (
                <option key={status.id} value={status.id}>{status.label}</option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400">
              {tradeStatusOptions(pack).find((status) => status.id === tradeStatus)?.description}. Every status gets full access to posts, jobs, marketplace, CV and stolen-gear alerts.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1" htmlFor="status-years">Years of experience</label>
                <input id="status-years" type="number" min="0" max="70" value={yearsExperience} onChange={(e) => setYearsExperience(Math.max(0, Number(e.target.value) || 0))} className={`min-h-[44px] w-full border rounded-xl px-3 py-2 text-xs ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`} />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1" htmlFor="status-trained-via">Trained via (optional)</label>
                <input id="status-trained-via" type="text" placeholder={pack.trainedViaPlaceholder} value={trainedVia} onChange={(e) => setTrainedVia(e.target.value)} className={`min-h-[44px] w-full border rounded-xl px-3 py-2 text-xs ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`} />
              </div>
            </div>
            {isApprentice && (
              <div className="pt-2 border-t border-slate-700/30 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{pack.apprenticeStageLabel}</label>
                  <select value={apprenticePhase} onChange={(e) => setApprenticePhase(Number(e.target.value))} className={`min-h-[44px] w-full border rounded-xl px-3 py-2 text-xs ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}>
                    {pack.apprenticeStages.map((stage) => <option key={stage.value} value={stage.value}>{stage.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Apprentice registration ID (optional, private)</label>
                  <input type="text" placeholder="Registration ID" value={solasId} onChange={(e) => setSolasId(e.target.value)} className={`min-h-[44px] w-full border rounded-xl px-3 py-2 text-xs font-mono ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`} />
                </div>
              </div>
            )}
          </div>

          {/* Custom Certifications Manager */}
          <div className={`p-3.5 rounded-2xl border space-y-2.5 ${isDark ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
            <label className="block text-xs font-bold flex items-center space-x-1.5">
              <Award className="w-4 h-4 text-amber-500" />
              <span>Optional site tickets & qualifications</span>
            </label>

            <div className="flex items-center space-x-2">
              <input
                type="text"
                placeholder="Add certification (e.g. Abrasive Wheels, MEWP, Confined Space)..."
                value={newCert}
                onChange={(e) => setNewCert(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCert();
                  }
                }}
                className={`flex-1 border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
              />
              <button
                type="button"
                onClick={handleAddCert}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 py-2 rounded-xl text-xs transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {certifications.map((cert) => (
                <span
                  key={cert}
                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border ${isDark ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{cert}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveCert(cert)}
                    className="text-slate-400 hover:text-red-400 ml-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-700/40">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-5 py-2 rounded-xl text-xs transition cursor-pointer shadow-md">
              Save status & tickets
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
