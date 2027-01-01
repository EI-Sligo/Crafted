import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialsFor } from './initials';

test('initialsFor uses first + last name initials', () => {
  assert.equal(initialsFor('Test Profile'), 'TP');
  assert.equal(initialsFor('Declan McMorrow'), 'DM');
  assert.equal(initialsFor('Mary Ann Smith'), 'MS');
});

test('initialsFor handles single names, extra spaces and blanks', () => {
  assert.equal(initialsFor('Declan'), 'D');
  assert.equal(initialsFor('  test   profile '), 'TP');
  assert.equal(initialsFor(''), '');
  assert.equal(initialsFor(null), '');
  assert.equal(initialsFor(undefined), '');
});
