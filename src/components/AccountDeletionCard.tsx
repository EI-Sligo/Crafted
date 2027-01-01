import React, { useState } from 'react';
import { Trash2, Loader2, FileText } from 'lucide-react';
import { authService } from '../services/authService';
import { freshAuthHeaders, throwIfSessionExpired } from '../services/sessionToken';
import { APP_CONFIG } from '../config/appConfig';
import { useCountryPack } from '../context/CountryContext';
import { formatDistance } from '../config/countries';

interface AccountDeletionCardProps {
  isDark: boolean;
  onDeleted: () => void;
}

/**
 * Store-required account deletion (App Store 5.1.1(v) / Google Play).
 * Live edition: DELETE /api/account with the Supabase access token; the
 * server deletes the auth user and cascading profile/content.
 * Demo edition: clears local demo data only.
 */
export const AccountDeletionCard: React.FC<AccountDeletionCardProps> = ({ isDark, onDeleted }) => {
  const pack = useCountryPack();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      if (APP_CONFIG.IS_DEMO) {
        localStorage.clear();
        onDeleted();
        return;
      }
      const response = await fetch('/api/account', {
        method: 'DELETE',
        headers: await freshAuthHeaders(),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throwIfSessionExpired(response.status, body.error);
        throw new Error(body.error || `Account deletion failed (${response.status})`);
      }
      await authService.logout();
      onDeleted();
    } catch (err: any) {
      setError(err?.message || 'Account deletion failed. Please try again or contact support@crafted.ie.');
      setBusy(false);
    }
  };

  return (
    <div
      className={`rounded-2xl p-5 border shadow-sm space-y-3 ${
        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      <h3 className={`text-sm font-bold flex items-center space-x-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
        <FileText className="w-4 h-4 text-amber-500" />
        <span>Privacy, Terms &amp; Your Data</span>
        <span className="block text-[11px] opacity-70">{pack.legal.privacyHook}</span>
      </h3>
      <div className="flex flex-wrap gap-3 text-xs font-bold">
        <a href="./privacy.html" target="_blank" rel="noreferrer" className="text-amber-500 underline min-h-[44px] inline-flex items-center">
          Privacy Policy
        </a>
        <a href="./terms.html" target="_blank" rel="noreferrer" className="text-amber-500 underline min-h-[44px] inline-flex items-center">
          Terms of Service
        </a>
      </div>

      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="inline-flex items-center space-x-1.5 border border-red-600 text-red-500 hover:bg-red-600 hover:text-white font-bold px-4 rounded-xl text-xs transition cursor-pointer min-h-[44px]"
        >
          <Trash2 className="w-4 h-4" />
          <span>Delete my account</span>
        </button>
      ) : (
        <div className="space-y-3">
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            This permanently deletes your account, profile, posts, listings, messages and CV
            entries. Active subscriptions should be cancelled first in the billing portal. This
            cannot be undone. Type <strong>DELETE</strong> to confirm.
          </p>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Type DELETE"
            autoComplete="off"
            className={`w-full rounded-xl border px-3 py-3 text-sm min-h-[44px] ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
          {error && <p className="text-xs font-bold text-red-500">{error}</p>}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={typed !== 'DELETE' || busy}
              onClick={handleDelete}
              className="inline-flex items-center space-x-1.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white font-bold px-4 rounded-xl text-xs transition cursor-pointer min-h-[44px]"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              <span>Permanently delete</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setTyped('');
                setError(null);
              }}
              className={`font-bold px-4 rounded-xl text-xs transition cursor-pointer min-h-[44px] border ${
                isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'
              }`}
            >
              Keep my account
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
