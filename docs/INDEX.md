# Code index

Where things live. Search by function name; line numbers drift.

## Data flow

```
Loadly API ──(scripts/sync.mjs, one key per account)──> data/apps.json       (committed)
                                       └──> data/downloads.json  (gitignored, deployed)
apps.json + PAGES/SQUADS/HIDDEN ──(scripts/build-site.mjs via pages.mjs)──> _site/
    _site/<page>/[<app>/]index.html   (index.html template, one per URL)
    _site/data/pages.json             (rows per page, build only)
_site/data/*.json ──(fetch)──> assets/app.js ──> route() by <body data-view>

Click the download icon / "Install" with DOWNLOAD_BASE set:
browser ──> worker/index.js ──(checks published apps.json)──> Loadly /app/install ──302──> signed APK URL
```

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Page template. Slots `{{ROOT}}`, `{{VERSION}}`, `{{VIEW}}`, `{{PAGE}}`, `{{APP}}`, `{{TITLE}}` are filled per page by `build-site.mjs`. |
| `assets/app.js` | All browser logic. One IIFE, no dependencies. Renders client, detail and board views. |
| `assets/style.css` | All styles. |
| `data/apps.json` | `{ generatedAt, apps: [...] }`. Generated, committed. |
| `data/downloads.json` | `{ generatedAt, downloads: { [buildKey]: { url, expiresAt } } }`. Generated, gitignored. |
| `_site/data/pages.json` | `{ generatedAt, pages, squads, other }`. Written by the build only, never committed. |
| `scripts/sync.mjs` | Loadly API client, normalization, grouping, sorting, signed-link resolution. |
| `scripts/loadly.config.mjs` | Every API constant and hand-maintained table, including `PAGES`, `SQUADS`, `HIDDEN`. Edit here first when the API changes. |
| `scripts/pages.mjs` | Resolves the page config against `apps.json`: rows, environments, errors, warnings. |
| `scripts/build-site.mjs` | Writes `_site/` (CLI: `npm run build`, reads `SITE_VERSION`). |
| `scripts/grouping.test.mjs` | Tests for section grouping and labels. |
| `scripts/downloads.test.mjs` | Tests for `parseSignedUrl`. |
| `scripts/accounts.test.mjs` | Tests for `parseAccounts`. |
| `scripts/changelog.test.mjs` | Tests for `cleanChangelog`. |
| `scripts/pages.test.mjs` | Tests for `envOf`, `slugify`, `resolvePages`, including the real config. |
| `scripts/build-site.test.mjs` | Tests for `buildSite`: paths, root prefixes, versioned assets, 404, config errors. |
| `scripts/fixtures/apps.json` | Frozen `apps.json` for `pages.test.mjs` and `build-site.test.mjs`. Tests never read the live `data/apps.json`. |
| `worker/index.js` | Cloudflare Worker: `GET /<buildKey>` → 302 to a fresh signed APK URL. |
| `worker/wrangler.toml` | Worker config. `APPS_URL` points at the published `data/apps.json`. |
| `.github/workflows/sync.yml` | Test, sync, commit, `build-site.mjs` and Pages deploy of `_site/`. Every 30 min, on push to `main`, manual. |
| `.env.example` | Template for `.env` (`LOADLY_API_KEY`, optional `LOADLY_API_KEYS`). |
| `package.json` | `test`, `sync`, `build`, `serve` scripts. No dependencies. |
| `docs/screenshots/app-store-pages/` | Screenshots of the app store pages for the PR that added them. Not deployed. |
| `.nojekyll` | Stops GitHub Pages from running Jekyll on the site. |

## scripts/loadly.config.mjs

