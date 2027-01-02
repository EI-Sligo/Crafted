import React, { useEffect, useState } from 'react';
import { BadgeCheck, Quote, Star, UserRound } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { toolsService } from '../services/toolsService';
import { supabase } from '../services/supabaseClient';

interface ProfileReviewsProps {
  userId: string;
  /** Owner sees the section (with a prompt) even before the first review. */
  isOwner?: boolean;
  /** Self-declared references/testimonials from the CV (profile.testimonials).
   *  Shown in this one Reputation section — never a separate tab/block. */
  testimonials?: any[];
}
type ReputationFilter = 'all' | 'verified' | 'references' | 'testimonials';
/** A CV entry is a reference when it names a contact/relationship or carries
 *  a letter; otherwise it is an imported testimonial (unverified). */
const isReference = (t: any) =>
  t?.kind === 'reference' || t?.type === 'reference' ||
  Boolean(t?.contact || t?.relationship || t?.letterUrl || t?.letter_url);

const Stars: React.FC<{ rating: number }> = ({ rating }) => (
  <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star
        key={n}
        className={`w-4 h-4 ${n <= rating ? 'text-amber-500 fill-amber-500' : 'text-slate-400'}`}
      />
    ))}
  </span>
);

/**
 * Customer reviews received via review-request links, shown on the profile
 * with average rating and count. Reviews are public (see
 * supabase/public-reviews.sql); writes only happen through the token-checked
 * submit_tool_review RPC.
 */
