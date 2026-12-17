# LOGIQUE Loadly Terminal

A LOGIQUE-branded "app store" for every Loadly build: one page per client
(`/ax`), one Play Store style page per app (`/ax/inspection`) with changelog
and version history, and one QA board per squad (`/ai`, `/ad`, `/jw`).

The site is plain HTML/CSS/JS with no dependencies. All Loadly data is
fetched by a Node script and written to `data/apps.json`. A second script,
`scripts/build-site.mjs`, writes one `index.html` per page into `_site/`.
The API key lives in `.env` (and in a GitHub secret for CI) and never reaches
the browser.

## Setup

```bash
cp .env.example .env     # then paste your Loadly API key
npm run sync             # writes data/apps.json
npm run serve            # builds _site/, then http://localhost:8080
npm run build            # only builds _site/ (no network, no key needed)
npm test                 # pure functions and the site build, no network
```

`npm run sync` needs Node 18+ (uses built-in `fetch`). `npm test` passes a
glob to `node --test`, which needs Node 21+; CI uses Node 22. The sync reads
`LOADLY_API_KEY` and `LOADLY_API_KEYS` from the environment first; `.env` only
fills in variables the environment leaves unset.

Open the site through `npm run serve`, not `file://` and not the repo's
`index.html`: that file is a template with `{{...}}` slots that the build
fills in, and browsers block `fetch` on the file protocol.

## Deploying to GitHub Pages

> **The repo is public, so `data/apps.json` is public too**: every app name,
> bundle identifier, install URL and account name. The install URLs are
> already public on loadly.io; the inventory of which clients and environments
> exist is not. GitHub Pages does not serve private repos on the Free plan,
> so making the repo private means moving `Logique-ID` to Team or Enterprise
> first, or the deploy step fails.

1. Push this repo to GitHub.
2. Settings → Secrets and variables → Actions → add `LOADLY_API_KEY` (and
   `LOADLY_API_KEYS` for extra accounts, see below).
3. Settings → Pages → Source: **GitHub Actions**.

[`.github/workflows/sync.yml`](.github/workflows/sync.yml) then runs every 30
minutes, on every push to `main` and on demand via *Run workflow*. It runs
`npm test` (a failure stops the deploy), re-syncs `data/apps.json`, commits any
change, runs `scripts/build-site.mjs` and publishes `_site/`. Only the
generated pages, `assets/`, `data/` and `.nojekyll` are published; `scripts/`
and the workflow stay out of the deployed site. Every page gets `?v=<commit>`
on its CSS and JS URLs so browsers fetch the new files after each deploy. A newer run cancels an older
one still in progress.

The site is live at <https://logique-id.github.io/loadly-terminal/>.

## Layout

| Path | Purpose |
| --- | --- |
| `index.html` | Page template. `build-site.mjs` fills its `{{...}}` slots once per page. |
| `assets/` | Browser JS and CSS. No dependencies. |
| `data/apps.json` | Generated app list, committed. |
| `data/downloads.json` | Generated signed download links. Gitignored, deployed. |
| `scripts/sync.mjs` | Calls the Loadly API and writes the JSON. |
| `scripts/loadly.config.mjs` | Endpoints, field names, enums — edit here when the API changes. Also `PAGES`, `SQUADS`, `HIDDEN`. |
| `scripts/pages.mjs` | Resolves `PAGES` / `SQUADS` / `HIDDEN` against `apps.json` into page rows. |
| `scripts/build-site.mjs` | Writes `_site/`: one page per URL, `data/pages.json`, `404.html`. |
| `scripts/grouping.test.mjs` | `npm test`: how apps are grouped into sections and sorted. |
| `scripts/downloads.test.mjs` | `npm test`: how signed download URLs are parsed. |
| `scripts/accounts.test.mjs` | `npm test`: how `LOADLY_API_KEYS` is parsed. |
| `scripts/changelog.test.mjs` | `npm test`: how changelogs are cleaned and capped. |
| `scripts/pages.test.mjs` | `npm test`: how apps map to page rows and environments. |
| `scripts/build-site.test.mjs` | `npm test`: the generated `_site/` tree. |
| `scripts/fixtures/apps.json` | Frozen copy of `data/apps.json` the tests use, so a Loadly rename cannot fail CI. |
| `worker/` | Cloudflare Worker that turns a click into a fresh signed download link. |
| `docs/INDEX.md` | File and function map. |
| `.env.example` | Template for `.env`. |

