import React, { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { toolsService } from '../services/toolsService';
import { supabase } from '../services/supabaseClient';

interface ProfileReviewsProps {
  userId: string;
  /** Owner sees the section (with a prompt) even before the first review. */
  isOwner?: boolean;
}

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
export const ProfileReviews: React.FC<ProfileReviewsProps> = ({ userId, isOwner = false }) => {
  const { isDark } = useTheme();
  const [reviews, setReviews] = useState<any[] | null>(null);
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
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
    const el = document.querySelector(`[data-review-record="${highlightId}"]`)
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
  if (reviews.length === 0 && !isOwner) return null;

  const average =
    reviews.length > 0
      ? reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / reviews.length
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
          <Star className="w-4 h-4 text-amber-500 fill-amber-500" /> Customer Reviews
        </h3>
        {reviews.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-sm font-black">
            <Stars rating={Math.round(average)} />
            {average.toFixed(1)}
            <span className={`font-semibold ${muted}`}>
              ({reviews.length} review{reviews.length === 1 ? '' : 's'})
            </span>
          </span>
        )}
      </div>

      {reviews.length === 0 ? (
        <p className={`text-xs leading-relaxed ${muted}`}>
          No reviews yet. After a paid job, send a review link from Profile → Business Tools →
          Reviews — customer reviews will appear here and on your public profile.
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
      )}
      {note && <p className={`text-xs ${muted}`}>{note}</p>}
    </div>
  );
};
