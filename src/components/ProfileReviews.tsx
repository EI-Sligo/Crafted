import React, { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { toolsService } from '../services/toolsService';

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
    <div className={card}>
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
