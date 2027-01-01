/**
 * Pure pagination + media-guard helpers.
 *
 * Kept dependency-free (no Supabase, no DOM) so they can be unit-tested in
 * Node and shared by the local storage service, the Supabase service and
 * the media upload service. `src/services/mediaUpload.ts` re-exports the
 * data-URL guards from here.
 */

export interface PageParams {
  limit?: number;
  offset?: number;
}

export interface Page<T> {
  items: T[];
  hasMore: boolean;
  /** Offset to request for the next page (offset + items.length). */
  nextOffset: number;
  limit: number;
  offset: number;
}

export const DEFAULT_PAGE_SIZE = 20;
export const MESSAGES_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

export interface NormalizedPageParams {
  limit: number;
  offset: number;
}

/** Clamp caller-supplied page params to sane bounds. */
export function normalizePageParams(
  params?: PageParams | null,
  defaultLimit: number = DEFAULT_PAGE_SIZE
): NormalizedPageParams {
  const rawLimit = params?.limit;
  const rawOffset = params?.offset;
  const limit =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), MAX_PAGE_SIZE)
      : defaultLimit;
  const offset =
    typeof rawOffset === 'number' && Number.isFinite(rawOffset) && rawOffset > 0
      ? Math.floor(rawOffset)
      : 0;
  return { limit, offset };
}

/** Inclusive range for Supabase `.range(from, to)`. */
export function pageRange(params?: PageParams | null, defaultLimit?: number): { from: number; to: number } {
  const { limit, offset } = normalizePageParams(params, defaultLimit);
  return { from: offset, to: offset + limit - 1 };
}

/**
 * Wrap a fetched page. Remote queries fetch exactly `limit` rows
 * (`.range(offset, offset + limit - 1)`), so a full page means there
 * *may* be more — the next request can legitimately return empty.
 * When the total is known (local/demo data) pass it for an exact answer.
 */
export function makePage<T>(
  items: T[],
  params?: PageParams | null,
  opts?: { defaultLimit?: number; total?: number }
): Page<T> {
  const { limit, offset } = normalizePageParams(params, opts?.defaultLimit);
  const hasMore =
    typeof opts?.total === 'number' ? offset + items.length < opts.total : items.length >= limit;
  return { items, hasMore, nextOffset: offset + items.length, limit, offset };
}

/** Slice one page out of an in-memory list (demo / local cache). */
export function slicePage<T>(all: readonly T[], params?: PageParams | null, defaultLimit?: number): Page<T> {
  const { limit, offset } = normalizePageParams(params, defaultLimit);
  const items = all.slice(offset, offset + limit);
  return makePage(items, { limit, offset }, { total: all.length });
}

/**
 * Slice the latest page of a chronological (oldest-first) list, e.g. chat
 * messages. Offset counts back from the newest item: offset 0 is the most
 * recent `limit` items, returned oldest-first for display.
 */
export function sliceLatestPage<T>(
  chronological: readonly T[],
  params?: PageParams | null,
  defaultLimit: number = MESSAGES_PAGE_SIZE
): Page<T> {
  const { limit, offset } = normalizePageParams(params, defaultLimit);
  const end = Math.max(0, chronological.length - offset);
  const start = Math.max(0, end - limit);
  const items = chronological.slice(start, end);
  return {
    items,
    hasMore: start > 0,
    nextOffset: offset + items.length,
    limit,
    offset,
  };
}

/** Append a page to existing items, dropping ids already shown. */
export function appendPage<T extends { id: string }>(existing: readonly T[], next: readonly T[]): T[] {
  const seen = new Set(existing.map((i) => i.id));
  return [...existing, ...next.filter((i) => !seen.has(i.id))];
}

/** Prepend an older page (messages), dropping ids already shown. */
export function prependPage<T extends { id: string }>(existing: readonly T[], older: readonly T[]): T[] {
  const seen = new Set(existing.map((i) => i.id));
  return [...older.filter((i) => !seen.has(i.id)), ...existing];
}

// ---------------------------------------------------------------------------
// Data-URL guard: base64 media must never be written to database rows in the
// live edition (it inflates rows and egress — see the infrastructure cost
// assessment). Demo edition keeps data URLs locally, offline.
// ---------------------------------------------------------------------------

export function isDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^\s*data:/i.test(value);
}

/** Recursively collect paths of data-URL strings inside a value. */
export function findDataUrlPaths(value: unknown, path = 'media', depth = 0): string[] {
  if (depth > 6) return [];
  if (isDataUrl(value)) return [path];
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => findDataUrlPaths(v, `${path}[${i}]`, depth + 1));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      findDataUrlPaths(v, `${path}.${k}`, depth + 1)
    );
  }
  return [];
}

export class DataUrlMediaError extends Error {
  readonly code = 'data_url_media_not_allowed';
  constructor(field: string) {
    super(
      `Refusing to save embedded (base64) media in "${field}" in the live app. ` +
        'Upload the file first so only its URL is stored.'
    );
    this.name = 'DataUrlMediaError';
  }
}

/**
 * Throw if `value` (string, array, or nested object such as a portfolio)
 * contains a data URL. Pass `{ allowDataUrls: true }` in the demo edition.
 */
export function assertNoDataUrl(
  value: unknown,
  field = 'media',
  opts?: { allowDataUrls?: boolean }
): void {
  if (opts?.allowDataUrls) return;
  const paths = findDataUrlPaths(value, field);
  if (paths.length > 0) throw new DataUrlMediaError(paths[0]);
}

/** Return a copy of a string list with data URLs removed. */
export function stripDataUrls(values: readonly string[] | undefined | null): string[] {
  return (values ?? []).filter((v) => typeof v === 'string' && !isDataUrl(v));
}

// ---------------------------------------------------------------------------
// Upload validation (pure metadata checks; duration is measured by the
// upload service and passed in).
// ---------------------------------------------------------------------------

export const MAX_IMAGE_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_DURATION_SECONDS = 30;

export interface FileMeta {
  type?: string;
  size?: number;
  name?: string;
}

/** Returns a user-facing error message, or null when the image is acceptable. */
export function validateImageFileMeta(file: FileMeta): string | null {
  if (!file || !file.type || !file.type.startsWith('image/')) {
    return 'Please choose an image file (JPEG, PNG or WebP).';
  }
  if (typeof file.size === 'number' && file.size > MAX_IMAGE_INPUT_BYTES) {
    return 'That image is larger than 20MB. Please choose a smaller photo.';
  }
  if (file.size === 0) return 'That image file is empty.';
  return null;
}

/** Returns a user-facing error message, or null when the video is acceptable. */
export function validateVideoFileMeta(
  file: FileMeta,
  durationSeconds?: number
): string | null {
  if (!file || !file.type || !file.type.startsWith('video/')) {
    return 'Please choose a video file (MP4 or WebM).';
  }
  if (typeof file.size === 'number' && file.size > MAX_VIDEO_BYTES) {
    return 'Video file size exceeds 15MB. Please choose a shorter or compressed clip.';
  }
  if (file.size === 0) return 'That video file is empty.';
  if (
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > MAX_VIDEO_DURATION_SECONDS
  ) {
    return `Video duration is ${Math.round(durationSeconds)}s. On-site work videos must be ${MAX_VIDEO_DURATION_SECONDS} seconds or less.`;
  }
  return null;
}
