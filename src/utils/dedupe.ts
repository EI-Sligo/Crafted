// Local temp-id copies (mkt_…, stolen_…) created before the server insert
// returns can linger in localStorage beside the synced server copy. They
// must never shadow the server row: edits/deletes against the temp copy
// silently fail to persist. Dedupe on identity fields (NOT price — an edit
// changes price) and always prefer the server-id copy.
export interface DedupableItem {
  id: string;
  sellerId?: string;
  reporterId?: string;
  title?: string;
  itemTitle?: string;
  description?: string;
  status?: string;
}

const TEMP_PREFIXES = ['mkt_', 'stolen_', 'local_', 'job_'];
export const isTempId = (id: string) => TEMP_PREFIXES.some((p) => String(id).startsWith(p));

export function dedupeKey(item: DedupableItem): string {
  const owner = item.sellerId || item.reporterId || '';
  const title = (item.title || item.itemTitle || '').trim().toLowerCase();
  const desc = (item.description || '').trim().toLowerCase();
  return `${owner}|${title}|${desc}`;
}

export function dedupePreferServer<T extends DedupableItem>(items: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const key = dedupeKey(item);
    const existing = byKey.get(key);
    if (!existing) { byKey.set(key, item); continue; }
    const score = (i: T) => (isTempId(i.id) ? 0 : 2) + (i.status === 'draft' ? 1 : 0);
    if (score(item) > score(existing)) byKey.set(key, item);
  }
  return [...byKey.values()];
}

/** Temp-id local copies that have a server twin (same identity key). */
export function tempDuplicatesOf<T extends DedupableItem>(local: T[], server: T[]): T[] {
  const serverKeys = new Set(server.filter((i) => !isTempId(i.id)).map(dedupeKey));
  return local.filter((i) => isTempId(i.id) && serverKeys.has(dedupeKey(i)));
}
