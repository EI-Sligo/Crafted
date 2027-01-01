import { IE_PACK } from './ie';
import { GB_PACK } from './gb';
import type { CountryCode, CountryPack, CredentialDefinition } from './types';

export type { CountryCode, CountryPack, CredentialId, CredentialDefinition, TradeStatusDefinition } from './types';
import { TRADE_STATUSES, type TradeStatus } from '../../types';
export { IE_PACK, GB_PACK };

export const COUNTRY_PACKS: Record<CountryCode, CountryPack> = { IE: IE_PACK, GB: GB_PACK };
export const DEFAULT_COUNTRY: CountryCode = 'IE';

/** Resolve any stored/unknown value to a pack; IE fallback for existing users. */
export function getCountryPack(code?: string | null): CountryPack {
  if (code && code.toUpperCase() in COUNTRY_PACKS) return COUNTRY_PACKS[code.toUpperCase() as CountryCode];
  // Legacy location country names
  if (code === 'United Kingdom' || code === 'Northern Ireland') return GB_PACK;
  return IE_PACK;
}

export function isCountryCode(v: unknown): v is CountryCode {
  return v === 'IE' || v === 'GB';
}

/** Countries a new user may pick. Unlaunched packs stay hidden unless explicitly enabled. */
export function selectableCountryPacks(env: Record<string, string | undefined> = {}): CountryPack[] {
  const ukEnabled = env.VITE_ENABLE_UK === 'true';
  return Object.values(COUNTRY_PACKS).filter((p) => p.launched || (p.code === 'GB' && ukEnabled));
}

export function formatMoney(pack: CountryPack, amount: number, opts: { decimals?: number } = {}): string {
  return new Intl.NumberFormat(pack.locale, {
    style: 'currency', currency: pack.currency.code,
    minimumFractionDigits: opts.decimals ?? 2, maximumFractionDigits: opts.decimals ?? 2,
  }).format(amount);
}

export function formatNumber(pack: CountryPack, n: number): string {
  return new Intl.NumberFormat(pack.locale).format(n);
}

export function formatDate(pack: CountryPack, d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  return new Intl.DateTimeFormat(pack.locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

/** Input is kilometres (stored unit); display converts for mile countries. */
export function formatDistance(pack: CountryPack, km: number): string {
  if (pack.distanceUnit === 'mi') return `${Math.round(km * 0.621371)} mi`;
  return `${Math.round(km)} km`;
}

export function validatePhone(pack: CountryPack, phone: string): boolean {
  return pack.phone.pattern.test(phone.replace(/[\s()-]/g, ''));
}

export function formatLocation(pack: CountryPack, loc?: { town?: string; county?: string } | null): string {
  if (!loc?.town) return 'Location not set';
  return loc.county ? `${loc.town}, ${pack.regionPrefix}${loc.county}` : loc.town;
}

export function credentialById(pack: CountryPack, id: string): CredentialDefinition | undefined {
  return pack.credentials.find((c) => c.id === id);
}

export function credentialLabel(pack: CountryPack, id: string): string {
  return credentialById(pack, id)?.label ?? id;
}

export function credentialShortLabel(pack: CountryPack, id: string): string {
  return credentialById(pack, id)?.shortLabel ?? id;
}

/**
 * Catalogue entries relevant to the given trades: universal credentials plus
 * trade registrations for those trades. With no trades, returns universal
 * credentials only. Unknown/custom ids are never returned here.
 */
export function credentialsForTrades(pack: CountryPack, trades: string[]): CredentialDefinition[] {
  const wanted = new Set(trades.filter(Boolean));
  return pack.credentials.filter(
    (c) => c.appliesToAllTrades || (c.trades ?? []).some((t) => wanted.has(t)),
  );
}

export function apprenticeStageLabel(pack: CountryPack, value?: number): string {
  if (!value) return '';
  return pack.apprenticeStages.find((s) => s.value === value)?.label ?? `${pack.apprenticeStageLabel} ${value}`;
}

export function tradeStatusDefinition(pack: CountryPack, status: TradeStatus) {
  return pack.tradeStatuses[status];
}

export function tradeStatusLabel(pack: CountryPack, status: TradeStatus): string {
  return pack.tradeStatuses[status]?.label ?? status;
}

export function tradeStatusShortLabel(pack: CountryPack, status: TradeStatus): string {
  return pack.tradeStatuses[status]?.shortLabel ?? status;
}

export function tradeStatusOptions(pack: CountryPack): { id: TradeStatus; label: string; shortLabel: string; description: string }[] {
  return TRADE_STATUSES.map((id) => ({ id, ...pack.tradeStatuses[id] }));
}
