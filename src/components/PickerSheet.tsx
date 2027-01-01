import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { GENERATION_APPRENTICESHIP_SECTORS, GeoLocation } from '../types';

export interface PickerOption {
  value: string;
  label: string;
  sublabel?: string;
}

export interface PickerGroup {
  label?: string;
  options: PickerOption[];
}

/** All trades grouped by sector — for the searchable trade picker. */
export const tradePickerGroups = (exclude: string[] = []): PickerGroup[] =>
  GENERATION_APPRENTICESHIP_SECTORS.map((sector) => ({
    label: sector.sector,
    options: sector.trades
      .filter((t) => !exclude.includes(t))
      .map((t) => ({ value: t, label: t })),
  })).filter((g) => g.options.length > 0);

/** Towns grouped by county/region — value is "town|county". */
export const locationPickerGroups = (locations: GeoLocation[]): PickerGroup[] => {
  const byCounty = new Map<string, PickerOption[]>();
  for (const loc of locations) {
    const list = byCounty.get(loc.county) ?? [];
    list.push({ value: `${loc.town}|${loc.county}`, label: loc.town, sublabel: loc.county });
    byCounty.set(loc.county, list);
  }
  return [...byCounty.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([county, options]) => ({ label: county, options }));
};

export const flatPickerGroup = (values: string[]): PickerGroup[] => [
  { options: values.map((v) => ({ value: v, label: v })) },
];

interface PickerSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  groups: PickerGroup[];
  /** Currently applied values. Empty means "all / none" for multi pickers. */
  selected: string[];
  multi?: boolean;
  /** Max selections for multi pickers (e.g. secondary trades). */
  max?: number;
  searchPlaceholder?: string;
  /** Label for the clear action in multi mode. Defaults to "Clear". */
  clearLabel?: string;
  onApply: (values: string[]) => void;
}

/**
 * Searchable pop-up list: bottom sheet on phones, centred dialog on larger
 * screens. Replaces long inline chip walls / native selects with 40+ options.
 * Single-select applies on tap; multi-select edits a draft with Done/Clear.
 */