| Export | Purpose |
| --- | --- |
| `BASE_URL`, `ENDPOINTS` | API root and paths (`listMy`, `view`, `builds`, install). |
| `IOS_MANIFEST_BASE`, `SHORTCUT_BASE`, `ICON_BASE` | URL bases for plist, install page and icon links. |
| `FIELDS` | Field name lists per normalized field. First match wins, so put new API names first and keep old ones as fallbacks. |
| `PLATFORMS`, `INSTALL_TYPES` | API enum values mapped to display values. |
| `REQUEST_DELAY_MS`, `MAX_RETRIES`, `MAX_PAGES`, `DEDUPE_PAGES` | Rate limit and pagination guards. Raise the delay on error 1098. |
| `CHANNELS` | Hand-written channel links keyed by the app's own shortcut. The API has no channel read endpoint. |
| `ENV_SUFFIXES` | Environment markers stripped from identifiers and names (`dev`, `staging`, `qa`, ...). |
| `GROUP_MIN_SEGMENTS` | Minimum identifier segments for an identifier-based group; shorter ones group by name. |
| `GROUP_LABELS` | Section title overrides keyed by `groupKey`. |
| `SQUADS` | Squad pages (`/ai` Automotive International, `/ad` Automotive Domestic, `/jw` Jaga Web). `title` is the full name; the slug in capitals is the short code in the top bar. Exactly one has `default: true` and also lists unmapped apps. |
| `HIDDEN` | Shortcuts left off every page. Still synced, so the worker can serve them. |
| `PAGES` | Client pages keyed by slug: `title`, `squad`, `apps` (shortcuts or `{ shortcut, app, env }`). |

## scripts/sync.mjs

| Function | Purpose |
| --- | --- |
| `parseAccounts` | `LOADLY_API_KEY` (account `default`) + `LOADLY_API_KEYS` JSON → `[{ name, apiKey }]`. Exported. |
| `loadAccounts` | Copies `.env` values into unset environment variables (the environment wins), then calls `parseAccounts`. |
| `call` | One POST with delay. Retries network/HTTP failures up to `MAX_RETRIES`; a Loadly error code throws at once. |
| `pick`, `toArray`, `iconUrl` | Read a field through `FIELDS`; unwrap list responses; turn an icon hash into a URL. |
| `fetchAllPages` | Pages through a list endpoint. Stops on an empty or short page, a page of only repeated rows (`DEDUPE_PAGES`), or `MAX_PAGES`. |
| `normalize` | Raw API object → the app shape written to `apps.json`. Sets `downloadable` from `INSTALL_TYPES`. |
| `resolveDownload` | Android: calls `/app/install`, keeps the 302 target. iOS: `itms-services://` plist link (untested). Skips apps that aren't `downloadable`. |
| `parseSignedUrl` | Validates an https URL and reads its `Expires` param into `expiresAt`. Exported. |
| `groupKeyFor` | Identifier with env suffixes stripped (dotted or glued). Exported. |
| `cleanChangelog` | CRLF → LF, trim, cap at `CHANGELOG_MAX` (2000) with `…`. Exported. |
| `cleanName` | App name with `[DEV]`, `(staging)` and trailing env words removed. Exported. |
| `groupKeyOf` | Picks identifier key or `name:` key based on `GROUP_MIN_SEGMENTS`. Exported. |
| `assignGroups` | Writes `groupKey` / `groupLabel` onto each app; warns on generic identifiers. Exported. |
| `compareApps` | Sort by group label, then identifier segments, platform, name. The page keeps this order. Exported. |
| `main` | Per account: lists apps, fetches detail and builds, tags each with `account`. Skips an account whose list fails (fails only if all do), dedupes by appKey, checks `CHANNELS`, groups, sorts, writes both JSON files. |

## scripts/pages.mjs

| Function | Purpose |
| --- | --- |
| `envOf` | `prod` / `stg` / `dev` from name brackets, identifier suffix (dotted or glued) or shortcut; default `prod`. Exported. |
| `slugify` | Row name → URL slug (`Opportunity Management` → `opportunity-management`). Exported. |
| `rowCollector` | Merges builds with the same row name and platform (and, for "Other", the same `groupKey`) into one row; the newer build wins a duplicate env. |
| `resolvePages` | `apps` + `{ PAGES, SQUADS, HIDDEN }` → `{ pages, squads, other, warnings, errors }`. Exported. |

## scripts/build-site.mjs

| Function | Purpose |
| --- | --- |
| `buildSite` | `{ root, out, version, config }` → copies `assets/`, `data/`, `.nojekyll`, writes every page, `data/pages.json` and `404.html`. Throws on config errors. Exported. |
| `escapeHtml` | Escapes page titles for the template. |
| `NOT_FOUND` | `404.html`; its inline script finds the Pages repo root for the "See all apps" link. |

## assets/app.js

Constants at the top: `DOWNLOAD_BASE` (worker URL, empty = use
`downloads.json`), `ENVS`. Page type comes from `<body data-root data-view
data-page data-app>`.

