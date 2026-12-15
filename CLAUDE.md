# CLAUDE.md

LOGIQUE-branded "app store" for every Loadly app build. A Node script pulls the
Loadly API into `data/apps.json`; `scripts/build-site.mjs` copies the site into
`_site/` with one `index.html` per client, app and squad page; plain
HTML/CSS/JS renders them. No npm dependencies. A Cloudflare Worker in
`worker/` optionally serves fresh signed APK links.

File and function map: [docs/INDEX.md](docs/INDEX.md). User-facing setup and
the reasoning behind most rules below: [README.md](README.md).

## Response style

Default to caveman ultra in every reply (invoke `Skill(caveman)` with
`ultra`). Drop articles, filler and hedging; fragments are fine; abbreviate
prose words (DB, auth, config, fn); use arrows for causality (X → Y). Never
abbreviate code, function names, API names, paths or error strings. Use normal
prose for security warnings, confirmations of irreversible actions, and
multi-step instructions where order matters. Commit messages, PR text, code
comments and docs stay in normal prose. Turn it off when the user says "stop
caveman" or "normal mode".

## Commands

```bash
npm test          # node --test scripts/**/*.test.mjs, no network
npm run sync      # needs LOADLY_API_KEY in .env, hits the live Loadly API
npm run build     # writes _site/ (pages from PAGES/SQUADS), no network, no key
npm run serve     # build, then python3 http.server on :8080 serving _site/
```

Sync needs Node 18+; `npm test` needs Node 21+ (glob in `node --test`). CI
uses 22. Nothing to install. Real environment variables win over `.env`;
`.env` only fills unset ones.

## Rules

- **API keys never reach the browser.** Only `scripts/sync.mjs` and
  `worker/index.js` read `LOADLY_API_KEY` / `LOADLY_API_KEYS`. Never add them
  to `assets/`, `data/`, or anything the workflow copies into `_site/`.
- **Several Loadly accounts merge into one list.** `LOADLY_API_KEY` is account
  `default`; `LOADLY_API_KEYS` (JSON, account name → key) adds more. Each app
  in `apps.json` carries its `account` name so the worker picks the right key.
  An app listed by two accounts appears once, under the first. A failing
  account is skipped with a warning; the sync fails only when every account
  fails. Set `LOADLY_API_KEYS` in `.env`, the GitHub secret and the worker
  secret, all with the same value.
- **Never fetch or publish passwords, invitation data or question answers.**
  Protected apps (`isProtected`) get a lock badge. Only apps with
  `downloadable: true` get a download button: public apps, plus
  password-protected Android apps (`siteDownload` in `INSTALL_TYPES`).
  Invitation and question apps stay locked. The worker enforces the same
  check against the published `data/apps.json`.
- **Build passwords live only in worker secrets:** `BUILD_PASSWORD` (shared
  by every app) and `BUILD_PASSWORDS` (JSON, appKey → password, wins over the
  shared one). The API key does not skip a password; `/app/install` returns
  code 1050 without it. Never put passwords in `.env`, `data/`, `assets/` or
  the repo. A password app with no password falls back to its loadly.io
  install page.
- **Grouping and page logic live in `scripts/`, never in `assets/app.js`.**
  `sync.mjs` writes `groupKey` / `groupLabel` and sorts with `compareApps`;
  `pages.mjs` turns `PAGES` / `SQUADS` / `HIDDEN` into rows with prod/stg/dev
  builds, written by `build-site.mjs` to `data/pages.json`. The page reads both
  JSON files and keeps their order.
- **Pages are config, not code.** Client pages (`/ax`), squad pages (`/ai`,
  `/ad`, `/jw`) and hidden apps live in `PAGES`, `SQUADS` and `HIDDEN` in
  `scripts/loadly.config.mjs`. Every page is public; it is a filter, not
  access control. Apps on no client page appear under "Other" on the default
  squad page. `npm run build` fails on bad or duplicate slugs and warns on
  shortcuts that match no app. A config change deploys without an API call.
