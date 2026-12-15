# LOGIQUE App Store Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Client pages (`/ax`), app detail pages (`/ax/inspection`), squad pages (`/ai`) and a redesigned `/`, all in a LOGIQUE-branded app store style, with build changelogs.

**Architecture:** `scripts/sync.mjs` adds the changelog to `data/apps.json`. A new pure module `scripts/pages.mjs` turns `apps.json` + the `PAGES`/`SQUADS`/`HIDDEN` config into a page map. A new `scripts/build-site.mjs` writes that map to `_site/data/pages.json` and generates one `index.html` per URL. `assets/app.js` reads which page it is from `<body>` data attributes and renders it.

**Tech Stack:** Node 22 ESM scripts, `node:test`, plain HTML/CSS/JS (one IIFE), GitHub Actions + Pages. No dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-app-store-pages-design.md`. Visual reference: `docs/superpowers/specs/2026-12-15-app-store-pages-mockups/`.

**Refinement of the spec (tell the user):** the spec put page resolution and the `env` field in `sync.mjs` and committed `data/pages.json`. This plan resolves pages in the build step instead (`scripts/pages.mjs`, called by `build-site.mjs`), derives `env` there, and does not commit `pages.json`. Reason: a config-only change (a new page, a moved app) then deploys without calling the Loadly API, and `npm run build` works locally without an API key. The behavior the spec describes is unchanged, and a bad config still blocks the deploy (the build step fails).

## Global Constraints

- No npm dependencies, no browser build step. Browser code stays one IIFE in `assets/app.js`, `'use strict'`, no modules.
- API keys and build passwords never reach `assets/`, `data/` or `_site/`. `worker/` is not modified.
- Every `localStorage` access in try/catch. Session key includes the page slug.
- Text from Loadly (names, changelogs) is set with `textContent`, never `innerHTML`.
- Changelog shown as written on every page; trimmed, capped at 2,000 characters.
- Paths work under `/loadly-terminal/` and on `localhost` root; never hardcode `/loadly-terminal/`.
- Brand: `#F5C518` yellow (actions, accents), `#0D0D0D` black header with 3px yellow bottom stripe, `#2a2a2a` body, `#444444` secondary, `#666666` muted, `#F7F7F7` cards, `#FFFBE6` highlight, `#CCCCCC` borders. `#A07800` only for large text. "LOGIQUE" in capitals. Helvetica stack. WCAG AA on every text pair. No em dashes in UI copy.
- Env chips: PROD black bg + yellow text; STG `#FFFBE6` bg + light border; DEV `#F7F7F7` bg + `#CCCCCC` border.
- iOS builds get "Open link" (loadly.io page), never GET/Install, until the plist 404 is fixed.
- Reserved slugs: `assets`, `data`. Slugs match `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`.
- `npm test` must pass; CI runs it before deploy.

## Review Focus

1. **A page at depth 2 (`/ax/inspection/`) served under `/loadly-terminal/`** must load CSS, JS and both JSON files. Pinned by the build-site test (Task 4) asserting the root prefix per depth, and by the browser check in Task 5.
2. **A shortcut renamed in the Loadly dashboard** must not break the build: warn and skip. Pinned in Task 3 (`unknown shortcut` test).
3. **A brand-new app nobody mapped** must appear on `/ai` and `/` under "Other". Pinned in Task 3 (`unmapped app` test).
4. **An app with no PROD build** (Auction Express Auction) opens its detail page on the first env that exists, and its client page has no empty featured card. Pinned in Task 3 (`defaultEnv` test) and checked in Task 7.
5. **Changelog with odd content** (empty, only whitespace, CRLF, 5,000 chars, `<script>`) renders as text, hidden when empty. Pinned in Task 1 (`cleanChangelog` tests) and checked in Task 7 with `textContent`.

---

### Task 1: Changelog in the sync

**Files:**
- Modify: `scripts/loadly.config.mjs` (`FIELDS`)
- Modify: `scripts/sync.mjs` (`normalize`, builds map in `main`, export line)
- Create: `scripts/changelog.test.mjs`

