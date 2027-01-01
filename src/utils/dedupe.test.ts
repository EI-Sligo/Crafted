import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupePreferServer, tempDuplicatesOf } from './dedupe';

test('server copy wins over local temp copy even after price edit', () => {
  const local = { id: 'mkt_123', sellerId: 'u1', title: 'Drill', description: 'Good', price: 11 };
  const server = { id: '5ec299bb-5732-4f3a-9853-0a0c44fbb33d', sellerId: 'u1', title: 'Drill', description: 'Good', price: 10 };
  const out = dedupePreferServer([local as any, server as any]);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, server.id);
});

test('tempDuplicatesOf finds local copies with server twins', () => {
  const local = [{ id: 'stolen_1', reporterId: 'u1', itemTitle: 'TEST alert' }, { id: 'stolen_2', reporterId: 'u1', itemTitle: 'Other' }];
  const server = [{ id: '85997ef6-f001-43ce-beed-7feeff3fa975', reporterId: 'u1', itemTitle: 'TEST alert' }];
  assert.deepEqual(tempDuplicatesOf(local as any, server as any).map((i: any) => i.id), ['stolen_1']);
});
