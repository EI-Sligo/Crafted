import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCountryPack, selectableCountryPacks, formatMoney, formatDate, formatDistance, validatePhone, credentialLabel, credentialById, credentialsForTrades, apprenticeStageLabel, formatLocation } from './index';

test('pack selection defaults to IE for existing/unknown users', () => {
  assert.equal(getCountryPack(undefined).code, 'IE');
  assert.equal(getCountryPack(null).code, 'IE');
  assert.equal(getCountryPack('XX').code, 'IE');
  assert.equal(getCountryPack('GB').code, 'GB');
  assert.equal(getCountryPack('United Kingdom').code, 'GB');
});

test('UK pack is feature-flagged off by default', () => {
  assert.deepEqual(selectableCountryPacks({}).map(p=>p.code), ['IE']);
  assert.deepEqual(selectableCountryPacks({VITE_ENABLE_UK:'true'}).map(p=>p.code), ['IE','GB']);
});

test('currency formatting per pack', () => {
  assert.equal(formatMoney(getCountryPack('IE'), 29), '€29.00');
  assert.equal(formatMoney(getCountryPack('GB'), 29), '£29.00');
  assert.equal(formatMoney(getCountryPack('IE'), 0.99), '€0.99');
});

test('date and distance formatting per pack', () => {
  assert.match(formatDate(getCountryPack('IE'), '2027-04-01'), /1 Apr 2027/);
  assert.match(formatDate(getCountryPack('GB'), '2027-04-01'), /1 Apr 2027/);
  assert.equal(formatDistance(getCountryPack('IE'), 50), '50 km');
  assert.equal(formatDistance(getCountryPack('GB'), 50), '31 mi');
});

test('credential labels per pack', () => {
  assert.equal(credentialLabel(getCountryPack('IE'), 'site_safety'), 'Safe Pass');
  assert.equal(credentialLabel(getCountryPack('GB'), 'site_safety'), 'CSCS card');
  assert.equal(credentialById(getCountryPack('IE'), 'industry_body')?.shortLabel, 'CIF');
  assert.equal(credentialById(getCountryPack('GB'), 'electrical_registration')?.shortLabel, 'ECS/JIB');
  assert.equal(credentialById(getCountryPack('IE'), 'apprenticeship_authority')?.shortLabel, 'SOLAS');
  assert.equal(credentialLabel(getCountryPack('IE'), 'gas_registration'), 'RGII');
  assert.equal(credentialLabel(getCountryPack('GB'), 'gas_registration'), 'Gas Safe Register');
});

test('apprentice stages and locations per pack', () => {
  assert.equal(apprenticeStageLabel(getCountryPack('IE'), 2), 'Phase 2');
  assert.equal(apprenticeStageLabel(getCountryPack('GB'), 2), 'Year 2');
  assert.equal(formatLocation(getCountryPack('IE'), {town:'Sligo Town', county:'Sligo'}), 'Sligo Town, Co. Sligo');
  assert.equal(formatLocation(getCountryPack('GB'), {town:'Leeds', county:'West Yorkshire'}), 'Leeds, West Yorkshire');
  assert.ok(getCountryPack('GB').locations.some(l=>l.town==='London'));
});

test('phone validation per pack', () => {
  assert.ok(validatePhone(getCountryPack('IE'), '087 123 4567'));
  assert.ok(validatePhone(getCountryPack('IE'), '+353871234567'));
  assert.ok(validatePhone(getCountryPack('GB'), '07700 900123'));
  assert.ok(!validatePhone(getCountryPack('GB'), '087 123 4567'));
});

test('credential catalogue covers all trades, not just electrical', () => {
  const ie = getCountryPack('IE');
  const ids = ie.credentials.map((c) => c.id);
  for (const id of ['site_safety', 'gas_registration', 'f_gas', 'cscs_plant', 'cscs_scaffolding', 'cscs_roofing', 'ipaf', 'manual_handling', 'industry_body', 'apprenticeship_authority']) {
    assert.ok(ids.includes(id as never), `IE catalogue missing ${id}`);
  }
  const tiler = credentialsForTrades(ie, ['Tiling']).map((c) => c.id);
  assert.ok(tiler.includes('site_safety'));
  assert.ok(!tiler.includes('electrical_registration'));
});
