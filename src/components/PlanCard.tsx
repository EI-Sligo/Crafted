import React from 'react';
import { CheckCircle } from 'lucide-react';

/**
 * The one plan card users see (Profile → Subscriptions, Courses provider
 * cards). Admin "Preview as user sees it" renders this exact component with
 * the editor's draft values, so the preview can never drift from the app.
 * All copy comes from the pricing table (admin Prices & offerings):
 * name, tagline, description and benefit lines are shown verbatim.
 */
export interface PlanCardProps {
  isDark: boolean;
  name: string;
  tagline?: string;
  description?: string;
  benefits?: string[];
  /** Pre-formatted price, e.g. "€19.99". */
  priceText: string;
  /** e.g. "/ month", "/ year (2 months free)". */
  priceSuffix: string;
  current?: boolean;
  inactive?: boolean;
  badge?: string;
  actionLabel?: string;
  actionDisabled?: boolean;
  onAction?: () => void;
}

export const PlanCard: React.FC<PlanCardProps> = ({
  isDark, name, tagline, description, benefits, priceText, priceSuffix,
  current, inactive, badge, actionLabel, actionDisabled, onAction,
}) => (
  <div className={`rounded-xl p-4 flex flex-col justify-between border ${current ? 'border-emerald-500/60' : ''} ${isDark ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
    <div>
      <div className="text-xs font-bold text-amber-500">
        {name}
        {badge ? <span className="text-emerald-500"> · {badge}</span> : null}
        {inactive ? <span className="text-red-500"> · INACTIVE (hidden from users)</span> : null}
      </div>
      <div className={`text-xl font-black mt-1 ${isDark ? 'text-white' : 'text-slate-900'}`}>
        {priceText} <span className="text-xs font-normal text-slate-400">{priceSuffix}</span>
      </div>
      {tagline ? <p className={`text-[11px] font-bold mt-2 ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>{tagline}</p> : null}
      {description ? <p className={`text-[11px] mt-1 leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>{description}</p> : null}
      {(benefits?.length ?? 0) > 0 && (
        <ul className={`text-[11px] mt-2 space-y-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
          {benefits!.map((b, i) => (
            <li key={`${i}-${b}`} className="flex items-start gap-1.5">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-px" />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
    {actionLabel ? (
      <button
        type="button"
        disabled={actionDisabled}
        onClick={onAction}
        className={`mt-4 w-full font-bold py-2 rounded-xl text-xs transition shadow-sm min-h-[44px] ${current ? 'bg-emerald-500/20 text-emerald-500 cursor-default' : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'} ${actionDisabled && !current ? 'opacity-50 cursor-default' : ''}`}
      >
        {actionLabel}
      </button>
    ) : null}
  </div>
);
