import React, { useState } from 'react';
import { Share2, Check } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { UserProfile } from '../types';
import { shareInvite } from '../services/onboarding';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  /** Show an invite/share button — the cold-start growth lever. */
  inviteUser?: Pick<UserProfile, 'id' | 'handle' | 'name'> | null;
  inviteContext?: string;
  className?: string;
}

export const InviteButton: React.FC<{
  user?: Pick<UserProfile, 'id' | 'handle' | 'name'> | null;
  context?: string;
  label?: string;
  className?: string;
}> = ({ user, context, label = 'Invite a mate', className = '' }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        const result = await shareInvite(user, context);
        if (result === 'copied') {
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
        }
      }}
      className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-500/60 px-4 py-2 text-xs font-bold text-amber-500 transition hover:bg-amber-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer ${className}`}
    >
      {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Share2 className="h-3.5 w-3.5" aria-hidden />}
      <span>{copied ? 'Invite link copied' : label}</span>
    </button>
  );
};

/** Helpful dead-end replacement: explains why it's empty and what to do next. */
export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  inviteUser,
  inviteContext,
  className = '',
}) => {
  const { isDark } = useTheme();
  return (
    <div
      className={`rounded-2xl border p-8 text-center ${isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'} ${className}`}
      role="status"
    >
      <h3 className={`text-sm font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{title}</h3>
      <p className={`mx-auto mt-1.5 max-w-md text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
        {description}
      </p>
      {(actionLabel || secondaryLabel || inviteUser !== undefined) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 cursor-pointer"
            >
              {actionLabel}
            </button>
          )}
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-4 py-2 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer ${isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'}`}
            >
              {secondaryLabel}
            </button>
          )}
          {inviteUser !== undefined && <InviteButton user={inviteUser} context={inviteContext} />}
        </div>
      )}
    </div>
  );
};
