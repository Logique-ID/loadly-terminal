/**
 * The site is served from /loadly-terminal/ on GitHub Pages and from / on
 * localhost, and pages sit one or two folders deep. These tests pin the root
 * prefix every generated page uses to reach assets/ and data/.
 *
 *   npm test
 */

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';

import { buildSite } from './build-site.mjs';

const repo = resolve(fileURLToPath(import.meta.url), '../..');
let root;
let out;

// The build reads <root>/data/apps.json. Point it at the frozen fixture, not
// the live file CI rewrites, so a Loadly rename cannot fail the tests.
before(async () => {
  root = mkdtempSync(join(tmpdir(), 'loadly-root-'));
  cpSync(join(repo, 'index.html'), join(root, 'index.html'));
  cpSync(join(repo, 'assets'), join(root, 'assets'), { recursive: true });
  mkdirSync(join(root, 'data'));
  cpSync(join(repo, 'scripts/fixtures/apps.json'), join(root, 'data/apps.json'));
  out = mkdtempSync(join(tmpdir(), 'loadly-site-'));
  await buildSite({ root, out, version: 'abc' });
});
after(() => {
  rmSync(out, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

const page = (path) => readFileSync(join(out, path, 'index.html'), 'utf8');

test('/ is the all-apps view with versioned assets at the root', () => {
  const html = page('');
  assert.match(html, /data-view="all"/);
  assert.match(html, /data-root=""/);
  assert.match(html, /href="assets\/style\.css\?v=abc"/);
  assert.match(html, /src="assets\/app\.js\?v=abc"/);
});

test('a client page reaches assets one level up', () => {
  const html = page('ax');
  assert.match(html, /data-root="\.\.\/"/);
  assert.match(html, /data-view="client"/);
  assert.match(html, /data-page="ax"/);
  assert.match(html, /src="\.\.\/assets\/app\.js\?v=abc"/);
  assert.match(html, /<title>Auction Express \| LOGIQUE<\/title>/);
});

test('a detail page reaches assets two levels up', () => {
  const html = page('ax/inspection');
  assert.match(html, /data-root="\.\.\/\.\.\/"/);
  assert.match(html, /data-view="detail"/);
  assert.match(html, /data-page="ax"/);
  assert.match(html, /data-app="inspection"/);
  assert.match(html, /<title>Inspection \(Auction Express\) \| LOGIQUE<\/title>/);
  assert.match(html, /href="\.\.\/\.\.\/assets\/style\.css\?v=abc"/);
});

test('a squad page is generated', () => {
  const html = page('ai');
  assert.match(html, /data-view="squad"/);
  assert.match(html, /data-page="ai"/);
});

test('data, assets, 404 and .nojekyll are in place', () => {
  const pages = JSON.parse(readFileSync(join(out, 'data/pages.json'), 'utf8'));
  assert.equal(pages.pages.length, 8);
  assert.equal(pages.squads.length, 3);
  assert.ok(pages.generatedAt);
  assert.ok(existsSync(join(out, 'data/apps.json')));
  assert.ok(existsSync(join(out, 'assets/app.js')));
  assert.ok(existsSync(join(out, '.nojekyll')));
  assert.match(readFileSync(join(out, '404.html'), 'utf8'), /href="\/loadly-terminal\/"|href="\.\/"|href="\/"/);
});

test('a config error stops the build', async () => {
  const bad = mkdtempSync(join(tmpdir(), 'loadly-bad-'));
  try {
    await assert.rejects(
      buildSite({
        root,
        out: bad,
        config: { PAGES: { assets: { title: 'X', squad: 'ai', apps: [] } }, SQUADS: { ai: { title: 'A', default: true } }, HIDDEN: [] },
      }),
      /reserved/
    );
  } finally {
    rmSync(bad, { recursive: true, force: true });
  }
});
