import React, { useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';

const input = 'w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm min-h-[44px]';

/** Public, read-only share page: snag sign-off or review. No login. */
export const PublicToolPage: React.FC<{ token: string }> = ({ token }) => {
  const [doc, setDoc] = useState<any>(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState('');
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    supabase.rpc('get_shared_tool', { p_token: token }).then(({ data, error }) => {
      if (error || !data) setErr('This link is not available.');
      else setDoc(data);
    });
  }, [token]);

  if (err) return <div className="min-h-screen flex items-center justify-center p-6 text-slate-700">{err}</div>;
  if (!doc) return <div className="min-h-screen flex items-center justify-center p-6 text-slate-500">Loading…</div>;

  const items = String(doc.data?.items || '').split('\n').filter(Boolean);
  return (
    <div className="min-h-screen bg-slate-100 p-4">
      <div className="max-w-xl mx-auto bg-white rounded-2xl shadow p-6 space-y-4 text-slate-900">
        <p className="text-xs font-bold text-amber-600">CRAFTED</p>
        <h1 className="text-xl font-black">{doc.title}</h1>
        <p className="text-sm text-slate-500">From {doc.ownerName}</p>
        {doc.kind === 'snag' && (
          <>
            {doc.data?.job && <p className="text-sm"><b>Job:</b> {doc.data.job}</p>}
            {doc.data?.photo && <img src={doc.data.photo} alt="" className="w-full rounded-xl" />}
            <ul className="list-disc pl-5 space-y-1 text-sm">
              {items.map((it: string, i: number) => <li key={i}>{it}</li>)}
            </ul>
            {doc.status === 'signed_off' || done
              ? <p className="font-bold text-emerald-600">✅ Signed off{doc.data?.signedOffBy ? ` by ${doc.data.signedOffBy}` : ''}. Thank you.</p>
              : <div className="space-y-2">
                  <input className={input} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
                  <button className="w-full rounded-xl bg-amber-500 text-slate-950 font-bold py-3 min-h-[44px]"
                    onClick={async () => {
                      const { data, error } = await supabase.rpc('signoff_shared_snag', { p_token: token, p_name: name });
                      if (error || !data) setErr('Sign-off failed — enter your name and try again.');
                      else setDone('signed');
                    }}>Sign off snag list</button>
                </div>}
          </>
        )}
        {doc.kind === 'review_request' && (
          done || doc.status === 'reviewed'
            ? <p className="font-bold text-emerald-600">✅ Thanks for your review.</p>
            : <div className="space-y-3">
                <p className="text-sm">How was {doc.data?.job || 'the job'}?</p>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button key={s} aria-label={`${s} stars`} onClick={() => setRating(s)}
                      className={`text-3xl min-w-[44px] min-h-[44px] ${s <= rating ? '' : 'opacity-30'}`}>⭐</button>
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
