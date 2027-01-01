#!/usr/bin/env node
/**
 * Migrate legacy base64 data-URL images out of database rows into file
 * storage (Supabase Storage bucket "media"; R2 uploads happen via the API
 * for new uploads). Non-destructive and resumable:
 *  - dry-run by default; pass --apply to write
 *  - rows already containing http(s) URLs are skipped, so re-runs resume
 *  - original values are only replaced after a successful upload
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/migrateBase64Images.mjs [--apply] [--limit 100]
 * Never commit real keys. Service-role key bypasses RLS: run locally only.
 */
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const APPLY = process.argv.includes('--apply');
const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg >= 0 ? Number(process.argv[limitArg + 1]) || 100 : 100;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const supabase = createClient(url, key);
const BUCKET = process.env.MEDIA_BUCKET || 'media';

const TARGETS = [
  { table: 'posts', column: 'media_urls', array: true, owner: 'user_id' },
  { table: 'marketplace_items', column: 'images', array: true, owner: 'seller_id' },
  { table: 'stolen_gear_alerts', column: 'images', array: true, owner: 'reporter_id' },
  { table: 'profiles', column: 'avatar_url', array: false, owner: 'id' },
];
const isDataUrl = (v) => typeof v === 'string' && v.startsWith('data:');

async function uploadDataUrl(dataUrl, ownerId) {
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/s);
  if (!match) throw new Error('Unrecognised data URL');
  const [, mime, b64] = match;
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('mp4') ? 'mp4' : mime.includes('webm') ? 'webm' : 'jpg';
  const path = `${ownerId || 'migrated'}/${randomUUID()}.${ext}`;
  const bytes = Buffer.from(b64, 'base64');
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: mime, cacheControl: '31536000', upsert: false });
  if (error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

let scanned = 0, migrated = 0, failed = 0;
for (const t of TARGETS) {
  const { data: rows, error } = await supabase.from(t.table).select(`id,${t.owner},${t.column}`).limit(LIMIT);
  if (error) { console.error(t.table, error.message); continue; }
  for (const row of rows || []) {
    const values = t.array ? (row[t.column] || []) : [row[t.column]];
    if (!values.some(isDataUrl)) continue;
    scanned++;
    if (!APPLY) { console.log(`[dry-run] ${t.table}/${row.id}: ${values.filter(isDataUrl).length} data URL(s)`); continue; }
    try {
      const next = [];
      for (const v of values) next.push(isDataUrl(v) ? await uploadDataUrl(v, row[t.owner]) : v);
      const { error: upErr } = await supabase.from(t.table).update({ [t.column]: t.array ? next : next[0] }).eq('id', row.id);
      if (upErr) throw upErr;
      migrated++; console.log(`[migrated] ${t.table}/${row.id}`);
    } catch (e) { failed++; console.error(`[failed] ${t.table}/${row.id}:`, e.message); }
  }
}
console.log(`${APPLY ? 'Applied' : 'Dry-run'}: ${scanned} row(s) with data URLs, ${migrated} migrated, ${failed} failed. Re-run to resume/continue.`);
