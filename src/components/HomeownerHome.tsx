import React, { useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { toolsService } from '../services/toolsService';
import type { UserProfile } from '../types';
import { computeTotals } from '../utils/businessDocuments';

const input = 'c-input w-full px-3 py-2.5 text-sm min-h-[44px]';
const btn = 'c-btn-primary px-4 py-2.5 min-h-[44px] text-sm';
const btn2 = 'c-btn-secondary px-3 py-2 min-h-[44px] text-sm';
const card = 'c-card p-4 sm:p-5 space-y-3';
const eur = (n: number) => `€${(Number(n) || 0).toFixed(2)}`;

/** Homeowner account home: enquiries, received documents, saved, reviews. */
export const HomeownerHome: React.FC<{
  currentUser: UserProfile;
  onFind: () => void;
  onUpgraded: () => void;
}> = ({ currentUser, onFind, onUpgraded }) => {
  const [enquiries, setEnquiries] = useState<any[]>([]);
  const [received, setReceived] = useState<any[]>([]);
  const [saved, setSaved] = useState<any[]>([]);
  const [myReviews, setMyReviews] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ trade: '', title: '', description: '', town: currentUser.location?.town || '', county: currentUser.location?.county || '', budget: '' });

  const load = async () => {
    try {
      const [enq, rec, sav, rev] = await Promise.all([
        supabase.from('job_enquiries').select('*').eq('homeowner_id', currentUser.id)
          .order('created_at', { ascending: false }),
        toolsService.receivedDocuments(),
        supabase.from('saved_tradespeople').select('saved_id').eq('owner_id', currentUser.id),
        supabase.from('tool_reviews').select('id,rating,body,created_at,owner_reply')
          .eq('reviewer_id', currentUser.id).order('created_at', { ascending: false }),
      ]);
      setEnquiries(enq.data || []);
      setReceived(rec);
      setMyReviews(rev.data || []);
      const ids = (sav.data || []).map((r: any) => r.saved_id);
      if (ids.length) {
        const { data } = await supabase.from('public_profiles')
          .select('id,name,trade,town,county,company_name').in('id', ids);
        setSaved(data || []);
      } else setSaved([]);
    } catch (e: any) { setMsg(e.message || 'Could not load your account.'); }
  };
  useEffect(() => { void load(); }, [currentUser.id]);

  const postEnquiry = async () => {
    if (!form.title.trim() || !form.trade.trim()) { setMsg('Add a trade and a job title.'); return; }
    const { error } = await supabase.from('job_enquiries').insert({
      homeowner_id: currentUser.id, homeowner_name: currentUser.name, ...form,
    });
    if (error) { setMsg(error.message); return; }
    setForm({ ...form, trade: '', title: '', description: '', budget: '' });
    setMsg('Job enquiry posted — tradespeople can see it in Jobs and message you.');
    await load();
  };

  const upgrade = async (to: 'individual' | 'business') => {
    if (!confirm(to === 'business'
      ? 'Upgrade to a business account? Business Tools and provider features unlock.'
      : 'Upgrade to a tradesperson account? Business Tools unlock.')) return;
    const { data, error } = await supabase.rpc('upgrade_my_account', { p_to: to });
    if (error || !data) { setMsg(error?.message || 'Upgrade failed.'); return; }
    setMsg('Account upgraded — reload to see Business Tools.');
    onUpgraded();
  };

  return (
    <div className="space-y-4">
      <div className={card}>
        <h2 className="font-black">Homeowner account</h2>
        <p className="text-sm c-muted">
          Find tradespeople, post a job enquiry, message, and keep quotes, invoices,
          reviews and saved tradespeople in one place.
        </p>
        <button className={btn} onClick={onFind}>Find a tradesperson</button>
      </div>

      <div className={card}>
        <h3 className="font-black">Post a job enquiry</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block"><span className="c-label">Trade needed</span>
            <input className={input} value={form.trade} placeholder="e.g. Electrician"
              onChange={(e) => setForm({ ...form, trade: e.target.value })} /></label>
          <label className="block"><span className="c-label">Job title</span>
            <input className={input} value={form.title} placeholder="e.g. Extra sockets in kitchen"
              onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label className="block sm:col-span-2"><span className="c-label">Details</span>
            <textarea className={input} rows={3} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label className="block"><span className="c-label">Town</span>
            <input className={input} value={form.town} onChange={(e) => setForm({ ...form, town: e.target.value })} /></label>
          <label className="block"><span className="c-label">County</span>
            <input className={input} value={form.county} onChange={(e) => setForm({ ...form, county: e.target.value })} /></label>
          <label className="block"><span className="c-label">Budget guide (optional)</span>
            <input className={input} value={form.budget} placeholder="e.g. €300–€500"
              onChange={(e) => setForm({ ...form, budget: e.target.value })} /></label>
        </div>
        <button className={btn} onClick={() => void postEnquiry()}>Post enquiry (free)</button>
        {enquiries.map((e) => (
          <div key={e.id} className="c-surface-2 rounded-xl p-3 text-sm space-y-1">
            <b>{e.title}</b> <span className="c-muted">· {e.trade} · {e.town} · {e.status}</span>
            {e.description && <p className="c-muted">{e.description}</p>}
            <div className="flex gap-2">
              {e.status === 'open' && <button className={btn2} onClick={async () => {
                await supabase.from('job_enquiries').update({ status: 'closed' }).eq('id', e.id); await load();
              }}>Close enquiry</button>}
              <button className={btn2} onClick={async () => {
                if (!confirm('Delete this enquiry?')) return;
                await supabase.from('job_enquiries').delete().eq('id', e.id); await load();
              }}>Delete</button>
            </div>
          </div>
        ))}
      </div>

      <div className={card}>
        <h3 className="font-black">Quotes & invoices received</h3>
        {received.length === 0 && <p className="text-sm c-muted">None yet — documents sent to your email appear here, read-only.</p>}
        {received.map((d) => (
          <div key={d.id} className="c-surface-2 rounded-xl p-3 text-sm space-y-1">
            <b>{String(d.doc_type).replace('_', ' ')} {d.doc_number}</b>
            <p className="c-muted">From {d.business_name || 'a business'} · {d.status}{d.due_date ? ` · due ${d.due_date}` : ''}</p>
            <div>{(d.line_items || []).map((l: any, i: number) =>
              <p key={i}>{l.description} — {l.qty} × {eur(l.unitPrice ?? l.unit_price ?? 0)}</p>)}</div>
            <p className="font-bold">Amount due {eur(computeTotals(d.line_items || [], { reverseCharge: d.reverse_charge, rctRate: Number(d.rct_rate) || 0, discountType: d.discount_type, discountValue: Number(d.discount_value) || 0 }).amountDue)}</p>
            <div className="flex flex-wrap gap-2">
              <a className={`${btn2} inline-flex`} href={`/?doc=${d.share_token}`} target="_blank" rel="noreferrer">View / accept / print</a>
              {d.doc_type === 'invoice' && ['sent', 'overdue'].includes(d.status) &&
                <button className={btn} onClick={async () => {
                  try { const ok = await toolsService.recipientDocAction(d.id, 'paid_claim');
                    setMsg(ok ? 'Sender notified you have paid.' : 'Could not notify sender.'); }
                  catch (e: any) { setMsg(e.message || 'Could not notify sender.'); }
                }}>I've paid</button>}
            </div>
          </div>
        ))}
      </div>

      <div className={card}>
        <h3 className="font-black">Saved tradespeople</h3>
        {saved.length === 0 && <p className="text-sm c-muted">None saved yet — tap Save in Find a Tradesperson.</p>}
        {saved.map((s) => (
          <p key={s.id} className="text-sm"><b>{s.company_name || s.name}</b>
            <span className="c-muted"> · {s.trade} · {s.town}, Co. {s.county}</span></p>
        ))}
      </div>

      <div className={card}>
        <h3 className="font-black">Reviews you left</h3>
        {myReviews.length === 0 && <p className="text-sm c-muted">
          Reviews you leave through a tradesperson's review link (while signed in) appear here.</p>}
        {myReviews.map((r) => (
          <div key={r.id} className="text-sm space-y-0.5">
            <p><span className="text-amber-500 font-black">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span>
              <span className="c-muted"> · {new Date(r.created_at).toLocaleDateString('en-IE')}</span></p>
            {r.body && <p className="c-muted">{r.body}</p>}
            {r.owner_reply && <p className="c-muted"><b>Reply:</b> {r.owner_reply}</p>}
          </div>
        ))}
      </div>

      <div className={card}>
        <h3 className="font-black">Are you a tradesperson or business?</h3>
        <p className="text-sm c-muted">Upgrade to unlock Business Tools, job tools and provider features. Your saved tradespeople, enquiries and documents stay.</p>
        <div className="flex flex-wrap gap-2">
          <button className={btn2} onClick={() => void upgrade('individual')}>Upgrade to tradesperson</button>
          <button className={btn2} onClick={() => void upgrade('business')}>Upgrade to business</button>
        </div>
      </div>
      {msg && <div className="c-surface-2 rounded-xl px-3 py-2 text-sm break-words">{msg}</div>}
    </div>
  );
};
