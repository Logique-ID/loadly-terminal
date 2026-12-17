/**
 * Turns data/apps.json plus the PAGES / SQUADS / HIDDEN config into the page
 * map the site renders (_site/data/pages.json). Pure: no network, no files.
 * scripts/build-site.mjs calls it; the browser never recomputes any of this.
 */

import { ENV_SUFFIXES } from './loadly.config.mjs';
import { cleanName } from './sync.mjs';

const ENVS = ['prod', 'stg', 'dev'];
const RESERVED = new Set(['assets', 'data']);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Environment word -> column. Anything unlisted says nothing about the env. */
const ENV_WORDS = {
  dev: 'dev',
  development: 'dev',
  stg: 'stg',
  staging: 'stg',
  stage: 'stg',
  uat: 'stg',
  qa: 'stg',
  preprod: 'stg',
  beta: 'stg',
  test: 'stg',
  prod: 'prod',
  prd: 'prod',
  production: 'prod',
  live: 'prod',
  demo: 'prod',
};

const classify = (word) => ENV_WORDS[String(word ?? '').toLowerCase()] ?? null;

/** Glued markers, longest first so "staging" wins over "stage". */
const GLUED = [...new Set([...ENV_SUFFIXES, ...Object.keys(ENV_WORDS)])]
  .filter((word) => classify(word))
  .sort((a, b) => b.length - a.length);

/**
 * prod, stg or dev for one build. Checks, in order: a bracketed marker in the
 * name ("[STG] JBA BASTK"), the identifier's last segment (".staging"), an
 * environment word glued onto that segment ("bluetdemo"), then the shortcut's
 * dash/underscore tokens ("guzilla-prd", "inspection-dev_"). No marker = prod.
 */
function envOf(app) {
  for (const match of String(app.name ?? '').matchAll(/[[(]\s*([A-Za-z]+)\s*[\])]/g)) {
    const env = classify(match[1]);
    if (env) return env;
  }

  const last = String(app.identifier ?? '').split('.').filter(Boolean).at(-1) ?? '';
  const whole = classify(last);
  if (whole) return whole;
  const lower = last.toLowerCase();
  const glued = GLUED.find((word) => lower.endsWith(word) && lower.length - word.length >= 3);
  if (glued) return classify(glued);

  for (const token of String(app.shortcut ?? '').split(/[-_]+/)) {
    const env = classify(token);
    if (env) return env;
  }
  return 'prod';
}

/** "Opportunity Management" -> "opportunity-management". */
function slugify(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Row builder shared by client pages and the "Other" list. */
function rowCollector(warn, scopeOf = () => '') {
  const rows = new Map();
  const updatedOf = new Map();
  return {
    add(app, name, env, where) {
      const key = `${scopeOf(app)}\u0000${name}\u0000${app.platform}`;
      let row = rows.get(key);
      if (!row) {
        row = { slug: slugify(name), name, platform: app.platform, builds: {} };
        rows.set(key, row);
      }
      const existing = row.builds[env];
      if (existing) {
        const keepNew = String(app.updated ?? '') > String(updatedOf.get(existing) ?? '');
        warn(
          `${where}: "${name}" (${app.platform}) has two ${env} builds; keeping the newer ` +
            `"${keepNew ? app.shortcut : existing}"`
        );
        if (!keepNew) return;
      }
      row.builds[env] = app.buildKey;
      updatedOf.set(app.buildKey, app.updated);
    },
    rows() {
      return [...rows.values()].map((row) => {
        const builds = {};
        for (const env of ENVS) if (row.builds[env]) builds[env] = row.builds[env];
        return { ...row, builds, defaultEnv: ENVS.find((env) => builds[env]) };
      });
    },
  };
}

/**
 * Resolves the config against the apps. Returns the pages in config order,
 * the squads with their page slugs, `other` (apps on no page and not hidden,
 * shown on the default squad page and on /), warnings to print, and errors
 * that must stop the build.
 */
function resolvePages(apps, { PAGES = {}, SQUADS = {}, HIDDEN = [] }) {
  const warnings = [];
  const errors = [];
  const warn = (message) => warnings.push(message);

  const checkSlug = (slug, what) => {
    if (!SLUG.test(slug)) errors.push(`${what} "${slug}": slugs are lowercase letters, digits and dashes`);
    else if (RESERVED.has(slug)) errors.push(`${what} "${slug}" is reserved (${[...RESERVED].join(', ')})`);
  };

  const squadSlugs = Object.keys(SQUADS);
  for (const slug of squadSlugs) checkSlug(slug, 'Squad');
  const defaults = squadSlugs.filter((slug) => SQUADS[slug].default);
  if (defaults.length !== 1) {
    errors.push(`SQUADS needs exactly one default squad, found ${defaults.length}`);
  }

  const byShortcut = new Map(apps.filter((app) => app.shortcut).map((app) => [app.shortcut, app]));
  const hidden = new Set();
  for (const shortcut of HIDDEN) {
    const app = byShortcut.get(shortcut);
    if (app) hidden.add(app.buildKey);
    else warn(`HIDDEN has "${shortcut}", which matches no app shortcut`);
  }

  const mapped = new Set();
  const pages = [];
  for (const [slug, page] of Object.entries(PAGES)) {
    checkSlug(slug, 'Page');
    if (SQUADS[slug]) errors.push(`Page "${slug}" has the same slug as a squad`);
    if (!SQUADS[page.squad]) errors.push(`Page "${slug}" names unknown squad "${page.squad}"`);

    const collector = rowCollector(warn);
    for (const raw of page.apps ?? []) {
      const entry = typeof raw === 'string' ? { shortcut: raw } : raw;
      const app = byShortcut.get(entry.shortcut);
      if (!app) {
        warn(`PAGES.${slug} has "${entry.shortcut}", which matches no app shortcut; skipped`);
        continue;
      }
      if (entry.env && !ENVS.includes(entry.env)) {
        errors.push(`PAGES.${slug}: "${entry.shortcut}" has env "${entry.env}", expected ${ENVS.join('/')}`);
        continue;
      }
      const name = entry.app ?? (cleanName(app.groupLabel) || app.name);
      collector.add(app, name, entry.env ?? envOf(app), `PAGES.${slug}`);
      mapped.add(app.buildKey);
    }

    const rows = collector.rows();
    const seen = new Set();
    for (const row of rows) {
      if (!SLUG.test(row.slug)) errors.push(`PAGES.${slug}: row "${row.name}" has no usable slug`);
      if (seen.has(row.slug)) errors.push(`PAGES.${slug}: two rows share the slug "${row.slug}"`);
      seen.add(row.slug);
    }
    pages.push({ slug, title: page.title, squad: page.squad, rows });
  }

  // Nobody chose these names, so two unrelated apps can clean to the same one.
  // Scope rows by section so neither disappears behind the other.
  const others = rowCollector(warn, (app) => app.groupKey ?? app.shortcut ?? '');
  for (const app of apps) {
    if (mapped.has(app.buildKey) || hidden.has(app.buildKey)) continue;
    const name = cleanName(app.groupLabel) || app.name;
    warn(`"${app.shortcut}" (${app.name}) is on no client page; listed under Other on /${defaults[0] ?? ''}`);
    others.add(app, name, envOf(app), 'Other');
  }

  const squads = squadSlugs.map((slug) => ({
    slug,
    title: SQUADS[slug].title,
    default: Boolean(SQUADS[slug].default),
    pages: pages.filter((page) => page.squad === slug).map((page) => page.slug),
  }));

  return { pages, squads, other: others.rows(), warnings, errors };
}

export { envOf, resolvePages, slugify };
