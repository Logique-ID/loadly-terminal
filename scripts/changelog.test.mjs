/**
 * Changelogs come straight from Loadly's buildUpdateDescription and land on a
 * public page, so the cleanup has to be predictable.
 *
 *   npm test
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { cleanChangelog } from './sync.mjs';

test('missing or blank changelog becomes an empty string', () => {
  assert.equal(cleanChangelog(null), '');
  assert.equal(cleanChangelog(undefined), '');
  assert.equal(cleanChangelog('   '), '');
});

test('trims and turns Windows line endings into \\n', () => {
  assert.equal(cleanChangelog('  - fix a\r\n- fix b  '), '- fix a\n- fix b');
});

test('caps long changelogs at the limit, ending with an ellipsis', () => {
  const capped = cleanChangelog('x'.repeat(5000));
  assert.equal(capped.length, 2000);
  assert.ok(capped.endsWith('…'));
});

test('leaves markup alone; escaping is the renderer’s job', () => {
  assert.equal(cleanChangelog('<script>alert(1)</script>'), '<script>alert(1)</script>');
});