Grouping and page logic live in `scripts/` only. The page reads the
`groupKey` / `groupLabel` that the sync writes into `data/apps.json` and the
rows that the build writes into `data/pages.json`, so the logic is not
duplicated in the browser.

## Pages

| URL | Shows |
| --- | --- |
| `/` | Every app, grouped by client page. |
| `/<client>` (`/ax`, `/jba`, ...) | One client's apps, newest PROD build first. |
| `/<client>/<app>` (`/ax/inspection`) | One app: install, changelog, version history. `?env=stg` or `?env=dev` switches build. |
| `/<squad>` (`/ai`, `/ad`, `/jw`) | QA board for a squad's client pages, with search and an env filter. The default squad (`ai`) also lists apps on no client page under "Other". |

All pages are public. They filter the list; they do not restrict access.

Everything is configured in `scripts/loadly.config.mjs`:

- **Add a client page:** add a key to `PAGES` with `title`, `squad` and the
  Loadly shortcuts in `apps`. The key is the URL slug.
- **Put several builds on one app page:** give them the same row name with
  `named('Inspection', 'ae-inspection', 'ae-inspect-stg', 'ax-inspect-dev')`.
  The environment comes from the identifier, name and shortcut; force it with
  `{ shortcut, app, env: 'dev' }`.
- **Move an app to another client or squad:** move its shortcut, or change
  the page's `squad`.
- **Hide an app everywhere:** add its shortcut to `HIDDEN`.

Run `npm run build` (or `npm run serve`) after editing. It fails on a reserved,
malformed or duplicate slug and warns on a shortcut that matches no app. No
sync or API key is needed, and a push to `main` deploys the change.

## More than one Loadly account

Apps from several Loadly accounts can share the page. `LOADLY_API_KEY` is the
`default` account. Add the others to `LOADLY_API_KEYS` as a one-line JSON
object of account name → API key:

```bash
LOADLY_API_KEYS={"client-a":"<api key>","client-b":"<api key>"}
```

The same value goes in three places: `.env`, the `LOADLY_API_KEYS` GitHub
secret, and the worker (`npx wrangler secret put LOADLY_API_KEYS`).

`npm run sync` lists every account and merges the apps into the same sections
and sort order. The page does not show which account an app came from. Each
app in `data/apps.json` has an `account` field holding the name (never the key),
which the worker uses to pick the key for `/app/install`. Names are public, so
use a plain label. If the worker has no key for an account, its download
buttons open the loadly.io install page instead.

An app visible to two accounts is listed once, under the first account that
returns it. If one account's key fails (revoked, rate limited), the sync warns,
skips that account and publishes the rest, so its apps drop off the page until
the next good sync. The sync fails only when every account fails.

Build passwords stay keyed by appKey in `BUILD_PASSWORDS`, which works for apps
from any account.

## Channels

Channel links are a way to hand out one app under several Loadly shortcuts
(for example a QA and a client channel).

The Loadly API has no endpoint that lists channels — `buildChannelShortcut` is
only an upload parameter, and no read endpoint returns channel data. So
channels are declared by hand in `CHANNELS` at the bottom of
`scripts/loadly.config.mjs`, keyed by the app's own shortcut:

```js
export const CHANNELS = {
  'jba-bidding-dev': [
    { label: 'QA', shortcut: 'jba-bidding-qa' },
    { label: 'Client', shortcut: 'jba-bidding-client' },
  ],
};
```

Run `npm run sync` after editing. Apps with no entry keep their direct link +
QR code as before.

`CHANNELS` is empty today, and the app store pages do not render channel
links yet. Add that rendering to `assets/app.js` before adding an entry.

## When the Loadly API changes

Almost every change is a one-file edit in `scripts/loadly.config.mjs`:

- **A field was renamed** — add the new name to the front of that field's list in
  `FIELDS`. Old names can stay as fallbacks.
- **An endpoint moved** — update `ENDPOINTS` or `BASE_URL`.
- **A new install type or platform** — add it to `INSTALL_TYPES` / `PLATFORMS`.
- **Rate limits tightened** (error 1098) — raise `REQUEST_DELAY_MS`.

`description` is deliberately not fetched: nothing on the page renders it.
The per-build changelog (`buildUpdateDescription`, field `changelog`) is
published as written, capped at 2000 characters, and rendered as plain text.

Adding a *new* field to the cards takes two edits: map it in `FIELDS` +
`normalize()` in `scripts/sync.mjs`, then render it in `assets/app.js`.

API reference: <https://loadly.io/doc/view/api>

## Sections

Apps are grouped by bundle identifier with environment suffixes stripped, so
`id.foo`, `id.foo.dev` and `id.foo.staging` share one section.

