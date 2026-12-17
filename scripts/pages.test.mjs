/**
 * Page resolution decides which apps a client sees on its link and which
 * build sits in which environment column. A mistake here puts the wrong APK
 * behind a client's Install button, so each rule is pinned.
 *
 *   npm test
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { HIDDEN, PAGES, SQUADS } from './loadly.config.mjs';
import { envOf, resolvePages, slugify } from './pages.mjs';

// A frozen copy of data/apps.json. Never read the live file here: CI runs the
// tests before each sync, so a shortcut renamed or deleted on Loadly would fail
// every later run and stop the site from updating.
const realApps = JSON.parse(readFileSync(new URL('./fixtures/apps.json', import.meta.url))).apps;

let seq = 0;
const app = (shortcut, extra = {}) => ({
  buildKey: `bk-${shortcut}-${(seq += 1)}`,
  shortcut,
  name: shortcut,
  identifier: `id.test.${shortcut.replace(/[^a-z0-9]/gi, '')}`,
  platform: 'Android',
  groupLabel: shortcut,
  updated: '2026-12-01 00:00:00',
  ...extra,
});
const squads = { ai: { title: 'Squad AI', default: true }, ad: { title: 'Squad AD' } };

test('envOf reads the environment from the identifier', () => {
  assert.equal(envOf({ identifier: 'id.logique.auctionexpress' }), 'prod');
  assert.equal(envOf({ identifier: 'id.logique.auctionexpress.staging' }), 'stg');
  assert.equal(envOf({ identifier: 'id.logique.auctionexpress.dev' }), 'dev');
  assert.equal(envOf({ identifier: 'id.jba.inventory.flow.live' }), 'prod');
  assert.equal(envOf({ identifier: 'id.co.jba.inspire.dev' }), 'dev');
  assert.equal(envOf({ identifier: 'com.toyotatsusho.automotive.bluetjapan.dev' }), 'dev');
  assert.equal(envOf({ identifier: 'com.bluet.postingtool.stg' }), 'stg');
});

test('envOf reads bracketed markers in the name', () => {
  assert.equal(envOf({ name: '[STG] JBA BASTK', identifier: 'id.logique.jbabastkjba' }), 'stg');
  assert.equal(envOf({ name: 'Guzzilla [DEV]', identifier: 'id.logique.guzilla' }), 'dev');
});

test('envOf falls back to shortcut tokens', () => {
  assert.equal(envOf({ identifier: 'id.logique.guzilla', shortcut: 'guzilla-prd' }), 'prod');
  assert.equal(envOf({ identifier: 'id.co.jba.inspire', shortcut: 'inspection-dev_' }), 'dev');
});

test('envOf maps test-like markers to stg and demo to prod', () => {
  for (const marker of ['uat', 'qa', 'preprod', 'beta', 'test']) {
    assert.equal(envOf({ identifier: `id.acme.app.${marker}` }), 'stg', marker);
  }
  assert.equal(envOf({ identifier: 'com.toyotatsusho.automotive.bluetdemo' }), 'prod');
  assert.equal(envOf({ identifier: 'id.acme.app' }), 'prod');
});

test('slugify makes lowercase dashed slugs', () => {
  assert.equal(slugify('Opportunity Management'), 'opportunity-management');
  assert.equal(slugify('JBA Indonesia iOS'), 'jba-indonesia-ios');
  assert.equal(slugify('HINO-CONNECT'), 'hino-connect');
});

test('real config resolves without errors', () => {
  const { errors, pages, squads: resolved } = resolvePages(realApps, { PAGES, SQUADS, HIDDEN });
  assert.deepEqual(errors, []);
  assert.equal(pages.length, 8);
  assert.deepEqual(resolved.map((s) => s.slug), ['ai', 'ad', 'jw']);
  assert.deepEqual(resolved.find((s) => s.slug === 'ad').pages, ['jba', 'guzzila']);
});

test('ax has an inspection row with three envs and an auction row without prod', () => {
  const { pages } = resolvePages(realApps, { PAGES, SQUADS, HIDDEN });
  const ax = pages.find((page) => page.slug === 'ax');
  const bySlug = Object.fromEntries(ax.rows.map((row) => [row.slug, row]));
  assert.deepEqual(Object.keys(bySlug), ['inspection', 'auction']);
  assert.deepEqual(Object.keys(bySlug.inspection.builds).sort(), ['dev', 'prod', 'stg']);
  assert.equal(bySlug.inspection.defaultEnv, 'prod');
  assert.deepEqual(Object.keys(bySlug.auction.builds).sort(), ['dev', 'stg']);
  assert.equal(bySlug.auction.defaultEnv, 'stg');
  const prodKey = realApps.find((a) => a.shortcut === 'ae-inspection').buildKey;
  assert.equal(bySlug.inspection.builds.prod, prodKey);
});

test('android and ios builds of jba get separate rows', () => {
  const { pages } = resolvePages(realApps, { PAGES, SQUADS, HIDDEN });
  const rows = pages.find((page) => page.slug === 'jba').rows;
  const android = rows.find((row) => row.slug === 'jba-indonesia');
  const ios = rows.find((row) => row.slug === 'jba-indonesia-ios');
  assert.equal(android.platform, 'Android');
  assert.equal(ios.platform, 'iOS');
});

test('hidden apps appear on no page and not in other', () => {
  const result = resolvePages(realApps, { PAGES, SQUADS, HIDDEN });
  const hiddenKey = realApps.find((a) => a.shortcut === 'OywxN4aa').buildKey;
  const keys = [...result.pages.flatMap((p) => p.rows), ...result.other].flatMap((row) =>
    Object.values(row.builds)
  );
  assert.ok(!keys.includes(hiddenKey));
});

test('unknown shortcut in PAGES warns and is skipped', () => {
  const apps = [app('one')];
  const result = resolvePages(apps, {
    SQUADS: squads,
    HIDDEN: [],
    PAGES: { p: { title: 'P', squad: 'ai', apps: ['one', 'gone'] } },
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.filter((w) => w.includes('gone')).length, 1);
  assert.equal(result.pages[0].rows.length, 1);
});

test('unknown shortcut in HIDDEN warns', () => {
  const result = resolvePages([app('one')], {
    SQUADS: squads,
    HIDDEN: ['ghost'],
    PAGES: { p: { title: 'P', squad: 'ai', apps: ['one'] } },
  });
  assert.equal(result.warnings.filter((w) => w.includes('ghost')).length, 1);
});

test('an unmapped app lands in other with a warning', () => {
  const result = resolvePages([app('one'), app('stray', { groupLabel: 'Stray App' })], {
    SQUADS: squads,
    HIDDEN: [],
    PAGES: { p: { title: 'P', squad: 'ai', apps: ['one'] } },
  });
  assert.equal(result.other.length, 1);
  assert.equal(result.other[0].name, 'Stray App');
  assert.ok(result.warnings.some((w) => w.includes('stray')));
});

test('unmapped apps from different sections never merge in other', () => {
  // Two clients each ship an app called "Portal": neither may vanish.
  const result = resolvePages(
    [
      app('one'),
      app('portal-a', { groupLabel: 'Portal', groupKey: 'id.a.portal' }),
      app('portal-b', { groupLabel: 'Portal', groupKey: 'id.b.portal' }),
    ],
    { SQUADS: squads, HIDDEN: [], PAGES: { p: { title: 'P', squad: 'ai', apps: ['one'] } } }
  );
  assert.equal(result.other.length, 2);
  assert.ok(result.other.every((row) => row.builds.prod));
});

test('two builds in one row and env keep the newer one, with a warning', () => {
  const older = app('a', { updated: '2026-01-01 00:00:00' });
  const newer = app('b', { updated: '2026-06-01 00:00:00' });
  const result = resolvePages([older, newer], {
    SQUADS: squads,
    HIDDEN: [],
    PAGES: { p: { title: 'P', squad: 'ai', apps: [{ shortcut: 'a', app: 'X' }, { shortcut: 'b', app: 'X' }] } },
  });
  assert.equal(result.pages[0].rows.length, 1);
  assert.equal(result.pages[0].rows[0].builds.prod, newer.buildKey);
  assert.equal(result.warnings.length, 1);
});

test('an env override wins over the detected env', () => {
  const result = resolvePages([app('a')], {
    SQUADS: squads,
    HIDDEN: [],
    PAGES: { p: { title: 'P', squad: 'ai', apps: [{ shortcut: 'a', env: 'dev' }] } },
  });
  assert.deepEqual(Object.keys(result.pages[0].rows[0].builds), ['dev']);
});

test('bad config is an error', () => {
  const run = (PAGES, SQUADS = squads) => resolvePages([app('a'), app('b')], { PAGES, SQUADS, HIDDEN: [] }).errors;
  const page = (extra = {}) => ({ title: 'P', squad: 'ai', apps: ['a'], ...extra });
  assert.equal(run({ assets: page() }).length, 1, 'reserved slug');
  assert.equal(run({ ai: page() }).length, 1, 'page slug equals a squad slug');
  assert.equal(run({ Bad_Slug: page() }).length, 1, 'slug format');
  assert.equal(run({ p: page({ squad: 'zz' }) }).length, 1, 'unknown squad');
  assert.equal(
    run({ p: page({ apps: [{ shortcut: 'a', app: 'Same' }, { shortcut: 'b', app: 'same', env: 'dev' }] }) }).length,
    1,
    'duplicate row slug'
  );
  assert.equal(run({ p: page() }, { ai: { title: 'A' } }).length, 1, 'no default squad');
  assert.equal(
    run({ p: page() }, { ai: { title: 'A', default: true }, ad: { title: 'B', default: true } }).length,
    1,
    'two default squads'
  );
});
