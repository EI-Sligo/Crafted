import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearestTownLocation, townLevelLocation, shouldPersistLocation } from './locationHeal';

test('GPS fix near Sligo snaps label to Sligo Town', () => {
  const loc = nearestTownLocation({ latitude: 54.1933, longitude: -8.3934 });
  assert.equal(loc.town, 'Sligo Town');
  assert.equal(loc.county, 'Sligo');
});

test('townLevelLocation stores town coords, never precise GPS', () => {
  const loc = townLevelLocation({ town: 'Sligo Town', county: 'Sligo', latitude: 54.193312, longitude: -8.393434 });
  assert.equal(loc.latitude, 54.2766);
  assert.equal(loc.longitude, -8.4761);
  const unknown = townLevelLocation({ town: 'Somewhere', county: 'X', latitude: 54.193312, longitude: -8.393434 });
  assert.equal(unknown.latitude, 54.19);
  assert.equal(unknown.longitude, -8.39);
});

test('only GPS/manual persist to profile, IP guesses do not', () => {
  assert.equal(shouldPersistLocation('gps_high'), true);
  assert.equal(shouldPersistLocation('gps_low'), true);
  assert.equal(shouldPersistLocation('manual'), true);
  assert.equal(shouldPersistLocation('ip_network'), false);
  assert.equal(shouldPersistLocation('cached'), false);
  assert.equal(shouldPersistLocation('fallback'), false);
});
