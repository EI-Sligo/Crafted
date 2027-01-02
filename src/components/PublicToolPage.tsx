import React, { useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { AcceptanceStep } from './AcceptanceStep';
import { standardTerms } from '../utils/termsTemplates';
import { Star, Check } from 'lucide-react';

const input = 'c-input w-full px-3 py-2.5 text-sm min-h-[44px]';

/** Public, read-only share page: snag sign-off or review. No login. */
export const PublicToolPage: React.FC<{ token: string }> = ({ token }) => {
  const [doc, setDoc] = useState<any>(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState('');
  const [done, setDone] = useState('');
  const [pendingItem, setPendingItem] = useState<number | null>(null);

  useEffect(() => {
    supabase.rpc('get_shared_tool', { p_token: token }).then(async ({ data, error }) => {
      if (!error && data) { setDoc(data); return; }
      const pack = await supabase.rpc('get_shared_accountant_pack', { p_token: token });
      if (pack.error || !pack.data) setErr('This link is not available.');
      else setDoc(pack.data);
    });
  }, [token]);

  if (err) return <div className="min-h-screen flex items-center justify-center p-6 text-slate-700">{err}</div>;
  if (!doc) return <div className="min-h-screen flex items-center justify-center p-6 text-slate-500">Loading…</div>;

  const items: any[] = Array.isArray(doc.data?.items) ? doc.data.items
    : String(doc.data?.items || '').split('\n').filter(Boolean).map((text: string) => ({ text, status: 'open' }));
  const act = async (fn: string, args: any, okMsg: string) => {
    const { data, error } = await supabase.rpc(fn, { p_token: token, p_agreed: true, p_user_agent: navigator.userAgent, p_terms: doc.data?.terms || standardTerms(doc.kind), ...args });
    if (error || !data) setErr('That did not work — enter your name and try again.');
    else { setDone(okMsg); setDoc({ ...doc, status: okMsg }); }
  };
  return (
    <div className="min-h-screen bg-slate-100 p-4">
      <div className="max-w-xl mx-auto bg-white rounded-2xl shadow p-6 space-y-4 text-slate-900">
        <p className="text-xs font-bold text-amber-600">CRAFTED</p>
        <h1 className="text-xl font-black">{doc.title}</h1>
        <p className="text-sm text-slate-500">From {doc.ownerName}</p>
        {doc.kind === 'accountant_pack' && (
          <div className="space-y-3">
            <p className="text-sm text-slate-500">Accountant pack · {doc.data?.periodLabel} ({doc.data?.from} to {doc.data?.to}) · read-only</p>
            <div className="space-y-1.5">
              {(doc.data?.items || []).map((i: any) => (
                <p key={i.id} className="text-sm flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                  <span className="min-w-0"><b>{i.type}</b> · {i.title}<br /><span className="text-slate-500">{i.date}{i.detail ? ` · ${i.detail}` : ''}</span></span>
                  <span className="font-bold whitespace-nowrap">€{(Number(i.amount) || 0).toFixed(2)}</span>
                </p>
              ))}
            </div>
            <p className="text-sm">Invoices €{(Number(doc.data?.totals?.invoices) || 0).toFixed(2)} ·
              Receipts €{(Number(doc.data?.totals?.expenses) || 0).toFixed(2)} ·
              Jobs €{(Number(doc.data?.totals?.jobs) || 0).toFixed(2)} ·
              Timesheets €{(Number(doc.data?.totals?.timesheets) || 0).toFixed(2)}<br />
              <b>Net €{((Number(doc.data?.totals?.invoices) || 0) - (Number(doc.data?.totals?.expenses) || 0)).toFixed(2)}</b></p>
          </div>
        )}
        {doc.kind === 'snag' && (
          <>
            {doc.data?.job && <p className="text-sm"><b>Job:</b> {doc.data.job}</p>}
            {doc.data?.photo && <img src={doc.data.photo} alt="" className="w-full rounded-xl" />}
            <div className="space-y-2">
              {items.map((it: any, i: number) => (
                <div key={i} className="border rounded-xl p-3 space-y-2">
                  <p className="text-sm">{it.status === 'approved' || it.status === 'done' ? '✓' : '•'} {it.text}
                    <span className="text-slate-500"> · {it.status || 'open'}{it.approvedBy ? ` by ${it.approvedBy}` : ''}</span></p>
                  {it.photo && <img src={it.photo} alt="" className="w-full max-h-56 object-cover rounded-lg" />}
                  {it.status !== 'approved' && doc.status !== 'signed_off' && !done && (
                    <button className="rounded-xl bg-emerald-600 text-white font-bold px-3 py-2 min-h-[44px] text-sm"
                      onClick={() => setPendingItem(i)}>
                      Approve this item</button>)}
                </div>))}
            </div>
            {doc.status === 'signed_off'
              ? <p className="font-bold text-emerald-600">Signed off{doc.data?.signedOffBy ? ` by ${doc.data.signedOffBy}` : ''}. Thank you.</p>
              : <div className="space-y-2">
                  {done === 'item-approved' && <p className="font-bold text-emerald-600">Item approved — {doc.ownerName} has been notified. Refresh to see updated list.</p>}
                  {pendingItem !== null
                    ? <AcceptanceStep terms={doc.data?.terms || standardTerms('snag')} confirmLabel="Confirm — approve this item"
                        onConfirm={(n) => { void act('signoff_shared_snag_item', { p_index: pendingItem, p_name: n }, 'item-approved'); setPendingItem(null); }} />
                    : <AcceptanceStep terms={doc.data?.terms || standardTerms('snag')} confirmLabel="Confirm — sign off whole snag list"
                        onConfirm={(n) => void act('signoff_shared_snag', { p_name: n }, 'signed_off')} />}
                </div>}
          </>
        )}
        {doc.kind === 'variation' && (
          <div className="space-y-3">
            <p className="text-sm font-bold">Job variation / extra work — approval needed before proceeding</p>
            {doc.data?.job && <p className="text-sm"><b>Job:</b> {doc.data.job}</p>}
            {doc.data?.originalQuote && <p className="text-sm"><b>Original quote:</b> {doc.data.originalQuote}</p>}
            <p className="text-sm whitespace-pre-line">{doc.data?.description}</p>
            {doc.data?.photo && <img src={doc.data.photo} alt="" className="w-full rounded-xl" />}
            <p className="text-lg font-black">Price impact: €{(Number(doc.data?.priceImpact) || 0).toFixed(2)} ex VAT
              {doc.data?.vatRate ? ` (+${doc.data.vatRate}% VAT)` : ''}</p>
            {doc.status === 'approved' || done === 'approved'
              ? <p className="font-bold text-emerald-600">Approved — {doc.ownerName} has been notified and can proceed.</p>
              : doc.status === 'rejected' || done === 'rejected'
              ? <p className="font-bold text-red-600">Rejected — {doc.ownerName} has been notified.</p>
              : <AcceptanceStep terms={doc.data?.terms || standardTerms('variation')} confirmLabel="Confirm — approve extra"
                  onConfirm={(n) => void act('decide_shared_variation', { p_name: n, p_approve: true }, 'approved')}
                  secondaryLabel="Reject" onSecondary={(n) => void act('decide_shared_variation', { p_name: n, p_approve: false }, 'rejected')} />}
          </div>
        )}
        {doc.kind === 'review_request' && (
          done || doc.status === 'reviewed'
            ? <p className="font-bold text-emerald-600">Thanks for your review.</p>
            : <div className="space-y-3">
                <p className="text-sm">How was {doc.data?.job || 'the job'}?</p>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button key={s} aria-label={`${s} stars`} onClick={() => setRating(s)}
                      className={`text-3xl min-w-[44px] min-h-[44px] ${s <= rating ? '' : 'opacity-30'}`}><Star className="w-7 h-7 mx-auto" fill="currentColor"/></button>
                  ))}
                </div>
                <input className={input} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
                <textarea className={input} rows={3} placeholder="Your review" value={body} onChange={(e) => setBody(e.target.value)} />
                <button className="w-full rounded-xl bg-amber-500 text-slate-950 font-bold py-3 min-h-[44px]"
                  onClick={async () => {
                    const { data, error } = await supabase.rpc('submit_tool_review',
                      { p_token: token, p_rating: rating, p_name: name, p_body: body });
                    if (error || !data) setErr('Review could not be submitted (maybe already reviewed).');
                    else setDone('reviewed');
                  }}>Submit review</button>
              </div>
        )}
        {err && <p className="text-sm text-red-600">{err}</p>}
      </div>
    </div>
  );
};