export const ProfileReviews: React.FC<ProfileReviewsProps> = ({ userId, isOwner = false, testimonials = [] }) => {
  const { isDark } = useTheme();
  const [reviews, setReviews] = useState<any[] | null>(null);
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState<ReputationFilter>('all');
  const highlightId = (() => { try { return sessionStorage.getItem('crafted-deep-link-review') || ''; } catch { return ''; } })();

  useEffect(() => {
    let cancelled = false;
    toolsService
      .reviewsFor(userId)
      .then((rows) => {
        if (!cancelled) setReviews(rows);
      })
      .catch(() => {
        if (!cancelled) setReviews([]);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!reviews?.length || !highlightId) return;
    const el = document.querySelector(`[data-review-record="${highlightId}"]`) || document.querySelector(`[data-review-id="${highlightId}"]`)
      || document.getElementById('profile-reviews');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    try { sessionStorage.removeItem('crafted-deep-link-review'); } catch { /* ignore */ }
  }, [reviews, highlightId]);

  const reply = async (r: any) => {
    const text = (replyDraft[r.id] ?? r.owner_reply ?? '').trim();
    const { data, error } = await supabase.rpc('reply_to_review', { p_id: r.id, p_reply: text });
    if (error || !data) { setNote(error?.message || 'Could not save reply.'); return; }
    setReviews((rows) => (rows || []).map((x) => x.id === r.id ? { ...x, owner_reply: text } : x));
    setNote('Reply saved — shown under the review.');
  };
  const report = async (r: any) => {
    const reason = prompt('Why are you reporting this review? (sent to admin moderation)');
    if (reason === null) return;
    const { data, error } = await supabase.rpc('report_review', { p_id: r.id, p_reason: reason });
    setNote(error || !data ? (error?.message || 'Report failed — sign in first.')
      : 'Reported — admin will review it.');
  };

  if (reviews === null) return null;
  const declared = (testimonials ?? []).filter((t: any) => t && typeof t === 'object');
  const references = declared.filter(isReference);
  const imported = declared.filter((t: any) => !isReference(t));
  if (reviews.length === 0 && declared.length === 0 && !isOwner) return null;

  const visibleReviews = reviews.filter((r) => !r.is_hidden);
  const average =
    visibleReviews.length > 0
      ? visibleReviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / visibleReviews.length
      : 0;

  const card = `rounded-2xl border p-4 space-y-3 ${
    isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'
  }`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const body = isDark ? 'text-slate-300' : 'text-slate-700';

  return (
    <div className={card} id="profile-reviews">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3
          className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
            isDark ? 'text-slate-300' : 'text-slate-700'
          }`}
        >
          <Star className="w-4 h-4 text-amber-500 fill-amber-500" /> Reputation
        </h3>
        {visibleReviews.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sm font-black">
            <Stars rating={Math.round(average)} />
            {average.toFixed(1)}
            <span className={`font-semibold ${muted}`}>
              ({visibleReviews.length} review{visibleReviews.length === 1 ? '' : 's'})
            </span>
          </span>
        )}
      </div>

      <div className="c-chip-row" role="tablist" aria-label="Reputation filter">
        {([
          ['all', `All (${reviews.length + declared.length})`],
          ['verified', `Verified reviews (${visibleReviews.length})`],
          ['references', `References (${references.length})`],
          ['testimonials', `Testimonials (${imported.length})`],
        ] as Array<[ReputationFilter, string]>).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={`c-chip min-h-[44px] px-3 text-xs cursor-pointer ${filter === id ? 'c-chip-active' : ''}`}>
            {label}
          </button>
        ))}
      </div>
      {(filter === 'all' || filter === 'references') && references.map((t: any, i: number) => (
        <div key={t.id ?? `ref-${i}`} className={`rounded-xl border p-3 space-y-1 ${isDark ? 'bg-slate-800/40 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <p className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
            <UserRound className="w-3.5 h-3.5" /> {t.name || 'Reference'}
            <span className="c-chip px-2 py-0.5 text-[10px]">Reference</span>
          </p>
          {(t.context || t.relationship) && <p className={`text-[11px] ${muted}`}>{[t.relationship, t.context].filter(Boolean).join(' · ')}</p>}
          {t.quote && <p className={`text-xs leading-relaxed ${body}`}>“{t.quote}”</p>}
          {(t.letterUrl || t.letter_url) && (
            <a className="text-xs font-bold underline" href={t.letterUrl || t.letter_url} target="_blank" rel="noreferrer">View reference letter</a>
          )}
          {t.contact && <p className={`text-[11px] ${muted}`}>Contact: {t.contact}</p>}
        </div>
      ))}
      {(filter === 'all' || filter === 'testimonials') && imported.map((t: any, i: number) => (
        <div key={t.id ?? `test-${i}`} className={`rounded-xl border p-3 space-y-1 ${isDark ? 'bg-slate-800/40 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
          <p className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
            <Quote className="w-3.5 h-3.5" /> {t.name || 'Testimonial'}
            <span className="c-chip px-2 py-0.5 text-[10px]">Imported · unverified</span>
          </p>
          {t.quote && <p className={`text-xs leading-relaxed ${body}`}>“{t.quote}”</p>}
          {t.context && <p className={`text-[11px] ${muted}`}>{t.context}</p>}
        </div>
      ))}
      {filter === 'references' && references.length === 0 && (
        <p className={`text-xs ${muted}`}>No references yet{isOwner ? ' — add a named customer, employer or colleague reference from Edit CV.' : '.'}</p>
      )}
      {filter === 'testimonials' && imported.length === 0 && (
        <p className={`text-xs ${muted}`}>No imported testimonials.</p>
      )}
      {(filter === 'all' || filter === 'verified') && (reviews.length === 0 ? (
        <p className={`text-xs leading-relaxed ${muted}`}>
          No verified job reviews yet.{isOwner ? ' After a paid job, send a review link from Profile → Business Tools → Reviews.' : ''}
        </p>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <div
              key={r.id}
              data-review-record={r.record_id}
              data-review-id={r.id}
              className={`rounded-xl border p-3 space-y-1 ${
                isDark ? 'bg-slate-800/40 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Stars rating={Math.max(0, Math.min(5, Number(r.rating) || 0))} />
                <span className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  {r.reviewer_name || 'Customer'}
                </span>
                <span className="c-chip px-2 py-0.5 text-[10px] inline-flex items-center gap-1">
                  <BadgeCheck className="w-3 h-3" /> Verified job
                </span>
                {r.created_at && (
                  <span className={`text-[11px] ${muted}`}>
                    {new Date(r.created_at).toLocaleDateString('en-IE', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                )}
              </div>
              {r.body && <p className={`text-xs leading-relaxed ${body}`}>{r.body}</p>}
              {r.owner_reply && (
                <p className={`text-xs leading-relaxed ${body}`}>
                  <b>Owner reply:</b> {r.owner_reply}
                </p>
              )}
              {isOwner ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <input
                    className="c-input flex-1 min-w-[180px] px-3 py-2 text-sm min-h-[44px]"
                    placeholder="Reply to this review…"
                    value={replyDraft[r.id] ?? r.owner_reply ?? ''}
                    onChange={(e) => setReplyDraft((d) => ({ ...d, [r.id]: e.target.value }))}
                    aria-label="Reply to review"
                  />
                  <button className="c-btn-secondary px-3 py-2 min-h-[44px] text-sm" onClick={() => void reply(r)}>
                    {r.owner_reply ? 'Update reply' : 'Reply'}
                  </button>
                </div>
              ) : (
                <button className={`text-[11px] font-semibold underline ${muted}`} onClick={() => void report(r)}>
                  Report review
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
      {note && <p className={`text-xs ${muted}`}>{note}</p>}
    </div>
  );
};