Some apps ship with a vendor-only identifier — `id.logique.dev`,
`id.logique.live` — which strips down to just `id.logique`. That is too generic
to be a section: any later app under the same vendor would silently join it. So
keys shorter than `GROUP_MIN_SEGMENTS` fall back to grouping by cleaned app
name, and `npm run sync` prints a warning naming each identifier it did that
for. Those groups show up in `data/apps.json` with a `name:` prefixed
`groupKey`, which is also the key to use in `GROUP_LABELS`.

The real fix is on the publishing side: give the app a specific bundle
identifier in Loadly (`id.logique.jbainventory.dev`) and the warning goes away.

## Download buttons

Each downloadable Android build gets a download-icon button (**Install** on
its app page) that fetches the build
straight from Loadly storage, so the user skips the loadly.io install page.

The browser cannot call `/app/install` itself because that endpoint needs the
API key. `npm run sync` calls it once per app, keeps the 302 target (a signed
URL that expires about an hour later) and writes it to `data/downloads.json`.
That file changes on every sync, so it is gitignored and only deployed. CI runs
every 30 minutes to keep a valid link live, but GitHub often runs scheduled
workflows hours late. Once a link has expired the button becomes an
open-in-new-tab icon (**Open in Loadly** on the app page), which opens the
app's loadly.io page in a new tab.

### Download worker (links that never expire)

[`worker/`](worker/) is a Cloudflare Worker that holds the API key and resolves
the signed link when the user clicks: `GET /<buildKey>` → 302 to a fresh
storage URL. It only serves buildKeys that the published `data/apps.json` lists
as the latest downloadable Android build (`downloadable: true`), so it cannot be
used to skip an invitation or question. Signed links are cached at the edge until 5 minutes before they
expire, which keeps clicks well under Loadly's hourly rate limit.

```bash
cd worker
npx wrangler secret put LOADLY_API_KEY
npx wrangler secret put LOADLY_API_KEYS   # only with extra accounts
npx wrangler deploy
```

The worker answers `GET` and `HEAD` only, rejects buildKeys that aren't
1–64 letters, digits, `-` or `_`, and caches the published `data/apps.json` for
5 minutes (`APPS_CACHE_S`). Right after a deploy, a new build's button can
return 404 until that cache, and GitHub Pages' own cache, refresh.

Then set `DOWNLOAD_BASE` in `assets/app.js` to the worker URL. It is live at
`https://loadly-download.yama-lgq.workers.dev`. If `DOWNLOAD_BASE` is empty the
page uses `data/downloads.json` as described above. With the worker live,
Android buttons no longer depend on `data/downloads.json`, so the 30-minute
cron only needs to pick up new builds and could run less often.

Password-protected Android apps get a button too. The API key does not skip the
password (`/app/install` returns `{"code":1050,"message":"Password is incorrect"}`
without one), so the worker sends it as `buildPassword`. Two worker secrets
hold the passwords:

- `BUILD_PASSWORD`: one password used for every password app.
- `BUILD_PASSWORDS` (optional): a JSON object of appKey → password for apps
  whose password differs. An entry here wins over `BUILD_PASSWORD`.

```bash
cd worker
read -rs PW   # type the password, it is not echoed
printf '%s' "$PW" | npx wrangler secret put BUILD_PASSWORD
printf '{"<appKey>":"%s"}' "$PW" | npx wrangler secret put BUILD_PASSWORDS
unset PW
```

The appKey is in `data/apps.json`. A password app with no password, or a wrong
one, sends the click to its loadly.io install page, where the user types the
password. Anyone who can open this site can download password apps whose
password the worker holds. To turn this off, remove `siteDownload` from type 2 in `INSTALL_TYPES`.
`npm run sync` has no passwords, so `data/downloads.json` never has links for
password apps. Invitation and
question apps get no button. iOS builds get an **Open in Loadly** button that
opens the app's loadly.io page: the public plist URL currently returns 404, so
a direct `itms-services://` install does not work.

## Notes

- Password / invitation / question-protected apps are listed with a 🔒 badge.
  Passwords and answers are never fetched or published. Build passwords exist
  only as the worker secrets `BUILD_PASSWORD` / `BUILD_PASSWORDS`. Password apps still get a
  download button (see above).
- `data/apps.json` contains only publicly shareable fields — no API key.
- An entry in `CHANNELS` whose shortcut matches no app is reported by
  `npm run sync`, so a shortcut renamed in the dashboard cannot silently drop
  its channel links.
