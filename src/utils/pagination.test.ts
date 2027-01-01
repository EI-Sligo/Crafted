import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PAGE_SIZE,
  MESSAGES_PAGE_SIZE,
  MAX_PAGE_SIZE,
  normalizePageParams,
  pageRange,
  makePage,
  slicePage,
  sliceLatestPage,
  appendPage,
  prependPage,
  isDataUrl,
  findDataUrlPaths,
  assertNoDataUrl,
  stripDataUrls,
  DataUrlMediaError,
  validateImageFileMeta,
  validateVideoFileMeta,
  MAX_VIDEO_BYTES,
  MAX_IMAGE_INPUT_BYTES,
} from './pagination';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `id-${i}` }));

test('page params default to limit 20, offset 0', () => {
  assert.deepEqual(normalizePageParams(), { limit: DEFAULT_PAGE_SIZE, offset: 0 });
  assert.deepEqual(normalizePageParams(null), { limit: 20, offset: 0 });
  assert.deepEqual(normalizePageParams({}, MESSAGES_PAGE_SIZE), { limit: 50, offset: 0 });
});

test('page params are clamped and floored', () => {
  assert.deepEqual(normalizePageParams({ limit: 500, offset: -3 }), { limit: MAX_PAGE_SIZE, offset: 0 });
  assert.deepEqual(normalizePageParams({ limit: 10.9, offset: 5.5 }), { limit: 10, offset: 5 });
  assert.deepEqual(normalizePageParams({ limit: 0, offset: Number.NaN }), { limit: 20, offset: 0 });
  assert.deepEqual(normalizePageParams({ limit: -1 }), { limit: 20, offset: 0 });
});

test('pageRange is the inclusive Supabase range', () => {
  assert.deepEqual(pageRange({ limit: 20, offset: 0 }), { from: 0, to: 19 });
  assert.deepEqual(pageRange({ limit: 20, offset: 40 }), { from: 40, to: 59 });
  assert.deepEqual(pageRange(undefined, MESSAGES_PAGE_SIZE), { from: 0, to: 49 });
});

test('makePage hasMore: full remote page may have more, short page does not', () => {
  assert.equal(makePage(items(20), { limit: 20, offset: 0 }).hasMore, true);
  assert.equal(makePage(items(19), { limit: 20, offset: 0 }).hasMore, false);
  assert.equal(makePage([], { limit: 20, offset: 40 }).hasMore, false);
  const page = makePage(items(20), { limit: 20, offset: 20 });
  assert.equal(page.nextOffset, 40);
  assert.equal(page.limit, 20);
  assert.equal(page.offset, 20);
});

test('makePage hasMore is exact when total is known', () => {
  assert.equal(makePage(items(20), { limit: 20, offset: 0 }, { total: 20 }).hasMore, false);
  assert.equal(makePage(items(20), { limit: 20, offset: 0 }, { total: 21 }).hasMore, true);
  assert.equal(makePage(items(5), { limit: 20, offset: 20 }, { total: 25 }).hasMore, false);
});

test('slicePage pages an in-memory list', () => {
  const all = items(45);
  const first = slicePage(all, { limit: 20, offset: 0 });
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0].id, 'id-0');
  assert.equal(first.hasMore, true);
  const last = slicePage(all, { limit: 20, offset: first.nextOffset + 20 });
  assert.equal(last.items.length, 5);
  assert.equal(last.items[0].id, 'id-40');
  assert.equal(last.hasMore, false);
  assert.deepEqual(slicePage(all, { limit: 20, offset: 100 }).items, []);
});

test('sliceLatestPage returns the newest messages oldest-first', () => {
  const msgs = items(120);
  const latest = sliceLatestPage(msgs, { limit: 50, offset: 0 });
  assert.equal(latest.items.length, 50);
  assert.equal(latest.items[0].id, 'id-70');
  assert.equal(latest.items[49].id, 'id-119');
  assert.equal(latest.hasMore, true);
  assert.equal(latest.nextOffset, 50);

  const older = sliceLatestPage(msgs, { limit: 50, offset: latest.nextOffset });
  assert.equal(older.items[0].id, 'id-20');
  assert.equal(older.items[49].id, 'id-69');
  assert.equal(older.hasMore, true);

  const oldest = sliceLatestPage(msgs, { limit: 50, offset: older.nextOffset });
  assert.equal(oldest.items.length, 20);
  assert.equal(oldest.items[0].id, 'id-0');
  assert.equal(oldest.hasMore, false);
});

