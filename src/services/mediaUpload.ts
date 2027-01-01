/**
 * Media upload service — user photos/videos are stored as files, never as
 * base64 data URLs inside database rows (live edition).
 *
 * Live upload order:
 *   1. `POST /api/uploads` (FormData `file` + `kind`, Supabase access token
 *      as Bearer auth) → `{ url, thumbnailUrl?, key }`. The API part (R2)
 *      is implemented separately against this contract; it returns
 *      `501 { code: 'storage_not_configured' }` until storage is wired up.
 *      Image thumbnails are uploaded as a second file with kind=thumbnail.
 *   2. Fallback: Supabase Storage bucket `media`, path
 *      `<userId>/<uuid>.jpg` (+ `<userId>/<uuid>_thumb.jpg`), public URL.
 *   3. If both fail, throw a clear error. A data URL is NEVER returned in
 *      the live edition, so callers cannot accidentally persist base64.
 *
 * Demo edition is a fully offline showcase, so uploads return a local data
 * URL (compressed image / original video) and nothing leaves the device.
 */
import { APP_CONFIG } from '../config/appConfig';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { getFreshAccessToken } from './sessionToken';
import {
  isDataUrl,
  assertNoDataUrl,
  validateImageFileMeta,
  validateVideoFileMeta,
  MAX_VIDEO_DURATION_SECONDS,
} from '../utils/pagination';

export { isDataUrl, assertNoDataUrl };

export interface UploadedMedia {
  url: string;
  thumbnailUrl?: string;
  key?: string;
  /** Video only. */
  durationSeconds?: number;
}

export interface UploadImageOptions {
  /** Longest edge of the stored image. Default 1600px. */
  maxDimension?: number;
  /** JPEG quality 0–1. Default 0.8. */
  quality?: number;
  /** Longest edge of the thumbnail. Default 400px. */
  thumbnailMaxDimension?: number;
}

export const IMAGE_MAX_DIMENSION = 1600;
export const IMAGE_JPEG_QUALITY = 0.8;
export const THUMBNAIL_MAX_DIMENSION = 400;
export const MEDIA_BUCKET = 'media';

type UploadKind = 'image' | 'thumbnail' | 'video';

function isDemoEdition(): boolean {
  return APP_CONFIG.IS_DEMO;
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });
}

async function loadBitmap(
  file: File
): Promise<{ source: ImageBitmap | HTMLImageElement; dispose: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, dispose: () => bitmap.close() };
    } catch {
      // Fall through to the <img> path (some formats decode there only).
    }
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('That image format could not be read. Please use a JPEG, PNG or WebP photo.'));
      el.src = objectUrl;
    });
    // Keep the object URL alive until the caller has drawn the image.
    return { source: img, dispose: () => URL.revokeObjectURL(objectUrl) };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function drawToJpegBlob(
  source: ImageBitmap | HTMLImageElement,
  maxDimension: number,
  quality: number
): Promise<Blob> {
  const srcW = 'naturalWidth' in source ? source.naturalWidth || source.width : source.width;
  const srcH = 'naturalHeight' in source ? source.naturalHeight || source.height : source.height;
  if (!srcW || !srcH) return Promise.reject(new Error('That image could not be read.'));
  const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Image processing is not available on this device.'));
  ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to compress that image.'))),
      'image/jpeg',
      quality
    );
  });
}

/** Compress an image file to a JPEG Blob (plus a thumbnail Blob). */
export async function compressImageToBlobs(
  file: File,
  opts: UploadImageOptions = {}
): Promise<{ image: Blob; thumbnail: Blob }> {
  const { source: bitmap, dispose } = await loadBitmap(file);
  try {
    const image = await drawToJpegBlob(
      bitmap,
      opts.maxDimension ?? IMAGE_MAX_DIMENSION,
      opts.quality ?? IMAGE_JPEG_QUALITY
    );
    const thumbnail = await drawToJpegBlob(
      bitmap,
      opts.thumbnailMaxDimension ?? THUMBNAIL_MAX_DIMENSION,
      opts.quality ?? IMAGE_JPEG_QUALITY
    );
    return { image, thumbnail };
  } finally {
    dispose();
  }
}

async function getSession(): Promise<{ accessToken: string; userId: string } | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.id) {
      // Refresh near-expiry tokens; SessionExpiredError surfaces friendly.
      return { accessToken: await getFreshAccessToken(), userId: data.session.user.id };
    }
  } catch (err: any) {
    if (err?.name === 'SessionExpiredError') throw err;
    console.warn('[mediaUpload] Could not read auth session:', err);
  }
  return null;
}

interface ApiUploadResult {
  url: string;
  thumbnailUrl?: string;
  key?: string;
}

async function uploadViaApi(
  blob: Blob,
  filename: string,
  kind: UploadKind,
  accessToken: string
): Promise<ApiUploadResult> {
  const form = new FormData();
  form.append('file', blob, filename);
  form.append('kind', kind);
  const res = await fetch('/api/uploads', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // Non-JSON response (e.g. static hosting 404 page).
  }
  if (!res.ok) {
    const code = body?.code || body?.error?.code;
    const message = body?.message || body?.error?.message || body?.error;
    throw new Error(
      code === 'storage_not_configured' || res.status === 501
        ? 'Upload storage is not configured yet (storage_not_configured).'
        : `Upload service rejected the file (${res.status})${message ? `: ${message}` : ''}.`
    );
  }
  const url = body?.url;
  if (typeof url !== 'string' || !url || isDataUrl(url)) {
    throw new Error('Upload service returned an invalid file URL.');
  }
  return {
    url,
    thumbnailUrl:
      typeof body.thumbnailUrl === 'string' && !isDataUrl(body.thumbnailUrl)
        ? body.thumbnailUrl
        : undefined,
    key: typeof body.key === 'string' ? body.key : undefined,
  };
}

