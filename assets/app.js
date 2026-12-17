/**
 * Renders the LOGIQUE app store pages from data/apps.json (scripts/sync.mjs)
 * and data/pages.json (scripts/build-site.mjs). No API key is ever used here:
 * the browser only reads the published JSON.
 *
 * scripts/build-site.mjs writes one index.html per URL and tells this script
 * which page it is through <body> data attributes:
 *   data-root  path back to the site root ("", "../", "../../")
 *   data-view  all | client | detail | squad
 *   data-page  client or squad slug
 *   data-app   app row slug (detail pages)
 *
 * Which apps sit on which page, and in which environment, is decided in
 * scripts/pages.mjs. Nothing here recomputes it.
 */
(() => {
  'use strict';

  // worker/ deployed on Cloudflare. It resolves a fresh signed link on click,
  // so its buttons never expire. Empty means fall back to data/downloads.json.
  const DOWNLOAD_BASE = 'https://loadly-download.yama-lgq.workers.dev';

  const ENVS = ['prod', 'stg', 'dev'];
  const ENV_LABEL = { prod: 'PROD', stg: 'STG', dev: 'DEV' };
  const RECENT_DAYS = 14;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const body = document.body;
  const root = body.dataset.root || '';
  const view = body.dataset.view || 'all';
  const pageSlug = body.dataset.page || '';
  const appSlug = body.dataset.app || '';
  const mount = document.getElementById('app');

  const state = {
    apps: new Map(),
    pages: [],
    squads: [],
    other: [],
    downloads: {},
    generatedAt: null,
  };

  // ---------------------------------------------------------------- helpers

  const el = (tag, props = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      // Hyphenated keys (aria-*, data-*) are attributes, not DOM properties.
      if (key.includes('-')) node.setAttribute(key, value);
      else node[key] = value;
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child);
    }
    return node;
  };

  const parseDate = (value) => {
    if (!value) return null;
    const date = new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const formatSize = (bytes) => {
    if (!bytes) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = Math.abs(Number(bytes));
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
  };

  const formatDate = (value) => {
    const date = parseDate(value);
    if (!date) return '';
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  };

  const formatLongDate = (value) => {
    const date = parseDate(value);
    return date ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  };

  const formatRelative = (value) => {
    const date = parseDate(value);
    if (!date) return '';
    const days = Math.floor((Date.now() - date.getTime()) / DAY_MS);
    if (days <= 0) return 'Today';
    if (days === 1) return '1 day ago';
    if (days < 30) return `${days} days ago`;
    return formatDate(value);
  };

  // Finer than formatRelative: the sync runs every 30 minutes.
  const formatAgo = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
    return formatRelative(value);
  };

  const formatDelta = (bytes) => {
    if (!bytes) return '';
    return `${bytes > 0 ? '+' : '-'}${formatSize(bytes)}`;
  };

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  const newest = (list) =>
    list.reduce((best, app) => (!best || String(app.updated) > String(best.updated) ? app : best), null);

  // ---------------------------------------------------------------- session

  /**
   * Search and env filter, remembered per page so a search on / does not
   * filter /ax. Storage can throw (private mode, blocked site data), so every
   * access is guarded and failure just means the page starts unfiltered.
   */
  const SESSION_KEY = `loadly.session.v2:${view}:${pageSlug}`;
  const session = {
    read() {
      try {
        const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
        return saved && typeof saved === 'object' ? saved : {};
      } catch {
        return {};
      }
    },
    write(value) {
      try {
        if (!value.q && !value.env) localStorage.removeItem(SESSION_KEY);
        else localStorage.setItem(SESSION_KEY, JSON.stringify(value));
      } catch {
        // The page works without a remembered session.
      }
    },
  };

  // ------------------------------------------------------------------- data

  const pageHref = (page, row, env) => {
    let href = `${root}${page}/`;
    if (row) href += `${row}/`;
    if (env) href += `?env=${encodeURIComponent(env)}`;
    return href;
  };

  const findPage = (slug) => state.pages.find((page) => page.slug === slug);
  const buildOf = (row, env) => (row.builds[env] ? state.apps.get(row.builds[env]) : null);
  const envsOf = (row) => ENVS.filter((env) => buildOf(row, env));
  const appsOfRows = (rows) => rows.flatMap((row) => envsOf(row).map((env) => buildOf(row, env)));

  // ------------------------------------------------------------- components

  function wordmark() {
    return el('a', { className: 'logo', href: root || './', 'aria-label': 'LOGIQUE, all apps' }, 'LOGIQUE');
  }

  // Squad links in the top bar: All apps first, then every squad page.
  function squadNav() {
    const links = [{ href: root || './', label: 'All', current: view === 'all' }].concat(
      state.squads.map((squad) => ({
        href: pageHref(squad.slug),
        label: squad.slug.toUpperCase(),
        title: squad.title,
        current: view === 'squad' && pageSlug === squad.slug,
      }))
    );
    if (links.length < 2) return null;
    return el(
      'nav',
      { className: 'squads', 'aria-label': 'Squads' },
      links.map((link) => el('a', { href: link.href, title: link.title || null, 'aria-label': link.title || null, 'aria-current': link.current ? 'page' : null }, link.label))
    );
  }

  // stats: [[value, label], ...] shown as quiet figures beside the title.
  function header({ title, eyebrow, subtitle, stats, back, tools }) {
    const figures = (stats || []).filter((item) => item && item[0] !== null && item[0] !== undefined && item[0] !== '');
    return el('header', { className: title ? 'hd' : 'hd hd-compact' }, [
      el('div', { className: 'wrap hd-bar' }, [
        el('div', { className: 'hd-brand' }, [wordmark(), el('span', { className: 'hd-product' }, 'App builds')]),
        squadNav(),
      ]),
      el('div', { className: 'wrap hd-body' }, [
        back ? el('a', { className: 'back', href: back.href }, [icon('back'), back.label]) : null,
        title
          ? el('div', { className: 'hd-hero' }, [
              el('div', { className: 'hd-title' }, [
                eyebrow ? el('p', { className: 'eyebrow-dark' }, eyebrow) : null,
                el('h1', {}, title),
                subtitle ? el('p', { className: 'sub' }, subtitle) : null,
              ]),
              figures.length
                ? el(
                    'dl',
                    { className: 'hd-stats' },
                    figures.map(([value, label]) => el('div', {}, [el('dt', {}, label), el('dd', {}, String(value))]))
                  )
                : null,
            ])
          : null,
        tools || null,
      ]),
    ]);
  }

  function footer() {
    const synced = state.generatedAt ? `Last synced ${new Date(state.generatedAt).toLocaleString()}` : '';
    return el('footer', { className: 'ft' }, [
      el('div', { className: 'wrap' }, [
        el('span', {}, synced),
        el('a', { href: 'https://logique.co.id', target: '_blank', rel: 'noreferrer' }, 'logique.co.id'),
      ]),
    ]);
  }

  /** Short facts next to each other, separated by spacing only (no dots or bars). */
  const meta = (className, items) => el('span', { className: `meta ${className || ''}`.trim() }, items.filter(Boolean).map((item) => (typeof item === 'string' ? el('span', {}, item) : item)));

  function envChip(env, text) {
    return el('span', { className: `chip chip-${env}` }, text || ENV_LABEL[env]);
  }

  // Password, invitation or question apps on Loadly. Nothing about the
  // protection itself is published, only that it exists.
  function lockBadge(app) {
    return app && app.isProtected ? el('span', { className: 'lock', title: 'Protected on Loadly', 'aria-label': 'Protected' }, icon('lock')) : null;
  }

  function appIcon(app, size) {
    if (!app || !app.icon) return el('span', { className: 'icon icon-empty', style: `width:${size}px;height:${size}px` });
    return el('img', {
      className: 'icon',
      src: app.icon,
      alt: '',
      width: size,
      height: size,
      loading: 'lazy',
      decoding: 'async',
    });
  }

  // Line icons (24px grid, Feather style), built node by node: no innerHTML.
  const ICONS = {
    download: [
      ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
      ['polyline', { points: '7 10 12 15 17 10' }],
      ['line', { x1: 12, y1: 15, x2: 12, y2: 3 }],
    ],
    lock: [
      ['rect', { x: 4, y: 11, width: 16, height: 10, rx: 2 }],
      ['path', { d: 'M8 11V7a4 4 0 0 1 8 0v4' }],
    ],
    search: [
      ['circle', { cx: 11, cy: 11, r: 7 }],
      ['line', { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }],
    ],
    back: [['polyline', { points: '15 18 9 12 15 6' }]],
    external: [
      ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }],
      ['polyline', { points: '15 3 21 3 21 9' }],
      ['line', { x1: 10, y1: 14, x2: 21, y2: 3 }],
    ],
  };

  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const attrs = { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ic' };
    for (const [key, value] of Object.entries(attrs)) svg.setAttribute(key, value);
    for (const [tag, shapeAttrs] of ICONS[name]) {
      const shape = document.createElementNS(NS, tag);
      for (const [key, value] of Object.entries(shapeAttrs)) shape.setAttribute(key, value);
      svg.append(shape);
    }
    return svg;
  }

  // Small buttons are icon-only (label in aria-label and tooltip); big ones keep their text.
  const buttonContent = (name, text, big) => (big ? [icon(name), el('span', {}, text)] : [icon(name)]);

  function openLink(app, big) {
    if (!app.installUrl) return null;
    return el(
      'a',
      {
        className: big ? 'btn btn-big btn-quiet' : 'btn btn-pill btn-quiet',
        href: app.installUrl,
        target: '_blank',
        rel: 'noreferrer',
        'aria-label': `Open ${app.name} on Loadly`,
        title: 'Open in Loadly',
      },
      buttonContent('external', 'Open in Loadly', big)
    );
  }

  /**
   * Direct download for one build: the worker for downloadable Android builds,
   * else a still-valid signed link from data/downloads.json. iOS and builds
   * that cannot be downloaded from here get the loadly.io page instead.
   */
  function getButton(app, big) {
    const className = big ? 'btn btn-big' : 'btn btn-pill';
    const label = () => buttonContent('download', 'Install', big);
    const aria = `Download ${app.name} ${app.version || ''}`.trim();
    if (app.platform !== 'Android' || !app.downloadable) return openLink(app, big);

    if (DOWNLOAD_BASE && app.buildKey) {
      return el(
        'a',
        { className, href: `${DOWNLOAD_BASE}/${encodeURIComponent(app.buildKey)}`, rel: 'noreferrer', 'aria-label': aria, title: 'Download APK' },
        label()
      );
    }

    const download = state.downloads[app.buildKey];
    const expired = () => !download || !download.url || (download.expiresAt && Date.parse(download.expiresAt) - 60000 < Date.now());
    if (expired()) return openLink(app, big);
    const link = el('a', { className, href: download.url, 'aria-label': aria, title: 'Download APK' }, label());
    link.addEventListener('click', (event) => {
      if (!expired()) return;
      event.preventDefault();
      if (app.installUrl) window.open(app.installUrl, '_blank', 'noreferrer');
    });
    return link;
  }

  /**
   * A changelog as written. Lines starting with "- " become a list; anything
   * else stays as lines of text. Always textContent: this is third-party text.
   */
  function changelogBlock(text) {
    const lines = String(text || '').split('\n').map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) return null;
    const bullet = /^[-*•]\s+/;
    if (lines.every((line) => bullet.test(line))) {
      return el('ul', { className: 'changelog' }, lines.map((line) => el('li', {}, line.replace(bullet, ''))));
    }
    return el('div', { className: 'changelog' }, lines.map((line) => el('p', {}, line)));
  }

  /** One build as a store list row. Name links to the detail page when there is one. */
  function buildRow(app, { name, env, href }) {
    return el('div', { className: 'row' }, [
      appIcon(app, 56),
      el('div', { className: 'row-mid' }, [
        href
          ? el('a', { className: 'row-name stretch', href }, name)
          : el('span', { className: 'row-name' }, name),
        meta('row-meta', [envChip(env), app.version, formatSize(app.fileSize), lockBadge(app)]),
      ]),
      getButton(app, false),
    ]);
  }

  function notFound(message) {
    document.title = 'Page not found | LOGIQUE';
    mount.replaceChildren(
      header({ title: 'Page not found' }),
      el('main', { className: 'wrap main' }, [
        el('p', { className: 'status' }, [message, ' ', el('a', { href: root || './' }, 'See all apps')]),
      ]),
      footer()
    );
  }

  // ------------------------------------------------------------ client page

  function renderClient(page) {
    const apps = appsOfRows(page.rows);
    const latest = newest(apps);
    const featured = newest(page.rows.map((row) => buildOf(row, 'prod')).filter(Boolean));
    const featuredRow = featured && page.rows.find((row) => row.builds.prod === featured.buildKey);

    const main = el('main', { className: 'wrap main store' });
    if (featured) {
      main.append(
        el('section', { className: 'feature' }, [
          appIcon(featured, 64),
          el('div', { className: 'feature-mid' }, [
            el('span', { className: 'eyebrow' }, 'Latest production build'),
            el('a', { className: 'feature-name stretch', href: pageHref(page.slug, featuredRow.slug) }, `${featuredRow.name} ${featured.version || ''}`),
            el('span', { className: 'muted' }, formatRelative(featured.updated)),
          ]),
          getButton(featured, false),
        ])
      );
    }

    for (const row of page.rows) {
      const envs = envsOf(row);
      main.append(
        el('section', { className: 'section' }, [
          el('div', { className: 'section-head' }, [
            el('h2', {}, el('a', { href: pageHref(page.slug, row.slug) }, row.name)),
            el('span', { className: 'muted' }, plural(envs.length, 'build')),
          ]),
          el(
            'div',
            { className: 'list' },
            envs.map((env) =>
              buildRow(buildOf(row, env), { name: row.name, env, href: pageHref(page.slug, row.slug, env) })
            )
          ),
        ])
      );
    }

    mount.replaceChildren(
      header({
        eyebrow: 'Client',
        title: page.title,
        stats: [
          [page.rows.length, page.rows.length === 1 ? 'App' : 'Apps'],
          [latest ? formatLongDate(latest.updated) : null, 'Last update'],
        ],
      }),
      main,
      footer()
    );
  }

  // ------------------------------------------------------------ detail page

  async function copyText(button, text) {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Copy failed';
    }
    setTimeout(() => {
      button.textContent = 'Copy link';
    }, 1500);
  }

  function versionHistory(app) {
    const builds = Array.isArray(app.builds) ? app.builds : [];
    if (builds.length === 0) return null;
    const items = builds.map((build, index) => {
      const older = builds[index + 1];
      const delta = older && build.fileSize && older.fileSize ? formatDelta(build.fileSize - older.fileSize) : '';
      const head = [
        el('b', {}, `${build.version || '?'}${build.buildVersion ? ` (${build.buildVersion})` : ''}`),
        meta('muted', [formatLongDate(build.created), formatSize(build.fileSize), delta]),
      ];
      // Only builds with notes expand; the rest are plain rows.
      const notes = changelogBlock(build.changelog);
      return notes
        ? el('details', { className: 'version' }, [el('summary', {}, head), notes])
        : el('div', { className: 'version version-plain' }, el('div', { className: 'summary' }, head));
    });
    return el('section', { className: 'block history' }, [
      el('div', { className: 'block-head' }, [el('h2', {}, 'Version history'), el('span', { className: 'muted' }, plural(builds.length, 'version'))]),
      ...items,
    ]);
  }

  function renderDetail(page, row) {
    const envs = envsOf(row);
    const requested = new URLSearchParams(window.location.search).get('env');
    const env = envs.includes(requested) ? requested : row.defaultEnv;
    const app = buildOf(row, env);
    if (!app) {
      notFound('This app has no build yet.');
      return;
    }

    const switcher =
      envs.length > 1
        ? el(
            'nav',
            { className: 'seg seg-light', 'aria-label': 'Environment' },
            envs.map((option) =>
              el(
                'a',
                {
                  href: pageHref(page.slug, row.slug, option === row.defaultEnv ? '' : option),
                  'aria-current': option === env ? 'page' : null,
                },
                ENV_LABEL[option]
              )
            )
          )
        : null;

    const stats = el('div', { className: 'stats' }, [
      el('div', {}, [el('b', {}, app.version || '?'), 'Version']),
      el('div', {}, [el('b', {}, formatSize(app.fileSize) || '?'), 'Size']),
      el('div', {}, [el('b', {}, formatLongDate(app.updated) || '?'), 'Updated']),
      el('div', { className: 'wide-only' }, [el('b', {}, String((app.builds || []).length || 1)), 'Versions']),
    ]);

    const copy = el('button', { className: 'link-btn', type: 'button' }, 'Copy link');
    copy.addEventListener('click', () => copyText(copy, window.location.href));
    const actions = [copy];
    if (navigator.share) {
      const share = el('button', { className: 'link-btn', type: 'button' }, 'Share');
      share.addEventListener('click', () => {
        navigator.share({ title: `${row.name} (${page.title})`, url: window.location.href }).catch(() => {});
      });
      actions.push(share);
    }

    const side = el('aside', { className: 'side' }, [
      getButton(app, true),
      el('div', { className: 'actions' }, actions),
      app.qrCodeUrl
        ? el('div', { className: 'qr-wrap wide-only' }, [
            el('img', { className: 'qr', src: app.qrCodeUrl, alt: `QR code for ${row.name}`, width: 160, height: 160, loading: 'lazy' }),
          ])
        : null,
    ]);

    const whatsNew = changelogBlock(app.changelog);
    const top = el('div', { className: 'detail-top' }, [
      appIcon(app, 96),
      el('div', {}, [
        el('h1', {}, row.name),
        meta('sub', [envChip(env), app.platform, app.identifier ? el('span', { className: 'wide-only mono' }, app.identifier) : null, lockBadge(app)]),
      ]),
    ]);

    const main = el('main', { className: 'wrap main detail' }, [
      top,
      switcher ? el('div', { className: 'area-env' }, switcher) : null,
      el('div', { className: 'area-stats' }, stats),
      side,
      whatsNew
        ? el('section', { className: 'block whats-new' }, [
            el('div', { className: 'block-head' }, [
              el('h2', {}, "What's new"),
              el('span', { className: 'muted' }, formatLongDate(app.updated)),
            ]),
            el('div', { className: 'note' }, whatsNew),
          ])
        : null,
      versionHistory(app),
    ]);

    mount.replaceChildren(
      header({ back: { href: pageHref(page.slug), label: page.title } }),
      main,
      footer()
    );
  }

  // ------------------------------------------------------ squad and all apps

  /**
   * Squad page and /: every client page in scope as a section, plus the
   * unmapped apps ("Other") where they belong. Search and env filter re-render
   * only the results, so the search box keeps focus.
   */
  function renderBoard({ title, pages, includeOther }) {
    const sections = pages.map((page) => ({ page, rows: page.rows }));
    if (includeOther && state.other.length) sections.push({ page: null, title: 'Other', rows: state.other });

    const allApps = sections.flatMap((section) => appsOfRows(section.rows));
    const params = new URLSearchParams(window.location.search);
    const saved = session.read();
    const fromUrl = params.has('q') || params.has('env');
    const filter = {
      q: fromUrl ? params.get('q') || '' : String(saved.q || ''),
      env: fromUrl ? params.get('env') || '' : String(saved.env || ''),
    };
    if (!ENVS.includes(filter.env)) filter.env = '';

    const search = el('input', {
      className: 'search',
      type: 'search',
      placeholder: 'Search app, version, bundle ID or changelog',
      value: filter.q,
      autocomplete: 'off',
      'aria-label': 'Search apps',
    });
    const seg = el('div', { className: 'seg', role: 'group', 'aria-label': 'Environment' });
    const segButtons = ['', ...ENVS].map((env) => {
      const button = el('button', { type: 'button', 'aria-pressed': String(filter.env === env) }, env ? ENV_LABEL[env] : 'All');
      button.addEventListener('click', () => {
        filter.env = env;
        for (const other of segButtons) other.setAttribute('aria-pressed', String(other === button));
        update();
      });
      return button;
    });
    seg.append(...segButtons);
    search.addEventListener('input', () => {
      filter.q = search.value;
      update();
    });

    const results = el('div', { className: 'results' });
    const main = el('main', { className: 'wrap main board' }, results);

    const matches = (section, row, app) => {
      const query = filter.q.trim().toLowerCase();
      if (!query) return true;
      const haystack = [
        row.name,
        section.page ? section.page.title : 'Other',
        app.name,
        app.version,
        app.buildVersion,
        app.identifier,
        app.changelog,
      ]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
      return haystack.includes(query);
    };

    const cell = (app) =>
      el('div', { className: 'cell' }, [
        getButton(app, false),
        el('div', { className: 'cell-v' }, [
          el('b', {}, `${app.version || '?'}${app.buildVersion ? ` (${app.buildVersion})` : ''}`),
          el('span', { className: 'muted' }, formatDate(app.updated)),
        ]),
      ]);

    function update() {
      const columns = filter.env ? [filter.env] : ENVS;
      const recent = [];
      const nodes = [];
      const cutoff = Date.now() - RECENT_DAYS * DAY_MS;

      for (const section of sections) {
        const visible = section.rows
          .map((row) => ({
            row,
            envs: columns.filter((env) => {
              const app = buildOf(row, env);
              return app && matches(section, row, app);
            }),
          }))
          .filter((item) => item.envs.length > 0);
        if (visible.length === 0) continue;

        for (const { row, envs } of visible) {
          for (const env of envs) {
            const app = buildOf(row, env);
            const date = parseDate(app.updated);
            if (date && date.getTime() >= cutoff) recent.push({ section, row, env, app });
          }
        }

        const href = (row, env) => (section.page ? pageHref(section.page.slug, row.slug, env) : null);
        const nameCell = (row) => {
          const app = buildOf(row, row.defaultEnv);
          return el('div', { className: 'an' }, [
            appIcon(app, 36),
            el('div', {}, [
              href(row) ? el('a', { className: 'an-name', href: href(row) }, row.name) : el('span', { className: 'an-name' }, row.name),
              lockBadge(app),
              meta('mono muted id-line', [app.platform === 'iOS' ? 'iOS' : null, el('span', { className: 'id', title: app.identifier || '' }, app.identifier || '')]),
            ]),
          ]);
        };

        const titleNode = () =>
          section.page ? el('a', { href: pageHref(section.page.slug) }, section.page.title) : section.title;
        // Wide screens: the section title sits in the header row, beside PROD/STG/DEV.
        const table = el('table', { className: 'grid' }, [
          el('thead', {}, el('tr', {}, [
            el('th', { scope: 'col', className: 'grid-title' }, [
              el('h2', {}, titleNode()),
              el('span', { className: 'muted' }, plural(visible.length, 'app')),
            ]),
            ...columns.map((env) => el('th', { scope: 'col' }, envChip(env))),
          ])),
          el(
            'tbody',
            {},
            visible.map(({ row, envs }) =>
              el('tr', {}, [
                el('td', {}, nameCell(row)),
                ...columns.map((env) =>
                  el('td', {}, envs.includes(env) ? cell(buildOf(row, env)) : el('span', { className: 'none' }, 'No build'))
                ),
              ])
            )
          ),
        ]);

        const list = el(
          'div',
          { className: 'list narrow-only' },
          visible.flatMap(({ row, envs }) =>
            envs.map((env) => {
              const app = buildOf(row, env);
              return buildRow(app, { name: row.name, env, href: href(row, env) });
            })
          )
        );

        nodes.push(
          el('section', { className: 'section' }, [
            el('div', { className: 'section-head narrow-only' }, [
              el('h2', {}, titleNode()),
              el('span', { className: 'muted' }, plural(visible.length, 'app')),
            ]),
            el('div', { className: 'table-wrap wide-only' }, table),
            list,
          ])
        );
      }

      recent.sort((a, b) => String(b.app.updated).localeCompare(String(a.app.updated)));
      const recentNode = recent.length
        ? el('section', { className: 'section' }, [
            el('div', { className: 'section-head' }, [
              el('h2', {}, 'Recently updated'),
              el('span', { className: 'muted' }, `Last ${RECENT_DAYS} days`),
            ]),
            el(
              'div',
              { className: 'recent' },
              recent.map(({ section, row, env, app }, index) =>
                el('div', { className: index < 2 ? 'card card-new' : 'card' }, [
                  el('div', { className: 'card-top' }, [
                    appIcon(app, 40),
                    el('div', {}, [
                      section.page
                        ? el('a', { className: 'card-name stretch', href: pageHref(section.page.slug, row.slug, env) }, row.name)
                        : el('span', { className: 'card-name' }, row.name),
                      el('span', { className: 'muted one-line' }, section.page ? section.page.title : 'Other'),
                      el('span', { className: 'muted one-line' }, `Updated ${formatRelative(app.updated)}`),
                    ]),
                  ]),
                  el('div', { className: 'card-bot' }, [
                    el('span', { className: 'one-line' }, [envChip(env), ` ${app.version || '?'}${app.buildVersion ? ` (${app.buildVersion})` : ''}`]),
                    getButton(app, false),
                  ]),
                ])
              )
            ),
          ])
        : null;

      results.replaceChildren(
        ...(recentNode ? [recentNode] : []),
        ...(nodes.length ? nodes : [el('p', { className: 'status' }, 'No apps match this search.')])
      );

      const url = new URL(window.location.href);
      if (filter.q) url.searchParams.set('q', filter.q);
      else url.searchParams.delete('q');
      if (filter.env) url.searchParams.set('env', filter.env);
      else url.searchParams.delete('env');
      window.history.replaceState(null, '', url);
      session.write(filter);
    }

    const searchBox = el('label', { className: 'search-box' }, [
      icon('search'),
      search,
      el('kbd', { className: 'wide-only', 'aria-hidden': 'true' }, '/'),
    ]);
    const tools = el('div', { className: 'tools' }, [searchBox, seg]);
    document.addEventListener('keydown', (event) => {
      const typing = event.target.closest && event.target.closest('input, textarea, select, [contenteditable]');
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        search.focus();
      }
    });
    mount.replaceChildren(
      header({
        eyebrow: view === 'squad' ? `Squad ${pageSlug.toUpperCase()}` : 'LOGIQUE',
        title,
        stats: [
          [allApps.length, allApps.length === 1 ? 'Build' : 'Builds'],
          [sections.length, sections.length === 1 ? 'Project' : 'Projects'],
          [state.generatedAt ? formatAgo(state.generatedAt) : null, 'Synced'],
        ],
        tools,
      }),
      main,
      footer()
    );
    update();
  }

  // ------------------------------------------------------------------ start

  async function fetchJson(path, optional) {
    try {
      const response = await fetch(`${root}${path}?t=${Date.now()}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      if (optional) return null;
      throw new Error(`${path}: ${error.message}`);
    }
  }

  function route() {
    if (view === 'client' || view === 'detail') {
      const page = findPage(pageSlug);
      if (!page) return notFound('This client page does not exist.');
      if (view === 'client') return renderClient(page);
      const row = page.rows.find((item) => item.slug === appSlug);
      if (!row) return notFound('This app is not on this page.');
      return renderDetail(page, row);
    }
    if (view === 'squad') {
      const squad = state.squads.find((item) => item.slug === pageSlug);
      if (!squad) return notFound('This squad page does not exist.');
      return renderBoard({
        title: squad.title,
        pages: squad.pages.map(findPage).filter(Boolean),
        includeOther: squad.default,
      });
    }
    return renderBoard({ title: 'All apps', pages: state.pages, includeOther: true });
  }

  async function start() {
    try {
      const [appsData, pagesData, downloadsData] = await Promise.all([
        fetchJson('data/apps.json'),
        fetchJson('data/pages.json'),
        fetchJson('data/downloads.json', true),
      ]);
      for (const app of Array.isArray(appsData.apps) ? appsData.apps : []) state.apps.set(app.buildKey, app);
      state.generatedAt = appsData.generatedAt || pagesData.generatedAt || null;
      state.pages = pagesData.pages || [];
      state.squads = pagesData.squads || [];
      state.other = pagesData.other || [];
      state.downloads = (downloadsData && downloadsData.downloads) || {};
      route();
    } catch (error) {
      mount.replaceChildren(
        el('p', { className: 'status error' }, `Couldn't load the app list (${error.message}). Reload the page. Running locally? Run "npm run serve".`)
      );
    }
  }

  start();
})();