test('sliceLatestPage defaults to 50 and handles short lists', () => {
  const page = sliceLatestPage(items(3));
  assert.equal(page.limit, MESSAGES_PAGE_SIZE);
  assert.equal(page.items.length, 3);
  assert.equal(page.hasMore, false);
  assert.deepEqual(sliceLatestPage([], { offset: 10 }).items, []);
});

test('appendPage/prependPage dedupe by id', () => {
  const existing = items(3);
  assert.deepEqual(
    appendPage(existing, [{ id: 'id-2' }, { id: 'id-3' }]).map((i) => i.id),
    ['id-0', 'id-1', 'id-2', 'id-3']
  );
  assert.deepEqual(
    prependPage(existing, [{ id: 'id-0' }, { id: 'older' }]).map((i) => i.id),
    ['older', 'id-0', 'id-1', 'id-2']
  );
});

test('isDataUrl detects embedded media only', () => {
  assert.equal(isDataUrl('data:image/jpeg;base64,/9j/abc'), true);
  assert.equal(isDataUrl('  DATA:video/mp4;base64,AAAA'), true);
  assert.equal(isDataUrl('https://example.com/photo.jpg'), false);
  assert.equal(isDataUrl(''), false);
  assert.equal(isDataUrl(undefined), false);
  assert.equal(isDataUrl(null), false);
  assert.equal(isDataUrl(42), false);
});

test('assertNoDataUrl rejects strings, arrays and nested portfolio images', () => {
  assert.doesNotThrow(() => assertNoDataUrl(['https://example.com/a.jpg'], 'images'));
  assert.doesNotThrow(() => assertNoDataUrl(undefined, 'images'));
  assert.doesNotThrow(() => assertNoDataUrl([], 'images'));
  assert.throws(() => assertNoDataUrl('data:image/jpeg;base64,abc', 'avatar'), DataUrlMediaError);
  assert.throws(
    () => assertNoDataUrl(['https://example.com/a.jpg', 'data:image/png;base64,abc'], 'images'),
    /images\[1\]/
  );
  assert.throws(
    () => assertNoDataUrl([{ title: 'Job', images: ['data:image/jpeg;base64,abc'] }], 'portfolio'),
    /portfolio\[0\]\.images\[0\]/
  );
});

test('assertNoDataUrl allows data URLs when explicitly permitted (demo)', () => {
  assert.doesNotThrow(() =>
    assertNoDataUrl(['data:image/jpeg;base64,abc'], 'images', { allowDataUrls: true })
  );
});

test('findDataUrlPaths and stripDataUrls', () => {
  assert.deepEqual(findDataUrlPaths({ a: 'data:x', b: ['https://e.com', 'data:y'] }, 'root'), [
    'root.a',
    'root.b[1]',
  ]);
  assert.deepEqual(stripDataUrls(['https://e.com/a.jpg', 'data:image/jpeg;base64,x', '']), [
    'https://e.com/a.jpg',
    '',
  ]);
  assert.deepEqual(stripDataUrls(undefined), []);
});

test('image upload validation', () => {
  assert.equal(validateImageFileMeta({ type: 'image/jpeg', size: 1024 }), null);
  assert.match(validateImageFileMeta({ type: 'application/pdf', size: 1024 })!, /image file/);
  assert.match(validateImageFileMeta({ type: '', size: 1024 })!, /image file/);
  assert.match(
    validateImageFileMeta({ type: 'image/png', size: MAX_IMAGE_INPUT_BYTES + 1 })!,
    /20MB/
  );
  assert.match(validateImageFileMeta({ type: 'image/png', size: 0 })!, /empty/);
});

test('video upload validation caps size at 15MB and duration at 30s', () => {
  assert.equal(validateVideoFileMeta({ type: 'video/mp4', size: 1024 }, 29.5), null);
  assert.equal(validateVideoFileMeta({ type: 'video/webm', size: MAX_VIDEO_BYTES }, 30), null);
  assert.match(validateVideoFileMeta({ type: 'image/jpeg', size: 1024 })!, /video file/);
  assert.match(
    validateVideoFileMeta({ type: 'video/mp4', size: MAX_VIDEO_BYTES + 1 }, 10)!,
    /15MB/
  );
  assert.match(validateVideoFileMeta({ type: 'video/mp4', size: 1024 }, 31)!, /30 seconds/);
  assert.match(validateVideoFileMeta({ type: 'video/mp4', size: 0 })!, /empty/);
});
