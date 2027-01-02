import React, { useEffect, useState } from 'react';
import { stripeService, type BillingDetails, type BillingInvoice } from '../services/stripeService';

/** Billing history: VAT invoice details + Stripe invoices/receipts.
 *  Download PDF, open hosted invoice, or email it to the business. */
export const BillingHistory: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const [invoices, setInvoices] = useState<BillingInvoice[] | null>(null);
  const [details, setDetails] = useState<BillingDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  const load = async () => {
    try {
      const [inv, det] = await Promise.all([stripeService.getInvoices(), stripeService.getBillingDetails()]);
      setInvoices(inv.invoices);
      setDetails(det.billing);
    } catch (e: any) {
      setError(e?.message || 'Could not load billing history.');
      setInvoices([]);
    }
  };
  useEffect(() => { void load(); }, []);

  const card = `rounded-xl p-4 border ${isDark ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-50 border-slate-200'}`;
  const input = `w-full min-h-[44px] px-3 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`;
  const btn = `inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-50 ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-slate-300 text-slate-800'}`;
  const money = (c: number, cur: string) => `${cur === 'EUR' ? '€' : cur + ' '}${(c / 100).toFixed(2)}`;

  const saveDetails = async () => {
    if (!details) return;
    setBusy('details'); setError(null); setNotice(null);
    try {
      const r = await stripeService.saveBillingDetails(details);
      setDetails(r.billing);
      setNotice(r.syncedToStripe ? 'Billing details saved and synced to Stripe — they will appear on your invoices.' : 'Billing details saved.');
    } catch (e: any) { setError(e?.message || 'Could not save billing details.'); }
    finally { setBusy(null); }
  };

  const emailInvoice = async (inv: BillingInvoice) => {
    const to = details?.email || '';
    setBusy(inv.id); setError(null); setNotice(null);
    try {
      const r = await stripeService.emailInvoice(inv.id, to || undefined);
      setNotice(`Invoice/receipt sent to ${r.email}.`);
    } catch (e: any) { setError(e?.message || 'Could not email that invoice.'); }
    finally { setBusy(null); }
  };

  const field = (label: string, key: keyof BillingDetails, placeholder = '') => (
    <label className="block">
      <span className="block text-[11px] font-bold uppercase tracking-wider mb-1 opacity-70">{label}</span>
      <input value={details?.[key] || ''} placeholder={placeholder} aria-label={label}
        onChange={(e) => setDetails((d) => (d ? { ...d, [key]: e.target.value } : d))} className={input} />
    </label>
  );

  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <div className="text-sm font-black">🧾 Billing history — invoices &amp; receipts</div>
          <p className="text-[11px] opacity-70 mt-0.5">Every payment gets a Stripe invoice/receipt. Download the PDF or email it to your business.</p>
        </div>
        <button type="button" className={btn} onClick={() => setShowDetails((v) => !v)} aria-expanded={showDetails}>
          {showDetails ? 'Hide invoice details' : 'VAT invoice details'}
        </button>
      </div>

      {error && <p className="text-xs font-bold text-red-500 mt-3">{error}</p>}
      {notice && <p className="text-xs font-bold text-emerald-500 mt-3">{notice}</p>}

      {showDetails && details && (
        <div className="mt-4 space-y-3">
          <p className="text-[11px] opacity-70">Business name, address and VAT number shown on your Stripe VAT invoices.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {field('Business / billing name', 'name', 'e.g. Murphy Electrical Ltd')}
            {field('Billing email', 'email', 'accounts@yourbusiness.ie')}
            {field('Address line 1', 'addressLine1')}
            {field('Address line 2', 'addressLine2')}
            {field('Town / city', 'city')}
            {field('Eircode / postcode', 'postcode')}
            {field('Country (2-letter)', 'country', 'IE')}
            {field('VAT number', 'vatNumber', 'IE1234567AB')}
          </div>
          <button type="button" disabled={busy === 'details'} onClick={() => void saveDetails()}
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer disabled:opacity-50">
            {busy === 'details' ? 'Saving…' : 'Save invoice details'}
          </button>
        </div>
      )}

      <div className="mt-4 space-y-2">
        {invoices === null ? (
          <p className="text-xs opacity-70">Loading invoices…</p>
        ) : invoices.length === 0 ? (
          <p className="text-xs opacity-70">No invoices yet — they appear here after your first payment, and a receipt is emailed automatically.</p>
        ) : invoices.map((inv) => (
          <div key={inv.id} className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
            <div className="flex-1 min-w-[160px]">
              <div className="text-xs font-black">{inv.description}</div>
              <div className="text-[11px] opacity-70">
                {inv.number ? `${inv.number} · ` : ''}{inv.date ? new Date(inv.date).toLocaleDateString('en-IE') : ''} · {inv.status}
              </div>
            </div>
            <div className="font-mono font-black text-sm">{money(inv.amountCents, inv.currency)}</div>
            {inv.pdfUrl && <a href={inv.pdfUrl} target="_blank" rel="noreferrer" className={btn}>⬇ PDF invoice</a>}
            {(inv.hostedUrl || inv.receiptUrl) && <a href={inv.hostedUrl || inv.receiptUrl || '#'} target="_blank" rel="noreferrer" className={btn}>View receipt</a>}
            <button type="button" disabled={busy === inv.id} onClick={() => void emailInvoice(inv)} className={btn}>
              {busy === inv.id ? 'Sending…' : `✉ Email${details?.email ? ` to ${details.email}` : ' receipt'}`}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
