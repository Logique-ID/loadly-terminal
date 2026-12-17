/**
 * Single place to adapt when the Loadly API changes.
 * Docs: https://loadly.io/doc/view/api
 *
 * If Loadly renames a field, add the new name to the FRONT of the candidate
 * list in FIELDS — nothing else in the codebase needs to change.
 */

export const BASE_URL = 'https://api.loadly.io/apiv2';

export const ENDPOINTS = {
  listMy: '/app/listMy',   // POST: _api_key, page
  view: '/app/view',       // POST: _api_key, appKey, [buildKey]
  builds: '/app/builds',   // POST: _api_key, appKey|buildKey, page
  install: '/app/install', // GET: _api_key, buildKey — 302 to a signed file URL
};

/**
 * iOS installs go through itms-services with Loadly's public plist, which
 * needs no API key. No iOS app exists yet, so this path is unverified.
 */
export const IOS_MANIFEST_BASE = 'https://loadly.io/app/plist';

/**
 * Public install page for a shortcut URL.
 * The API docs still show i.loadly.io, but that host now 404s — loadly.io/<shortcut> is live.
 */
export const SHORTCUT_BASE = 'https://loadly.io';

/**
 * Fallback for endpoints that return a bare icon hash instead of a full URL.
 * Every row currently comes back with an absolute URL, so this path is unused
 * and therefore unverified — check it against the docs if icons ever break.
 */
export const ICON_BASE = 'https://loadly.io/app/icon';

/** Candidate source keys per output field, first match wins. */
export const FIELDS = {
  appKey: ['appKey'],
  buildKey: ['buildKey'],
  name: ['buildName'],
  icon: ['iconUrl', 'buildIcon'],
  platform: ['buildType'],
  version: ['buildVersion'],
  versionNo: ['buildVersionNo'],
  buildVersion: ['buildBuildVersion'],
  identifier: ['buildIdentifier'],
  fileSize: ['buildFileSize'],
  shortcutUrl: ['buildShortcutUrl', 'appShortcutUrl'],
  qrCodeUrl: ['buildQRCodeURL', 'buildQRCodeUrl'],
  installType: ['buildInstallType', 'appInstallType'],
  created: ['buildCreated'],
  updated: ['buildUpdated'],
  changelog: ['buildUpdateDescription'],
};

/** buildType -> platform label. */
export const PLATFORMS = {
  1: 'iOS',
  2: 'Android',
};

/**
 * buildInstallType -> how the install page is protected.
 *
 * `siteDownload` lets the site and the worker serve a protected Android build
 * anyway. The API key does not skip a password: the worker sends the one in
 * its BUILD_PASSWORDS / BUILD_PASSWORD secrets, or falls back to the loadly.io
 * install page.
 */
export const INSTALL_TYPES = {
  1: { label: 'Public', protected: false },
  2: { label: 'Password', protected: true, siteDownload: true },
  3: { label: 'Invitation', protected: true },
  4: { label: 'Question', protected: true },
};

/** Milliseconds between API calls, to stay under the hourly rate limit (1098). */
export const REQUEST_DELAY_MS = 250;

/** Attempts per request, for transient network failures. */
export const MAX_RETRIES = 3;

/** Safety stop for paginated endpoints. */
export const MAX_PAGES = 50;

/**
 * Pagination stops on the first page that is empty, short, or made entirely of
 * rows already seen — so a backend that ignores `page` can never spin up to
 * MAX_PAGES or duplicate rows into the output.
 */
export const DEDUPE_PAGES = true;

/**
 * Distribution channels, keyed by the app's own shortcut URL.
 *
 * The Loadly API has no endpoint that lists channels — `buildChannelShortcut`
 * exists only as an upload parameter, and none of the read endpoints
 * (/app/view, /app/listMy, /app/builds, /app/getByShortcut) return channel
 * data. So channels are declared here by hand, from the Loadly web UI.
 *
 * When an app has channels, the site shows those links instead of the app's
 * direct link. Add one entry per app:
 *
 *   'jba-bidding-dev': [
 *     { label: 'QA', shortcut: 'jba-bidding-qa' },
 *     { label: 'Client', shortcut: 'jba-bidding-client' },
 *   ],
 */
export const CHANNELS = {};

/**
 * QA squads, each with its own page (/ai, /ad, /jw). A squad page shows the
 * client pages in PAGES whose `squad` names it. Exactly one squad is the
 * default: its page also lists every app that is on no client page, so a new
 * app nobody mapped yet is never invisible.
 */
export const SQUADS = {
  ai: { title: 'Automotive International', default: true },
  ad: { title: 'Automotive Domestic' },
  jw: { title: 'Jaga Web' },
};

/**
 * Shortcuts left off every page on purpose, including / and the default
 * squad's "Other" section. The sync still publishes them in apps.json, so the
 * worker can serve them, and `npm run build` warns if one matches no app.
 */
export const HIDDEN = [
  'OywxN4aa', // HINO-CONNECT 1.8 (default account), superseded by WoAHh4y9 (1.9)
];

