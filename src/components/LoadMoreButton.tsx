import React from 'react';

/** "Load more" pager button shown under paginated lists while hasMore. */
export const LoadMoreButton: React.FC<{
  hasMore: boolean;
  loading?: boolean;
  onClick: () => void;
  label?: string;
}> = ({ hasMore, loading = false, onClick, label = 'Load more' }) => {
  if (!hasMore) return null;
  return (
    <div className="flex justify-center py-3">
      <button
        type="button"
        onClick={onClick}
        disabled={loading}
        className="min-h-[44px] px-5 rounded-xl border border-amber-500/50 text-amber-500 text-xs font-black uppercase tracking-wider hover:bg-amber-500/10 disabled:opacity-50 cursor-pointer"
      >
        {loading ? 'Loading…' : label}
      </button>
    </div>
  );
};