async function uploadViaSupabaseStorage(
  blob: Blob,
  path: string,
  contentType: string
): Promise<string> {
  if (!isSupabaseConfigured()) {
    throw new Error('File storage is not configured in this build.');
  }
  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, blob, { contentType, upsert: false });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);
  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  if (!data?.publicUrl || isDataUrl(data.publicUrl)) {
    throw new Error('Storage did not return a public URL for the uploaded file.');
  }
  return data.publicUrl;
}

/**
 * Upload one blob live: API first, Supabase Storage fallback.
 * Throws (never returns a data URL) when both routes fail.
 */
async function uploadBlobLive(
  blob: Blob,
  opts: { filename: string; kind: UploadKind; storagePath: string; contentType: string }
): Promise<ApiUploadResult> {
  const session = await getSession();
  const failures: string[] = [];

  if (session) {
    try {
      return await uploadViaApi(blob, opts.filename, opts.kind, session.accessToken);
    } catch (err: any) {
      failures.push(err?.message || 'Upload service unavailable.');
    }
  } else {
    failures.push('You need to be signed in to upload photos.');
  }

  try {
    const url = await uploadViaSupabaseStorage(blob, opts.storagePath, opts.contentType);
    return { url, key: opts.storagePath };
  } catch (err: any) {
    failures.push(err?.message || 'Storage upload failed.');
  }

  throw new Error(
    `Photo upload failed — the file was not saved. ${failures.join(' ')} ` +
      'Check your connection and try again.'
  );
}

/**
 * Compress and upload an image. Returns stored URLs live, a local data URL
 * in the demo edition. Throws with a user-facing message on failure.
 */
export async function uploadImageFile(
  file: File,
  opts: UploadImageOptions = {}
): Promise<UploadedMedia> {
  const validationError = validateImageFileMeta(file);
  if (validationError) throw new Error(validationError);

  const { image, thumbnail } = await compressImageToBlobs(file, opts);

  if (isDemoEdition()) {
    const [url, thumbnailUrl] = await Promise.all([blobToDataUrl(image), blobToDataUrl(thumbnail)]);
    return { url, thumbnailUrl };
  }

  const session = await getSession();
  const owner = session?.userId ?? 'anonymous';
  const id = newId();
  const main = await uploadBlobLive(image, {
    filename: `${id}.jpg`,
    kind: 'image',
    storagePath: `${owner}/${id}.jpg`,
    contentType: 'image/jpeg',
  });

  let thumbnailUrl = main.thumbnailUrl;
  if (!thumbnailUrl) {
    // Best effort: a missing thumbnail must not lose the uploaded photo.
    try {
      const thumb = await uploadBlobLive(thumbnail, {
        filename: `${id}_thumb.jpg`,
        kind: 'thumbnail',
        storagePath: `${owner}/${id}_thumb.jpg`,
        contentType: 'image/jpeg',
      });
      thumbnailUrl = thumb.url;
    } catch (err) {
      console.warn('[mediaUpload] Thumbnail upload failed; continuing without one:', err);
    }
  }

  assertNoDataUrl(main.url, 'image url');
  return { url: main.url, thumbnailUrl, key: main.key };
}

function measureVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    const objectUrl = URL.createObjectURL(file);
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(video.duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unsupported video format. Please upload MP4 or WebM.'));
    };
    video.src = objectUrl;
  });
}

function videoExtension(file: File): string {
  const fromName = file.name?.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  if (fromName && ['mp4', 'webm', 'mov', 'm4v'].includes(fromName)) return fromName;
  if (file.type === 'video/webm') return 'webm';
  if (file.type === 'video/quicktime') return 'mov';
  return 'mp4';
}

/**
 * Validate (≤15MB, ≤30s) and upload a video as-is. Returns a stored URL
 * live, a local data URL in the demo edition. Throws on failure.
 */
export async function uploadVideoFile(file: File): Promise<UploadedMedia> {
  const sizeError = validateVideoFileMeta(file);
  if (sizeError) throw new Error(sizeError);
  const durationSeconds = await measureVideoDuration(file);
  const durationError = validateVideoFileMeta(file, durationSeconds);
  if (durationError) throw new Error(durationError);
  if (durationSeconds > MAX_VIDEO_DURATION_SECONDS) {
    throw new Error(`On-site work videos must be ${MAX_VIDEO_DURATION_SECONDS} seconds or less.`);
  }

  if (isDemoEdition()) {
    return { url: await blobToDataUrl(file), durationSeconds };
  }

  const session = await getSession();
  const owner = session?.userId ?? 'anonymous';
  const id = newId();
  const ext = videoExtension(file);
  const uploaded = await uploadBlobLive(file, {
    filename: `${id}.${ext}`,
    kind: 'video',
    storagePath: `${owner}/${id}.${ext}`,
    contentType: file.type || 'video/mp4',
  });
  assertNoDataUrl(uploaded.url, 'video url');
  return { url: uploaded.url, thumbnailUrl: uploaded.thumbnailUrl, key: uploaded.key, durationSeconds };
}