/** Entries for several builds of one app row: same name, different env. */
const named = (app, ...shortcuts) => shortcuts.map((shortcut) => ({ shortcut, app }));

/**
 * Client pages, keyed by URL slug: /ax, and one detail page per app row at
 * /ax/<row slug>. Key order is page order on /.
 *
 * `apps` lists Loadly shortcuts. A plain string uses the app's section label
 * as the row name and reads the environment (prod/stg/dev) from its bundle
 * identifier, name and shortcut. An object overrides either:
 *
 *   { shortcut: 'blue-t-cam-dev', app: 'Blue-T', env: 'dev' }
 *
 * Builds with the same row name and platform share one row; the row slug is
 * the name in lowercase with dashes (Inspection -> /ax/inspection). Run
 * `npm run build` after editing: it fails on a bad or duplicate slug and warns
 * on a shortcut that matches no app.
 */
export const PAGES = {
  ax: {
    title: 'Auction Express',
    squad: 'ai',
    apps: [
      ...named('Inspection', 'ae-inspection', 'ae-inspect-stg', 'ax-inspect-dev'),
      ...named('Auction', 'ae-auction-stg', 'ae-auction-dev'),
    ],
  },
  'blue-t-cambodia': {
    title: 'Blue-T Cambodia',
    squad: 'ai',
    apps: [
      // blue-t-cam-dev carries the Sri Lanka bundle identifier but is the
      // Cambodia DEV build.
      ...named('Blue-T', 'blue-t-cambodia', 'blue-t-cam-dev'),
      ...named('Opportunity Management', 'opp-mgmt-kh'),
      ...named('Posting Tool', 'posting-tool-kh'),
    ],
  },
  'blue-t-srilanka': {
    title: 'Blue-T Sri Lanka',
    squad: 'ai',
    apps: [
      ...named('Blue-T', 'bluet-lk-dev'),
      ...named('Blue-T Demo', 'blue-t-demo'),
      // The STG/DEV builds embed srilanka.blue-t.tech (checked 2026-12-15).
      ...named('Opportunity Management', 'opp-mgmt-lk', 'opp-mgmt-stg', 'ZQ81vzcv'),
      ...named('Posting Tool', 'posting-tool-lk', 'posting-tool-stg', 'B6L7MgiO'),
    ],
  },
  'blue-t-japan': {
    title: 'Blue-T Japan',
    squad: 'ai',
    apps: [...named('Blue-T', 'blue-t-japan-dev')],
  },
  'assist-forward': {
    title: 'Assist Forward',
    squad: 'ai',
    apps: [
      ...named('Assist Forward', 'apple-af', 'apple-af-stg', 'apple-af-dev'),
      ...named('AF Inspect', 'af-inspect'),
    ],
  },
  jba: {
    title: 'JBA',
    squad: 'ad',
    apps: [
      ...named('JBA Indonesia', 'jba-bidding', 'jba-bidding-stg', 'jba-bidding-dev'),
      ...named('JBA Indonesia iOS', 'jba-bidding-ios'),
      ...named('BASTK', 'jba-ebastk-stg', 'jba-ebastk-dev'),
      ...named('Inventory Flow Control', 'jba-inv-live', 'jba-inv-stg', 'jba-inv-dev'),
      ...named('Car Inspection', 'jba-car-inspect'),
      ...named('Bike Inspection', 'jba-bike-inspect'),
      ...named('Inspire', 'inspection_', 'inspection-dev_'),
    ],
  },
  guzzila: {
    title: 'Guzzilla',
    squad: 'ad',
    apps: [...named('Guzzilla', 'guzilla-prd', 'guzilla-stg', 'guzilla-dev')],
  },
  hino: {
    title: 'HINO',
    squad: 'jw',
    apps: [...named('HINO-CONNECT', 'WoAHh4y9')],
  },
};

/**
 * Environment suffixes that mark a variant of the same product. Stripped from
 * a bundle identifier — both as a whole dot segment (id.foo.dev) and as a glued
 * tail on the last segment (com.foo.barstaging) — to derive its group key.
 */
export const ENV_SUFFIXES = [
  'development',
  'production',
  'staging',
  'stage',
  'preprod',
  'prod',
  'beta',
  'demo',
  'live',
  'test',
  'dev',
  'stg',
  'uat',
  'qa',
];

/**
 * Shortest bundle identifier (in dot-separated segments) that is specific
 * enough to identify a product. Some apps ship with a vendor-only identifier
 * such as `id.logique.dev` / `id.logique.live`; stripping the environment
 * suffix leaves `id.logique`, which any future app under the same vendor would
 * collide with. Keys shorter than this fall back to the cleaned app name, so
 * those variants still group together without claiming the vendor prefix.
 */
export const GROUP_MIN_SEGMENTS = 3;

/**
 * Section titles, keyed by group key (the identifier with ENV_SUFFIXES
 * stripped). A group with no entry here falls back to the base app's name
 * with environment markers like "[DEV]" removed.
 *
 * Run `npm run sync` and check data/apps.json for the groupKey to add here.
 */
export const GROUP_LABELS = {
  'id.logique.jbabiddingrevamp': 'JBA Bidding Revamp',
};