**Interfaces:**
- Produces: `cleanChangelog(text: unknown, max = 2000): string` exported from `sync.mjs`. `data/apps.json` gains `app.changelog: string` (latest build) and `app.builds[].changelog: string`. Empty string = no changelog.

- [ ] **Step 1: Write failing tests** in `scripts/changelog.test.mjs`:
  - `cleanChangelog(null)`, `cleanChangelog(undefined)`, `cleanChangelog('   ')` → `''`
  - `cleanChangelog('  - fix a\r\n- fix b  ')` → `'- fix a\n- fix b'`
  - `cleanChangelog('x'.repeat(5000)).length` → `2000`, and it ends with `'…'`
  - `cleanChangelog('<script>alert(1)</script>')` → unchanged string (escaping is the renderer's job)
- [ ] **Step 2:** `npm test` → FAIL (`cleanChangelog` not exported).
- [ ] **Step 3:** Add `changelog: ['buildUpdateDescription']` to `FIELDS`. Implement `cleanChangelog` (CRLF → LF, trim, cap to `max` chars including the trailing `…`). In `normalize` set `changelog: cleanChangelog(pick(raw, 'changelog'))`; in the builds map add `changelog: cleanChangelog(pick(build, 'changelog'))`. Export it. Remove the "skipped on purpose" comment wherever it refers to `updateDescription` in code.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(sync): add build changelogs from buildUpdateDescription`.

Note: `/app/builds` returning `buildUpdateDescription` was verified by a read-only probe on 2026-12-15. No extra API calls.

### Task 2: Page config

**Files:**
- Modify: `scripts/loadly.config.mjs` (add `SQUADS`, `PAGES`, `HIDDEN` after `CHANNELS`)

**Interfaces:**
- Produces: `SQUADS: Record<slug, { title: string, default?: true }>`, `PAGES: Record<slug, { title: string, squad: string, apps: Array<string | { shortcut: string, app?: string, env?: 'prod'|'stg'|'dev' }> }>`, `HIDDEN: string[]`. Object key order is page order on `/`.

- [ ] **Step 1:** Add exactly this config (row names chosen so detail slugs come out short):

```js
export const SQUADS = {
  ai: { title: 'Squad AI', default: true },
  ad: { title: 'Squad AD' },
  jw: { title: 'Squad JW' },
};

export const HIDDEN = ['OywxN4aa']; // HINO-CONNECT 1.8, superseded by WoAHh4y9

const named = (app, ...shortcuts) => shortcuts.map((shortcut) => ({ shortcut, app }));

export const PAGES = {
  ax: { title: 'Auction Express', squad: 'ai', apps: [
    ...named('Inspection', 'ae-inspection', 'ae-inspect-stg', 'ax-inspect-dev'),
    ...named('Auction', 'ae-auction-stg', 'ae-auction-dev'),
  ] },
  'blue-t-cambodia': { title: 'Blue-T Cambodia', squad: 'ai', apps: [
    ...named('Blue-T', 'blue-t-cambodia', 'blue-t-cam-dev'),
    ...named('Opportunity Management', 'opp-mgmt-kh'),
    ...named('Posting Tool', 'posting-tool-kh'),
  ] },
  'blue-t-srilanka': { title: 'Blue-T Sri Lanka', squad: 'ai', apps: [
    ...named('Blue-T', 'bluet-lk-dev'),
    ...named('Blue-T Demo', 'blue-t-demo'),
    ...named('Opportunity Management', 'opp-mgmt-lk', 'opp-mgmt-stg', 'ZQ81vzcv'),
    ...named('Posting Tool', 'posting-tool-lk', 'posting-tool-stg', 'B6L7MgiO'),
  ] },
  'blue-t-japan': { title: 'Blue-T Japan', squad: 'ai', apps: [...named('Blue-T', 'blue-t-japan-dev')] },
  'assist-forward': { title: 'Assist Forward', squad: 'ai', apps: [
    ...named('Assist Forward', 'apple-af', 'apple-af-stg', 'apple-af-dev'),
    ...named('AF Inspect', 'af-inspect'),
  ] },
  jba: { title: 'JBA', squad: 'ad', apps: [
    ...named('JBA Indonesia', 'jba-bidding', 'jba-bidding-stg', 'jba-bidding-dev'),
    ...named('JBA Indonesia iOS', 'jba-bidding-ios'),
    ...named('BASTK', 'jba-ebastk-stg', 'jba-ebastk-dev'),
    ...named('Inventory Flow Control', 'jba-inv-live', 'jba-inv-stg', 'jba-inv-dev'),
    ...named('Car Inspection', 'jba-car-inspect'),
    ...named('Bike Inspection', 'jba-bike-inspect'),
    ...named('Inspire', 'inspection_', 'inspection-dev_'),
  ] },
  guzzila: { title: 'Guzzilla', squad: 'ad', apps: [...named('Guzzilla', 'guzilla-prd', 'guzilla-stg', 'guzilla-dev')] },
  hino: { title: 'HINO', squad: 'jw', apps: [...named('HINO-CONNECT', 'WoAHh4y9')] },
};
```

- [ ] **Step 2:** Document each export with a short doc comment in the same style as `CHANNELS`. `npm test` → PASS (no behavior yet).
- [ ] **Step 3:** Commit `feat(config): add client pages, squads and hidden apps`.

### Task 3: Page resolution (pure)

**Files:**
- Create: `scripts/pages.mjs`
- Create: `scripts/pages.test.mjs`

**Interfaces:**
- Consumes: `cleanName` from `./sync.mjs`; `ENV_SUFFIXES` from `./loadly.config.mjs`.
- Produces (all exported):
  - `envOf(app: { identifier?, name?, shortcut? }): 'prod' | 'stg' | 'dev'`
  - `slugify(text: string): string`
  - `resolvePages(apps: App[], config: { PAGES, SQUADS, HIDDEN }): { pages, squads, other, warnings: string[], errors: string[] }`
  - Shapes:
    - `Row = { slug: string, name: string, platform: string, builds: { prod?: buildKey, stg?: buildKey, dev?: buildKey }, defaultEnv: 'prod'|'stg'|'dev' }`
    - `pages: Array<{ slug, title, squad, rows: Row[] }>` in config order
    - `squads: Array<{ slug, title, pages: string[] }>` in config order
    - `other: Row[]` (unmapped, not hidden; `slug` = slugify(name), no detail page)

- [ ] **Step 1: Write failing tests** (use real shapes from `data/apps.json`):
  - `envOf`: `id.logique.auctionexpress` → prod; `id.logique.auctionexpress.staging` → stg; `id.logique.auctionexpress.dev` → dev; `id.jba.inventory.flow.live` → prod; name `[STG] JBA BASTK` → stg; `id.co.jba.inspire.dev` → dev; `com.toyotatsusho.automotive.bluetjapan.dev` → dev; `com.bluet.postingtool.stg` → stg; identifier `id.logique.guzilla` + shortcut `guzilla-prd` → prod; shortcut `inspection-dev_` with no marker elsewhere → dev; `uat`/`qa`/`preprod`/`beta`/`test` markers → stg; `demo` → prod.
  - `slugify('Opportunity Management')` → `'opportunity-management'`; `slugify('JBA Indonesia iOS')` → `'jba-indonesia-ios'`; `slugify('HINO-CONNECT')` → `'hino-connect'`.
  - `resolvePages` on `data/apps.json` + real config: page `ax` has rows `inspection` (builds prod/stg/dev) and `auction` (stg/dev, `defaultEnv: 'stg'`); `jba` has `jba-indonesia` (Android) and `jba-indonesia-ios` as separate rows; `OywxN4aa` appears nowhere; `errors` is empty.
  - unknown shortcut in `PAGES` → one warning naming it, no error.
  - unknown shortcut in `HIDDEN` → one warning.
  - app on no page and not hidden → in `other`, plus a warning.
  - two builds with same row name + platform + env → warning, newer `updated` wins.
  - `env` override in an entry wins over `envOf`.
  - errors: page slug `assets`; page slug equal to a squad slug; slug `Bad_Slug`; page whose `squad` is not in `SQUADS`; two row slugs equal within one page. `SQUADS` with zero or two `default: true` → error.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement in `scripts/pages.mjs`. `envOf` checks name brackets, then identifier trailing segment, then glued suffix on the last identifier segment, then shortcut tokens split on `-`/`_`; `dev|development` → dev, `stg|staging|stage|uat|qa|preprod|beta|test` → stg, anything else (incl. `prod|prd|live|production|demo` or no marker) → prod. Row grouping key = `name + platform`; row name = entry `app` ?? `cleanName(groupLabel)`. `defaultEnv` = first of prod, stg, dev present. The default squad's page list is its own pages; `other` is reported separately.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: resolve client and squad pages from config`.

### Task 4: Site builder

**Files:**
- Create: `scripts/build-site.mjs`
- Create: `scripts/build-site.test.mjs`
- Modify: `package.json` (`build`, `serve`)
- Modify: `index.html` (template only; content in Task 5)
- Modify: `.gitignore` (add `_site/`)

**Interfaces:**
- Consumes: `resolvePages` (Task 3), config (Task 2).
- Produces: `buildSite({ root: string, out: string, version?: string }): Promise<{ warnings: string[] }>` exported; throws on `errors`. CLI: `node scripts/build-site.mjs` → `out = _site`, `version = process.env.SITE_VERSION`.
- Contract with `app.js`: every generated page's `<body>` has `data-root` (`""`, `"../"` or `"../../"`), `data-view` (`all` | `client` | `detail` | `squad`), `data-page` (client or squad slug, empty on `/`), `data-app` (row slug on detail pages). CSS/JS URLs are `${root}assets/...` plus `?v=${version}` when a version is given. `_site/data/pages.json` = `{ generatedAt, pages, squads, other }`.

- [ ] **Step 1: Write failing tests** with a temp `out` dir and the real repo as `root`:
  - `_site/index.html` has `data-view="all"` and `href="assets/style.css?v=abc"` (version `abc`).
  - `ax/index.html`: `data-root="../"`, `data-view="client"`, `data-page="ax"`, script src `../assets/app.js?v=abc`.
  - `ax/inspection/index.html`: `data-root="../../"`, `data-view="detail"`, `data-app="inspection"`.
  - `ai/index.html`: `data-view="squad"`, `data-page="ai"`.
  - `data/pages.json` parses and has 8 pages and 3 squads; `data/apps.json` and `assets/app.js` are copied; `404.html` exists and links to the root; `.nojekyll` exists.
  - A config error makes `buildSite` reject (pass a config override parameter, or stub via a small `config` option).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement. Put placeholders in `index.html` (`{{ROOT}}`, `{{VIEW}}`, `{{PAGE}}`, `{{APP}}`, `{{VERSION}}`, `{{TITLE}}`) and have the builder replace them; the repo copy of `index.html` is a template now. Page `<title>`: `"<page title> · LOGIQUE"`, detail: `"<row name> · <page title> · LOGIQUE"`. Print warnings, exit 1 on error. Copy `assets/`, `data/`, `.nojekyll` (copy `data/downloads.json` only if present).
- [ ] **Step 4:** `package.json`: `"build": "node scripts/build-site.mjs"`, `"serve": "node scripts/build-site.mjs && python3 -m http.server 8080 -d _site"`. `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: generate one page per client, app and squad`.

### Task 5: Browser shell, routing and shared components

**Files:**
- Modify: `assets/app.js` (rewrite)
- Modify: `assets/style.css` (rewrite)
- Modify: `index.html` (new shell, still the Task 4 template)

**Interfaces:**
- Consumes: body data attributes and `data/pages.json` (Task 4), `data/apps.json` (Task 1).
- Produces (inside the IIFE, used by Tasks 6–8): `state = { apps: Map<buildKey, App>, pages, squads, other, downloads, root, view, page, app }`; `getButton(app, { size: 'pill'|'big' }) → Element|null` (worker link for downloadable Android as today; iOS → `null`); `openLink(app)`; `envChip(env)`; `appIcon(app, px)`; `header({ eyebrow, title, subtitle, back? })`; `footer()`; `pageHref(pageSlug, rowSlug?)` (prefixes `state.root`); `changelogBlock(text)` (renders lines with `textContent`, `- ` lines as `<ul>`); `formatSize`, `formatDate`, `formatRelative`, `formatDelta`; `session.read()/write()` keyed `loadly.session.v2:<view>:<page>`.

- [ ] **Step 0:** Do Task 10 Step 1 now (one local sync with the user's key), so Tasks 5–8 are built against real changelogs. Keep `data/` uncommitted from here on.
- [ ] **Step 1:** New `index.html` shell: header slot, `<main id="view">`, footer, one script. Keep the meta description. Favicon stays inline SVG.
- [ ] **Step 2:** `app.js`: read body attributes, fetch `${root}data/apps.json`, `${root}data/pages.json`, `${root}data/downloads.json` (optional), build `state`, dispatch to `renderAll`, `renderClient`, `renderDetail`, `renderSquad` (stubs that render the header until Tasks 6–8). Unknown page/app slug → a "Page not found" message with a link to `/`. Load error → message that says to run `npm run build` locally.
- [ ] **Step 3:** `style.css`: brand tokens on `:root`, header, footer, chips, pill and big buttons, list rows, cards, mobile first (base at 360px, two-column detail at ≥ 900px). Remove old card styles.
- [ ] **Step 4:** `npm run serve`, open `http://localhost:8080/`, `/ax/`, `/ax/inspection/`, `/ai/`, `/nope/`: each shows the branded header with the right title and no console errors; CSS and JS load at every depth.
- [ ] **Step 5:** Commit `feat(ui): branded shell, routing and shared components`.

### Task 6: Client page `/<client>`

**Files:** Modify `assets/app.js` (`renderClient`), `assets/style.css`.

**Interfaces:** Consumes Task 5 components; `pages[i].rows`.

- [ ] **Step 1:** Header: eyebrow "LOGIQUE", title = page title, subtitle `"<n> apps · updated <latest date>"`.
- [ ] **Step 2:** Featured card: the most recently updated PROD build on the page (skip the card if the page has no PROD build), with GET.
- [ ] **Step 3:** One section per row: rows for each env in order prod, stg, dev that exists, each with icon, name, env chip, `version · size`, GET (or "Open link" for iOS / non-downloadable). Tapping the row (not the button) goes to `pageHref(page, row.slug)`.
- [ ] **Step 4:** Check `/ax/`, `/jba/`, `/blue-t-srilanka/` at 390px and 1280px: matches `client-and-detail.html` mockup layout; JBA iOS row shows "Open link"; Auction has no PROD and `/ax` featured card shows Inspection.
- [ ] **Step 5:** Commit `feat(ui): client store page`.

### Task 7: Detail page `/<client>/<app>`

**Files:** Modify `assets/app.js` (`renderDetail`), `assets/style.css`.

**Interfaces:** Consumes Task 5 components; `row.builds`, `row.defaultEnv`, `app.builds[]` with `changelog`.

- [ ] **Step 1:** Back link to the client page; big icon, row name, "LOGIQUE", env chip, platform.
- [ ] **Step 2:** Env switch showing only envs in `row.builds`; selected env in the URL as `?env=` (default `row.defaultEnv`).
- [ ] **Step 3:** Stats (version, size, updated; plus versions count at ≥ 900px), big Install button (`getButton` big; iOS → "Open link"), Copy link, Share (`navigator.share` when available, else hidden).
- [ ] **Step 4:** "What's new" = `changelogBlock(app.changelog)`, hidden when empty. "Version history" = `app.builds` as expandable rows (`<details>`): version (build number), date, size, size delta vs the next older build, changelog inside. No download buttons.
- [ ] **Step 5:** ≥ 900px: two columns, Install + QR (`app.qrCodeUrl`) + "Scan with your Android phone to install." in the side panel.
- [ ] **Step 6:** Check `/ax/inspection/`, `/ax/auction/` (opens on STG), `/jba/jba-indonesia-ios/`, `/guzzila/guzzilla/` (empty changelog → no "What's new"). In devtools, temporarily set one changelog to `<img src=x onerror=alert(1)>` in `_site/data/apps.json` and confirm it shows as text.
- [ ] **Step 7:** Commit `feat(ui): store-style app detail page with changelog`.

### Task 8: Squad page and `/`

**Files:** Modify `assets/app.js` (`renderSquad`, `renderAll`), `assets/style.css`.

**Interfaces:** Consumes Task 5 components; `squads`, `pages`, `other`.

- [ ] **Step 1:** Header with "QA · internal", search box and env filter (All, DEV, STG, PROD). Filter + query in URL (`?q=`, `?env=`) and in the per-page session; URL wins over session.
- [ ] **Step 2:** "Recently updated": builds of this squad updated in the last 14 days, newest first; env chip, `version (build)`, relative date, GET.
- [ ] **Step 3:** One section per client page of the squad (default squad: plus "Other" from `other`). ≥ 900px: table, rows = app rows, columns PROD/STG/DEV, cell = GET + version + build-number badge + date, or "No build". < 900px: one row per app with the builds matching the env filter. Row name links to the detail page (not for "Other").
- [ ] **Step 4:** Search matches row name, page title, version, identifier, changelog.
- [ ] **Step 5:** `renderAll` = same renderer over every page in config order + "Other", header "All apps" (no "QA" tag).
- [ ] **Step 6:** Check `/ai/`, `/ad/`, `/jw/`, `/` at 390px and 1280px against `squad.html`; search "inspection" and env DEV filter; reload keeps them; `/ax/` is not affected by `/` session.
- [ ] **Step 7:** Commit `feat(ui): squad and all-apps pages`.

### Task 9: CI and docs

**Files:**
- Modify: `.github/workflows/sync.yml` ("Assemble site" step)
- Modify: `CLAUDE.md`, `README.md`, `docs/INDEX.md`

- [ ] **Step 1:** Replace the "Assemble site" run block with `SITE_VERSION=${GITHUB_SHA::7} node scripts/build-site.mjs`. Upload path stays `_site`.
- [ ] **Step 2:** Docs: remove "updateDescription skipped on purpose" (CLAUDE.md, README "When the Loadly API changes"); add `changelog`; add `PAGES`/`SQUADS`/`HIDDEN` (how to add a client page, move an app, hide an app); `scripts/pages.mjs`, `scripts/build-site.mjs`, `npm run build`, new `serve`; URL list; `index.html` is now a template; update the grouping rule to "grouping and page logic live in `scripts/`, never in `assets/app.js`"; site title "LOGIQUE"; the iOS "Open link" rule; new tests in the Testing section.
- [ ] **Step 3:** `npm test` → PASS; `npm run build` → no errors, warnings only for expected cases.
- [ ] **Step 4:** Commit `ci: build per-page site; docs for app store pages`.

### Task 10: Real data check before merge

- [ ] **Step 1:** Ask the user for the Loadly key(s) via the private secret card (`delivery: file`) and run `npm run sync` with `LOADLY_API_KEY` (and `LOADLY_API_KEYS` if they give the second account) set from the files, so `data/apps.json` carries real changelogs. Delete the key files after.
- [ ] **Step 2:** `npm run serve` and check every page with real changelogs at 390px and 1280px. Fix layout issues found.
- [ ] **Step 3:** Do not commit the regenerated `data/apps.json` / `data/downloads.json` (`git checkout -- data/`); CI regenerates them on `main`.