- **`index.html` is a template.** `{{ROOT}}`, `{{VERSION}}`, `{{VIEW}}`,
  `{{PAGE}}`, `{{APP}}` and `{{TITLE}}` are filled by `build-site.mjs`; open
  the site through `npm run serve`, not the repo copy.
- **iOS builds get "Open in Loadly"** (their loadly.io page), never a direct
  install link, until the plist URL stops returning 404.
- **Changelogs are shown as written.** `changelog` comes from
  `buildUpdateDescription`, capped at 2000 chars by `cleanChangelog`, and is
  rendered as text only (no `innerHTML` anywhere in `assets/app.js`).
- **API shape changes go in `scripts/loadly.config.mjs`** (`FIELDS`,
  `ENDPOINTS`, `PLATFORMS`, `INSTALL_TYPES`, `REQUEST_DELAY_MS`). Adding a new
  card field = map it in `FIELDS` + `normalize()`, then render it in
  `assets/app.js`.
- **Keep `data/apps.json` small and public-safe.** `description` is
  skipped on purpose. Add only fields the page renders.
- `data/apps.json` is committed (CI commits it as `chore: sync Loadly links`).
  `data/downloads.json` is gitignored but deployed. Don't hand-edit either;
  rerun the sync.
- `sync.mjs` only runs `main()` when executed directly, so tests can import
  its helpers. Export any new pure helper you want to test from the
  `export { ... }` line near the bottom.
- Browser code is one IIFE in `assets/app.js`, `'use strict'`, no modules, no
  libraries. Wrap every `localStorage` access in try/catch, as the existing
  code does.

## Testing

Tests cover the pure functions and the site build: grouping
(`scripts/grouping.test.mjs`), signed-URL parsing
(`scripts/downloads.test.mjs`), account parsing (`scripts/accounts.test.mjs`),
changelog cleaning (`scripts/changelog.test.mjs`), page resolution
(`scripts/pages.test.mjs`) and the generated `_site` tree
(`scripts/build-site.test.mjs`). When you change `groupKeyFor`, `cleanName`,
`assignGroups`, `compareApps`, `parseSignedUrl`, `parseAccounts`,
`cleanChangelog`, `envOf`, `slugify`, `resolvePages` or `buildSite`, add a
case (`groupKeyOf` too). Tests read the frozen `scripts/fixtures/apps.json`,
never the live `data/apps.json`: CI tests before it syncs, so a test tied to
live data would fail forever after a Loadly rename and freeze the site. `worker/index.js` has no tests. UI changes have no tests; check them with `npm run serve` against a
real `data/apps.json`.

## Deploy

`.github/workflows/sync.yml` runs every 30 min, on push to `main`, and on
demand: `npm test` → `npm run sync` → commit `data/apps.json` (3 push retries
with rebase) → `SITE_VERSION=<short sha> node scripts/build-site.mjs` → publish
`_site/` to GitHub Pages. A failing test or a `PAGES` config error blocks the
deploy. Every generated page gets `?v=<short sha>` on its CSS/JS URLs for
cache busting; the repo template stays unversioned. A newer run cancels one in progress (`concurrency: pages`). The
repo is public and the site is live at
`https://logique-id.github.io/loadly-terminal/`, so everything in
`data/apps.json` is public.

Worker: `cd worker && npx wrangler secret put LOADLY_API_KEY && npx wrangler deploy`
(plus `npx wrangler secret put LOADLY_API_KEYS` for extra accounts, and
`BUILD_PASSWORD` / `BUILD_PASSWORDS` for password apps), then set
`DOWNLOAD_BASE` in `assets/app.js`. `APPS_URL` in `worker/wrangler.toml`
points at the published `data/apps.json`, cached 5 min (`APPS_CACHE_S`). It points at
`https://loadly-download.yama-lgq.workers.dev`. If `DOWNLOAD_BASE` is empty the
page falls back to `data/downloads.json`, whose links expire about an hour
after each sync.

## Keep docs current

When you add, rename or remove a file or exported function, update
`docs/INDEX.md`. When a rule above changes, update this file and the matching
README section.
