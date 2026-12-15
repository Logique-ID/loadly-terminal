# LOGIQUE app store pages: design

Status: draft, waiting for approval
Date: 2026-12-15

## Intent

Today the site is one long page with every Loadly app on it
(<https://logique-id.github.io/loadly-terminal/>). We want short links we can
hand to people so they only see what concerns them:

- **Clients** get a page with only their apps, for example `/ax` for Auction
  Express. Each app also gets a full-screen detail page, for example
  `/ax/inspection`, that looks like an app store listing.
- **QA squads** get a page with only their squad's projects, for example
  `/ai`, laid out for daily testing work.

The whole site also gets a new look: a LOGIQUE-branded app store (think App
Store / Play Store in LOGIQUE colors), replacing the current card grid. Each
build shows its changelog, so a page reads like a store "What's new".

## Goals

- Configurable page URLs, and a hand-picked list of apps on each page.
- Client pages, client app detail pages, squad pages, and the internal
  all-apps page `/`, all in the new store style.
- Changelog per build (latest one under "What's new", older ones in the
  version history).
- Environment (PROD / STG / DEV) shown on every build.
- No change to the worker.

## Non-goals

- **Access control.** The user chose "filter only". Every page, the repo and
  `data/apps.json` stay public. A client who opens `/` sees every app. This is
  accepted, not a bug.
- Downloading an older build. The worker only serves the latest downloadable
  build of each app, so version history is read only.
- Screenshots and "About this app". Loadly has `buildScreenShots` and
  `buildDescription`, but they are out of scope for now.
- Fixing iOS install (see "Known issue: iOS").
- Making the 30-minute cron run on time.

## Anti-goals

- A change that leaks an API key or a build password to the browser.
- Grouping or environment logic written in `assets/app.js` (CLAUDE.md rule).
- A page that silently drops an app. A new app on Loadly that nobody mapped
  must still show up somewhere (squad `ai`) and the sync must warn about it.
- Pages that return HTTP 404 (a `404.html` router). Client links get pasted
  into WhatsApp and Slack, and link previews would break.

## Constraints

- GitHub Pages, static only. No build step for the browser code, no npm
  dependencies. Browser code stays one IIFE in `assets/app.js`.
- All data comes from `scripts/sync.mjs`, run by `.github/workflows/sync.yml`.
  The worker (`worker/`) is not touched.
- The site is served under `/loadly-terminal/`, while `npm run serve` serves
  from `/`. Paths must work in both.
- Loadly rate limits (error 1098). The sync already makes one `/app/view` and
  one paged `/app/builds` call per app, with `REQUEST_DELAY_MS = 250`.
- Text from Loadly (changelogs, names) is third-party input shown on a public
  page.

## Approaches considered

How `/ax` and `/ax/inspection` exist on a static host:

1. **Generated folders (picked).** The deploy step writes
   `_site/ax/index.html`, `_site/ax/inspection/index.html` and so on from the
   page config. Real 200 responses, clean URLs, a few lines of build script.
2. **`404.html` router.** One file catches every unknown path and renders the
   right page from the URL. No build step, but every page returns HTTP 404,
   which breaks link previews and looks broken to scanners. Rejected.
3. **Query string (`/?page=ax`).** No build step, but the user wants clean
   URLs like `/ax`. Rejected.

How much the pages hide (decided with the user): **filter only**. Hidden
slugs plus a private repo needs GitHub Team and still leaks if a link
spreads. Real login (Cloudflare Access) is the only true isolation but is a
bigger move. The user confirmed clients may know other clients exist.

Visual direction (picked from mockups): **LOGIQUE-branded app store**. The
terminal look and the printable release-sheet look were rejected.

## Pages

| URL | Who | What it shows |
| --- | --- | --- |
| `/` | Internal | Every app, store style, grouped by client page. |
| `/<client>` | Client | That client's apps. |
| `/<client>/<app>` | Client | One app, full screen, store listing. |
| `/<squad>` | QA squad | The squad's client pages merged, laid out for testing. |

### Mapping (agreed with the user)

Apps are referenced by their Loadly shortcut.

| Page | Apps | Squad |
| --- | --- | --- |
| `ax` Auction Express | Inspection: `ae-inspection` (prod), `ae-inspect-stg`, `ax-inspect-dev`. Auction: `ae-auction-stg`, `ae-auction-dev` | ai |
| `blue-t-cambodia` | Blue-T Cambodia: `blue-t-cambodia` (prod), `blue-t-cam-dev` (dev, see note). Opportunity Management: `opp-mgmt-kh`. Posting Tool: `posting-tool-kh` | ai |
| `blue-t-srilanka` | Blue-T Sri Lanka: `bluet-lk-dev`. Blue-T Demo: `blue-t-demo`. Opportunity Management: `opp-mgmt-lk`, `opp-mgmt-stg`, `ZQ81vzcv` (dev). Posting Tool: `posting-tool-lk`, `posting-tool-stg`, `B6L7MgiO` (dev) | ai |
| `blue-t-japan` | Blue-T Japan: `blue-t-japan-dev` | ai |
| `assist-forward` | Assist Forward: `apple-af`, `apple-af-stg`, `apple-af-dev`. AF Inspect: `af-inspect` | ai |
| `jba` | JBA Indonesia (Bidding): `jba-bidding`, `jba-bidding-stg`, `jba-bidding-dev`. JBA Indonesia (iOS): `jba-bidding-ios`. BASTK: `jba-ebastk-stg`, `jba-ebastk-dev`. Inventory Flow Control: `jba-inv-live`, `jba-inv-stg`, `jba-inv-dev`. Car Inspection: `jba-car-inspect`. Bike Inspection: `jba-bike-inspect`. Inspire: `inspection_`, `inspection-dev_` | ad |
| `guzzila` | Guzzilla: `guzilla-prd`, `guzilla-stg`, `guzilla-dev` | ad |
| `hino` | HINO-CONNECT: `WoAHh4y9` only (1.9, account2). The older `OywxN4aa` (1.8, default) goes in `HIDDEN` | jw |

Squads: `ai` (Squad AI), `ad` (Squad AD), `jw` (Squad JW). Squad `ai` is the
default: it also gets every app that is on no client page.

Notes on the mapping:

- The Blue-T Opportunity Management and Posting Tool STG/DEV builds were
  placed under Sri Lanka by checking their APKs: they embed
  `srilanka.blue-t.tech` and never `cambodia.blue-t.tech`, which only appears
  in the Cambodia production builds. The user agreed.
- `blue-t-cam-dev` carries the Sri Lanka bundle identifier
  (`com.toyotatsusho.automotive.bluetsrilanka.dev`) but is the Cambodia DEV
  build. Its app name and environment must come from a config override, not
  from the identifier.

## Data

### Page config: `PAGES` and `SQUADS` in `scripts/loadly.config.mjs`

Next to `CHANNELS`. Shape (illustrative, the builder may refine it):

```js
export const SQUADS = {
  ai: { title: 'Squad AI', default: true },
  ad: { title: 'Squad AD' },
  jw: { title: 'Squad JW' },
};

export const PAGES = {
  ax: {
    title: 'Auction Express',
    squad: 'ai',
    apps: [
      'ae-inspection', 'ae-inspect-stg', 'ax-inspect-dev',
      'ae-auction-stg', 'ae-auction-dev',
    ],
  },
  'blue-t-cambodia': {
    title: 'Blue-T Cambodia',
    squad: 'ai',
    apps: [
      'blue-t-cambodia',
      { shortcut: 'blue-t-cam-dev', app: 'Blue-T Cambodia', env: 'dev' },
      'opp-mgmt-kh',
      'posting-tool-kh',
    ],
  },
  // ...
};
```

- An entry is a shortcut string, or an object that overrides the app name
  (`app`) and/or environment (`env`) for that build.
- "App" here means one row on the page: the builds of one product across
  environments, for example Inspection PROD + STG + DEV. By default the row
  is the build's existing `groupLabel` with environment words stripped. An
  override sets it by hand.

### What the sync adds

In `scripts/sync.mjs`, all pure and exported for tests:

- **`env`** on every app in `apps.json`: `prod`, `stg`, `dev` or `null`.
  Taken from the identifier and name suffixes that `ENV_SUFFIXES` already
  knows. Rules to cover with tests: `.dev`, `.stg`, `.staging`, `[DEV]`,
  `[STG]`, `live` and `prd` mean prod (`jba-inv-live`, `guzilla-prd`),
  `inspection-dev_` (shortcut) is dev, and a build with no marker is prod.
  `blue-t-demo` has no marker and counts as prod, which is fine for now.
- **Changelog:** `changelog` on each entry of `app.builds`, and on the app
  itself for the latest build. Source field is `buildUpdateDescription`.
  Verified with a read-only probe on 2026-12-15: `/app/builds` returns it on
  every row, although the docs only list it on `/app/view`. The sync already
  calls `/app/builds`, so this costs **no extra API calls**: map the field in
  `FIELDS` and keep it on each build. `buildDescription` ("About") came back
  empty on every sampled app.
  - Trim whitespace, cap each changelog at a fixed length (builder's call,
    around 2,000 characters; the longest sampled was 395), store as plain
    text. Empty strings mean "no changelog".
  - What the real text looks like (sampled 14 builds, 12 non-empty): short
    developer notes, often one line per change with `fix(...)`/`feat(...)`/
    `chore:` prefixes and ticket IDs (`JBACR-1823`, `AE-537`), in English
    with some Indonesian. How it is shown to clients is decided in
    "Changelog display" below.
- **`data/pages.json`** (published, committed like `apps.json`): the resolved
  pages. For each client page its title, squad, and rows; each row has a
  slug (for the detail URL), a name, and the buildKey per environment. For
  each squad its title and client pages. The page only reads this file and
  `apps.json`. It never recomputes the mapping.
- **Validation** (warn, and test it):
  - A shortcut in `PAGES` that matches no app: warn and skip, like `CHANNELS`.
  - An app on no client page: warn, and list it on the default squad page.
  - A shortcut on two client pages is allowed (it shows on both).
  - Slugs must be unique across client pages, squad pages and reserved names
    (`assets`, `data`), and must be lowercase URL-safe. A bad slug fails the
    sync, because a wrong config should not deploy.
  - Two builds in one row with the same environment **and platform**: warn,
    keep the newest.
- **Platform is part of a row's key** (my call). `jba-bidding` (Android) and
  `jba-bidding-ios` are both prod with the same identifier. They become two
  rows, "JBA Indonesia" and "JBA Indonesia (iOS)", so neither is dropped and
  the iOS row can show its own "Open link" button.
- **`HIDDEN`** in `loadly.config.mjs` (my call): shortcuts left off on
  purpose, starting with `OywxN4aa` (old HINO-CONNECT 1.8). They appear on no
  page, including `/` and "Other", and cause no warning. This is the one
  allowed exception to "never silently drop an app": it is explicit in
  config. The sync still warns if a `HIDDEN` shortcut matches no app.

### Building the pages: `scripts/build-site.mjs`

A Node script that copies the site into `_site/` and writes one
`index.html` per page:

- `_site/index.html`, `_site/<page>/index.html`,
  `_site/<page>/<app>/index.html`, `_site/<squad>/index.html`.
- Each generated page sets the path back to the site root (for example a
  `<base href="../">`, or a `data-root` the JS reads) so `assets/` and
  `data/` resolve at every depth, both under `/loadly-terminal/` and on
  `localhost`. Hardcoding `/loadly-terminal/` is not allowed.
- Each page knows what to render from the URL path, or from a small marker
  the script writes into it (builder's call).
- The `?v=<sha>` cache-busting step moves into this script, so it applies to
  every generated page.
- Writes a `404.html` with a link back to `/`.
- CI's "Assemble site" step runs this script. Locally, a new
  `npm run build` runs it, and `npm run serve` serves `_site/` so the new
  pages can be checked by hand.

## UI

Brand: the `logique-brand` palette only. Yellow `#F5C518` for the main action
and accents, black `#0D0D0D` header with a 3px yellow bottom stripe,
`#2a2a2a` body text, `#666666` muted text, `#F7F7F7` cards, `#FFFBE6`
highlighted cards. "LOGIQUE" in capitals. Helvetica stack. Every text pair
must pass WCAG AA; dark yellow `#A07800` only for large text. No em dashes in
UI copy. The approved mockups are the visual reference:
[`client-and-detail.html`](2026-12-15-app-store-pages-mockups/client-and-detail.html)
(client page and detail page) and
[`squad.html`](2026-12-15-app-store-pages-mockups/squad.html) (squad page).
Their changelog text is placeholder; their squad contents are a sample. Where
the mockups and this document differ, this document wins.

Environment chips, used everywhere: PROD = black with yellow text, STG =
yellow tint with a light border, DEV = light gray with a gray border.

### Client page `/<client>`

- Black header: LOGIQUE wordmark, client name, "N apps · updated <date>".
- Featured card on top (yellow tint, yellow top stripe): the most recently
  updated production build, with a GET button.
- Then one section per app row. Each build is a list row: icon, name, env
  chip, version and size, GET button.
- GET downloads straight away (worker link, same behavior as today's
  Download APK button). Tapping the row opens the app's detail page.
- Mobile first. On a laptop the same list gets wider.

### App detail page `/<client>/<app>`

- Back link to the client page.
- Big icon, app name, "LOGIQUE", env chip and platform.
- Stats row: version, size, updated date (plus number of versions on a
  laptop).
- Big yellow Install button. Copy link and Share under it.
- Environment switch (PROD / STG / DEV, only the ones that exist). Defaults
  to PROD; if the app has no PROD build, to the first that exists.
- "What's new": the changelog of the selected build. Hidden if empty.
- "Version history": every build of the selected environment with date,
  size and size change. Each row expands to show its changelog. No download
  buttons here.
- On a laptop: two columns, with Install and the QR code in a side panel.

### Squad page `/<squad>`

- Header with search and an environment filter (All, DEV, STG, PROD), plus
  "QA · internal".
- "Recently updated": builds updated in the last 14 days, newest first,
  each with env chip, version with build number, GET.
- One section per client page. On a laptop: a table, rows = apps, columns =
  PROD / STG / DEV, each cell version + build number + date + GET, or "No
  build". On a phone: one row per app showing the builds that match the env
  filter.
- The build number is shown prominently so QA can match it to a ticket.
- An "Other" section at the bottom for unmapped apps (default squad only).

### All apps `/`

Same store style as the squad page, every client page as a section, plus
"Other". Search and the env filter work as on the squad page.

### Behavior kept from today

- Search and filters written to the URL (`?q=`, `?env=`), and remembered in
  `localStorage` **per page** (the key includes the page slug), inside
  try/catch. A search saved on `/` must not filter `/ax`.
- Password-protected Android apps still download through the worker.
  Invitation and question apps get no GET button, only "Open link".
- `DOWNLOAD_BASE` and the `data/downloads.json` fallback unchanged.
- Changelogs and names are written with `textContent`, never `innerHTML`.

## Known issue: iOS

`jba-bidding-ios` is the only iOS app. Its install link points at
`https://loadly.io/app/plist/<buildKey>`, which returned HTTP 404 when
checked on 2026-12-15. Until that is fixed, iOS builds on client and detail
pages show "Open link" (the loadly.io install page) instead of GET/Install.

## Docs and tests to update

- Tests: `env` detection, page resolution and validation (unknown shortcut,
  unmapped app, duplicate or reserved slug, overrides), changelog
  trim/cap, changelog reuse from the previous `apps.json`.
- `CLAUDE.md`, `README.md`, `docs/INDEX.md`: remove "updateDescription is
  skipped on purpose", describe `changelog`, `env`, `PAGES`, `SQUADS`,
  `data/pages.json`, `scripts/build-site.mjs`, `npm run build`, and the new
  page URLs. Rename the site title to "LOGIQUE".

## Left to the builder

- Exact shape of `PAGES` entries and `data/pages.json`.
- How a generated page tells the JS which page it is.
- Row slug rules (for example `inspection`, `bidding`), as long as they are
  stable and unique within a client page.
- Changelog length cap and how to render line breaks.
- Whether `/` and squad pages share one renderer.
- CSS structure. The old card styles can be removed.

## Changelog display

Decided with the user: **show the changelog as written, on every page**
(client, detail, squad, `/`). No rewriting or filtering of prefixes, ticket
IDs or `chore:` lines. Keep line breaks; a leading `- ` per line can render
as a list (builder's call). A friendlier client version is a possible
follow-up, not part of this work.