| Function | Purpose |
| --- | --- |
| `el` | Tiny DOM builder. Hyphenated props (`aria-*`, `data-*`) become attributes. Strings become text nodes. |
| `parseDate`, `formatSize`, `formatDate`, `formatLongDate`, `formatRelative`, `formatAgo`, `formatDelta`, `plural`, `newest` | Formatting and small helpers. |
| `session` | Search and env filter in `localStorage`, keyed per page (`loadly.session.v2:<view>:<page>`), inside try/catch. |
| `pageHref`, `findPage`, `buildOf`, `envsOf`, `appsOfRows` | Links and lookups over `pages.json` rows. |
| `wordmark`, `squadNav`, `header`, `footer`, `meta` | Page chrome. `header` draws the top bar (wordmark plus `squadNav` links to All and each squad), then an optional back link, eyebrow, title and `stats` figures. `meta` lays short facts side by side with spacing only, no separator dots. |
| `envChip`, `lockBadge`, `appIcon` | PROD/STG/DEV chip, lock for `isProtected` apps, app icon. |
| `ICONS`, `icon`, `buttonContent` | Inline SVG line icons (download, external, lock, search, back) built with `createElementNS`. Small buttons are icon-only with `aria-label` and `title`; big ones add text. |
| `openLink` | Open-in-new-tab icon / "Open in Loadly" link to the app's loadly.io page. |
| `getButton` | Download icon / "Install": worker link for downloadable Android builds, else a valid `downloads.json` link, else `openLink`. iOS always gets `openLink`. |
| `changelogBlock` | Changelog as text; bullet lines become a list. |
| `buildRow`, `notFound` | One build row; the "not found" state. |
| `renderClient` | `/<client>`: featured newest PROD build, then a section per app row. |
| `versionHistory`, `renderDetail` | `/<client>/<app>`: env switch (`?env=`), stats, install panel with QR, What's new, history. |
| `renderBoard` | `/` and `/<squad>`: search, env filter, URL `?q=` / `?env=`, recently updated, table (wide) or list (narrow). |
| `route` | Loads the JSON and calls the renderer for `data-view`. |

## worker/index.js

| Name | Purpose |
| --- | --- |
| `fetch` handler | `GET`/`HEAD` only. Validates the buildKey, checks it against `APPS_URL`, serves from edge cache or resolves. Falls back to `installUrl` when Loadly fails or the account has no key. |
| `findApp` | Finds the buildKey among latest `downloadable` Android builds in the published JSON (cached `APPS_CACHE_S`). |
| `apiKeyFor` | API key for the app's `account`: `LOADLY_API_KEY` for `default`, else `LOADLY_API_KEYS`. |
| `buildPassword` | App's install password from the `BUILD_PASSWORDS` secret (JSON, appKey → password), else the shared `BUILD_PASSWORD`. |
| `resolve` | Calls Loadly `/app/install` with the account's key, plus `buildPassword` when one is stored. |
| `redirect`, `notFound` | Response helpers. |
| `EXPIRY_MARGIN_S` | Cached links are dropped this many seconds before they expire. |
| `APPS_CACHE_S` | How long the worker caches the published `apps.json`. |

## Common tasks

| Task | Touch |
| --- | --- |
| API renamed a field | `FIELDS` in `loadly.config.mjs` |
| New field on a page | `FIELDS` + `normalize()` in `sync.mjs`, render in `buildRow` / `renderDetail` in `app.js` |
| Add a client page, move or hide an app | `PAGES` / `SQUADS` / `HIDDEN` in `loadly.config.mjs`, then `npm run build` |
| Wrong env (PROD/STG/DEV) on a build | `{ shortcut, app, env }` in `PAGES`, or `envOf` in `pages.mjs` plus a test |
| Wrong section title | `GROUP_LABELS` (key = `groupKey` from `data/apps.json`) |
| Two apps should or shouldn't share a section | `ENV_SUFFIXES` / `GROUP_MIN_SEGMENTS`, plus a test in `grouping.test.mjs` |
| Add channel links to an app | `CHANNELS`, then `npm run sync` |
| Change sort order | `compareApps` in `sync.mjs`, then `npm run sync` |
| Add another Loadly account | `LOADLY_API_KEYS` in `.env`, the GitHub secret and the worker secret |
| Download button behavior | `getButton` in `app.js`; worker access rules in `findApp` |
| Set a build password | Worker secret `BUILD_PASSWORD` or `BUILD_PASSWORDS` (README, "Download buttons") |
| Stop serving password apps | Remove `siteDownload` from type 2 in `INSTALL_TYPES`, then `npm run sync` |
