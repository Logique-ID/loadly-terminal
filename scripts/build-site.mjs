/**
 * Assembles the published site in _site/: copies assets/ and data/, writes
 * data/pages.json from the page config, and writes one index.html per URL
 * (/, /<client>/, /<client>/<app>/, /<squad>/) from the index.html template.
 *
 *   npm run build            # writes _site/
 *   SITE_VERSION=abc1234 node scripts/build-site.mjs   # what CI runs
 *
 * Fails on a config error (bad or duplicate slug), so a wrong config never
 * deploys. Warnings (a shortcut that matches no app, an unmapped app) print
 * and the build goes on.
 */

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as defaultConfig from './loadly.config.mjs';
import { resolvePages } from './pages.mjs';

const escapeHtml = (text) =>
  String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

/** Minimal not-found page. The script finds the site root on GitHub Pages without hardcoding the repo name. */
const NOT_FOUND = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found | LOGIQUE</title>
<style>body{margin:0;font:16px/1.5 "Helvetica Neue",Helvetica,Arial,sans-serif;background:#fff;color:#2a2a2a}
header{background:#0D0D0D;border-bottom:3px solid #F5C518;padding:16px}b{color:#F5C518;letter-spacing:.06em}
main{padding:32px 16px;max-width:640px;margin:0 auto}a{color:#0D0D0D;font-weight:700}</style></head>
<body><header><b>LOGIQUE</b></header><main><h1>Page not found</h1>
<p>This link does not point to an app page. <a id="home" href="./">See all apps</a>.</p></main>
<script>if (location.hostname.endsWith('github.io')) { var s = location.pathname.split('/')[1]; document.getElementById('home').href = s ? '/' + s + '/' : '/'; }</script>
</body></html>
`;

async function buildSite({ root, out, version = '', config = defaultConfig }) {
  const { generatedAt, apps = [] } = JSON.parse(readFileSync(join(root, 'data/apps.json'), 'utf8'));
  const { pages, squads, other, warnings, errors } = resolvePages(apps, config);
  for (const warning of warnings) console.warn(`  ! ${warning}`);
  if (errors.length > 0) throw new Error(`Page config errors:\n  - ${errors.join('\n  - ')}`);

  mkdirSync(out, { recursive: true });
  cpSync(join(root, 'assets'), join(out, 'assets'), { recursive: true });
  cpSync(join(root, 'data'), join(out, 'data'), { recursive: true });
  writeFileSync(join(out, '.nojekyll'), '');
  writeFileSync(join(out, '404.html'), NOT_FOUND);
  writeFileSync(
    join(out, 'data/pages.json'),
    `${JSON.stringify({ generatedAt, pages, squads, other }, null, 2)}\n`
  );

  const template = readFileSync(join(root, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->\n/, '');
  const suffix = version ? `?v=${encodeURIComponent(version)}` : '';
  const write = (path, { view, page = '', app = '', title }) => {
    const depth = path ? path.split('/').length : 0;
    const slots = {
      ROOT: '../'.repeat(depth),
      VERSION: suffix,
      VIEW: view,
      PAGE: page,
      APP: app,
      TITLE: escapeHtml(`${title} | LOGIQUE`),
    };
    const html = template.replace(/\{\{(\w+)\}\}/g, (slot, name) => (name in slots ? slots[name] : slot));
    mkdirSync(join(out, path), { recursive: true });
    writeFileSync(join(out, path, 'index.html'), html);
  };

  write('', { view: 'all', title: 'All apps' });
  for (const page of pages) {
    write(page.slug, { view: 'client', page: page.slug, title: page.title });
    for (const row of page.rows) {
      write(`${page.slug}/${row.slug}`, {
        view: 'detail',
        page: page.slug,
        app: row.slug,
        title: `${row.name} (${page.title})`,
      });
    }
  }
  for (const squad of squads) write(squad.slug, { view: 'squad', page: squad.slug, title: squad.title });

  return { warnings };
}

export { buildSite };

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const out = join(root, '_site');
  if (existsSync(out)) rmSync(out, { recursive: true });
  buildSite({ root, out, version: process.env.SITE_VERSION ?? '' })
    .then(() => console.log(`Built ${out}`))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