export const PickerSheet: React.FC<PickerSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  groups,
  selected,
  multi = false,
  max,
  searchPlaceholder = 'Search…',
  clearLabel = 'Clear',
  onApply,
}) => {
  const { isDark } = useTheme();
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<string[]>(selected);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(selected);
      setQuery('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  const totalOptions = useMemo(
    () => groups.reduce((n, g) => n + g.options.length, 0),
    [groups],
  );
  const showSearch = totalOptions > 8;

  const visibleGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        options: g.options.filter(
          (o) =>
            o.label.toLowerCase().includes(q) ||
            (o.sublabel ?? '').toLowerCase().includes(q) ||
            (g.label ?? '').toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.options.length > 0);
  }, [groups, query]);

  if (!open) return null;

  const activeValues = multi ? draft : selected;
  const atMax = multi && max !== undefined && draft.length >= max;

  const toggle = (value: string) => {
    if (!multi) {
      onApply([value]);
      onClose();
      return;
    }
    setDraft((prev) => {
      if (prev.includes(value)) return prev.filter((v) => v !== value);
      if (max !== undefined && prev.length >= max) return prev;
      return [...prev, value];
    });
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border shadow-2xl sm:max-h-[85vh] sm:rounded-3xl ${
          isDark ? 'border-slate-800 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-900'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Grab handle (phone affordance) */}
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
          <div className={`h-1.5 w-10 rounded-full ${isDark ? 'bg-slate-700' : 'bg-slate-300'}`} />
        </div>

        <div className={`flex items-start justify-between gap-3 border-b px-5 pb-3 pt-3 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <div className="min-w-0">
            <h3 className="text-base font-black leading-tight">{title}</h3>
            {subtitle && (
              <p className={`mt-0.5 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{subtitle}</p>
            )}
            {multi && (
              <p className="mt-1 text-xs font-bold text-amber-500" aria-live="polite">
                {draft.length === 0
                  ? 'Nothing selected'
                  : `${draft.length} selected${max ? ` of ${max}` : ''}`}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer ${
              isDark ? 'bg-slate-800 text-slate-300 hover:text-white' : 'bg-slate-100 text-slate-600 hover:text-slate-900'
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {showSearch && (
          <div className="px-5 pt-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className={`min-h-[44px] w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm focus:outline-none focus:border-amber-500 ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-white placeholder-slate-400'
                    : 'border-slate-300 bg-slate-50 text-slate-900 placeholder-slate-400'
                }`}
              />
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3" role="listbox" aria-multiselectable={multi || undefined}>
          {visibleGroups.length === 0 ? (
            <p className={`px-2 py-8 text-center text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Nothing matches “{query}”.
            </p>
          ) : (
            visibleGroups.map((group, gi) => (
              <div key={group.label ?? gi} className="mb-3 last:mb-0">
                {group.label && (
                  <h4 className="px-2 pb-1.5 pt-1 text-[11px] font-black uppercase tracking-wider text-amber-500">
                    {group.label}
                  </h4>
                )}
                <div className="space-y-1">
                  {group.options.map((option) => {
                    const isChosen = activeValues.includes(option.value);
                    const disabled = !isChosen && atMax;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="option"
                        aria-selected={isChosen}
                        disabled={disabled}
                        onClick={() => toggle(option.value)}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                          isChosen
                            ? 'border-amber-400 bg-amber-500 font-bold text-slate-950'
                            : isDark
                              ? 'border-slate-800 bg-slate-800/60 text-slate-100 hover:border-amber-500/50'
                              : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-amber-400'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate">{option.label}</span>
                          {option.sublabel && option.sublabel !== option.label && (
                            <span className={`block truncate text-xs ${isChosen ? 'text-slate-800' : isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {option.sublabel}
                            </span>
                          )}
                        </span>
                        <span
                          aria-hidden
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                            isChosen
                              ? 'border-slate-950 bg-slate-950 text-amber-400'
                              : isDark
                                ? 'border-slate-600 text-transparent'
                                : 'border-slate-300 text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {multi && (
          <div
            className={`flex items-center gap-2 border-t px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setDraft([])}
              disabled={draft.length === 0}
              className={`min-h-[48px] rounded-xl border px-4 text-sm font-bold cursor-pointer disabled:opacity-40 ${
                isDark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-700'
              }`}
            >
              {clearLabel}
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(draft);
                onClose();
              }}
              className="min-h-[48px] flex-1 rounded-xl bg-amber-500 px-4 text-sm font-black text-slate-950 shadow-md transition hover:bg-amber-400 cursor-pointer"
            >
              Done{draft.length > 0 ? ` (${draft.length})` : ''}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface PickerFieldProps {
  label?: string;
  /** Text shown in the field, e.g. selected value or "Select trade". */
  valueLabel: string;
  placeholder?: boolean;
  onClick: () => void;
  ariaLabel?: string;
  className?: string;
}

/** 44px+ tappable field that opens a PickerSheet. */
export const PickerField: React.FC<PickerFieldProps> = ({
  label,
  valueLabel,
  placeholder = false,
  onClick,
  ariaLabel,
  className = '',
}) => {
  const { isDark } = useTheme();
  return (
    <div className={className}>
      {label && <span className="mb-1 block text-xs font-semibold">{label}</span>}
      <button
        type="button"
        onClick={onClick}
        aria-haspopup="dialog"
        aria-label={ariaLabel ?? label}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition cursor-pointer focus:outline-none focus:border-amber-500 ${
          isDark
            ? 'border-slate-700 bg-slate-800 text-white hover:border-amber-500/60'
            : 'border-slate-300 bg-slate-50 text-slate-900 hover:border-amber-400'
        }`}
      >
        <span className={`min-w-0 truncate ${placeholder ? (isDark ? 'text-slate-400' : 'text-slate-500') : 'font-semibold'}`}>
          {valueLabel}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-amber-500" aria-hidden />
      </button>
    </div>
  );
};

/** Removable chips summarising a multi selection (keeps forms uncluttered). */
export const SelectedChips: React.FC<{
  values: string[];
  onRemove: (value: string) => void;
  emptyLabel?: string;
}> = ({ values, onRemove, emptyLabel }) => {
  const { isDark } = useTheme();
  if (values.length === 0) {
    return emptyLabel ? (
      <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{emptyLabel}</p>
    ) : null;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((v) => (
        <span
          key={v}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-amber-400 bg-amber-500/15 py-1 pl-3 pr-1 text-xs font-bold text-amber-600 dark:text-amber-400"
        >
          <span className="max-w-[180px] truncate">{v}</span>
          <button
            type="button"
            onClick={() => onRemove(v)}
            aria-label={`Remove ${v}`}
            className="flex h-7 w-7 items-center justify-center rounded-full cursor-pointer hover:bg-amber-500/30"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
    </div>
  );
};
