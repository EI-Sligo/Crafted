import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foundingBannerText } from './offers';

test('offer banner uses live plan name and values', () => {
  assert.equal(
    foundingBannerText({ enabled: true, percent: 50, months: 12, places: 100, claimed: 0, left: 100 }),
    'Founding Members — 50% off for 12 months. 100 of 100 places left, applied automatically at checkout.',
  );
  assert.equal(
    foundingBannerText({ name: 'Winter Launch', enabled: true, percent: 25, months: 6, places: 40, claimed: 5, left: 35 }),
    'Winter Launch — 25% off for 6 months. 35 of 40 places left, applied automatically at checkout.',
  );
});

test('editable banner text with placeholders wins', () => {
  assert.equal(
    foundingBannerText({ name: 'Founding Members', bannerText: '{name}: {percent}% off for {months} months — {left} places left!', enabled: true, percent: 50, months: 12, places: 100, claimed: 3, left: 97 }),
    'Founding Members: 50% off for 12 months — 97 places left!',
  );
});

test('offer banner hidden when disabled or full', () => {
  assert.equal(foundingBannerText({ enabled: false, percent: 50, months: 12, places: 100, claimed: 0, left: 100 }), null);
  assert.equal(foundingBannerText({ enabled: true, percent: 50, months: 12, places: 100, claimed: 100, left: 0 }), null);
  assert.equal(foundingBannerText(null), null);
});
