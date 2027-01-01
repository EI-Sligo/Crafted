import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foundingBannerText } from './offers';

test('founding banner uses live offer values', () => {
  assert.equal(
    foundingBannerText({ enabled: true, percent: 50, months: 12, places: 100, claimed: 0, left: 100 }),
    'Founding member offer — 50% off for 12 months. 100 of 100 places left, applied automatically at checkout.',
  );
});

test('founding banner hidden when disabled or full', () => {
  assert.equal(foundingBannerText({ enabled: false, percent: 50, months: 12, places: 100, claimed: 0, left: 100 }), null);
  assert.equal(foundingBannerText({ enabled: true, percent: 50, months: 12, places: 100, claimed: 100, left: 0 }), null);
  assert.equal(foundingBannerText(null), null);
});
