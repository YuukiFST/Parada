import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { MAP_STYLE_LIGHT } from './src/core/config.ts';
import { vehiclesDevProxy } from './src/realtime/devProxy.ts';

// runtimeCaching matchers are serialised into sw.js, so they must be self-contained: use RegExps
// built here rather than functions closing over config values.
const MAP_ORIGIN_RE = new URL(MAP_STYLE_LIGHT).origin.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const base = process.env.BASE_PATH ?? './';

/**
 * Content hash of the static network and timetable, baked into the build: the app asks for
 * `data/<file>?v=<hash>` and the service worker keeps that URL (CacheFirst), so a returning rider
 * downloads them again only when a deploy changes them (docs/dados-moveis.md).
 */
function dataVersion(files = ['network.json', 'schedules.json']): string {
  const h = createHash('sha256');
  for (const f of files) {
    try {
      h.update(readFileSync(new URL(`./public/data/${f}`, import.meta.url)));
    } catch {
      h.update(f); // missing in a fresh checkout before `pnpm network`
    }
  }
  return h.digest('hex').slice(0, 12);
}
process.env.VITE_DATA_VERSION ??= dataVersion();
// The places index of "Como chegar" has its own version: fetched on the first search, once per change.
process.env.VITE_PLACES_VERSION ??= dataVersion(['places.json']);
// The map's neighbourhood names (scripts/bairros.ts): fetched once per change, skipped in "Economia de dados".
process.env.VITE_BAIRROS_VERSION ??= dataVersion(['bairros.json']);

/** "0.0.0 (ff1712a)": package.json's version and the short commit, shown in Ajustes → "Versão". */
function appVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version?: string;
  };
  let sha = '';
  try {
    sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    // not a git checkout (a source archive): the version alone
  }
  return sha ? `${pkg.version ?? '0.0.0'} (${sha})` : (pkg.version ?? '0.0.0');
}
process.env.VITE_APP_VERSION ??= appVersion();

/**
 * Lazy "Como chegar" chunks (planner and trip views; places search): not precached, so a rider who
 * never plans a trip never downloads them; kept by a runtime route after their first use.
 */
const TRIP_CHUNKS = [
  'assets/plan-*.js',
  'assets/plan-*.css',
  'assets/places-*.js',
  // Walking legs (src/plan/walk.ts), loaded by the trip detail only.
  'assets/walk-*.js',
];

/**
 * The rider's location beyond its entry-side state, and the hidden ?diag=loc view: fetched on the
 * first location control or view, kept by a runtime route after that, never precached (a cold
 * visit paid 11 kB and 6 requests for them, docs/design/review/r3-fechamento.md, step 5).
 */
const LOCATION_CHUNKS = [
  'assets/{LocationCard,locationWatch,mapLocation,locationCopy,Diag}-*.{js,css}',
];
/**
 * Install icons: the browser fetches them itself when the PWA is installed; not needed offline.
 * /icons/* is cached for 7 days, so a manifest icon is named after its content (a new drawing, a new
 * name). The unsuffixed copies in public/icons serve a manifest from before that.
 */
const INSTALL_ICONS = ['icons/icon-*.png', 'icons/apple-touch-icon.png'];

/**
 * Puts public/sw-notify.js (notification taps and pushes) inside the generated sw.js. Loaded through
 * workbox's importScripts it was a second script the browser checked on every update check, that
 * is on every open: one more request and about 700 B on each warm open (.perf data.warm_nofav).
 * Inside sw.js it costs nothing until sw.js itself changes. Runs after vite-plugin-pwa writes sw.js.
 */
function inlineSwNotify(): Plugin {
  let outDir = '';
  return {
    name: 'parada:inline-sw-notify',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      sequential: true,
      order: 'post',
      handler() {
        const swPath = resolve(outDir, 'sw.js');
        let sw: string;
        try {
          sw = readFileSync(swPath, 'utf8');
        } catch {
          return; // no service worker in this build (ssr or PWA disabled)
        }
        const notify = readFileSync(new URL('./public/sw-notify.js', import.meta.url), 'utf8');
        // Before the source map comment, so the map still lines up with workbox's lines.
        const at = sw.indexOf('\n//# sourceMappingURL=');
        const cut = at === -1 ? sw.length : at;
        const block = `\n(() => {\n${notify}\n})();`;
        writeFileSync(swPath, sw.slice(0, cut) + block + sw.slice(cut));
        // Nothing loads the copy Vite took from public/ any more.
        rmSync(resolve(outDir, 'sw-notify.js'), { force: true });
      },
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    preact(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      // Plugin injects its own tiny registerSW.js; avoids the workbox-window runtime dependency.
      injectRegister: 'script-defer',
      // Icons are already matched by globPatterns; avoid duplicate precache entries.
      includeManifestIcons: false,
      manifest: {
        name: 'Parada — ônibus ao vivo em Cuiabá e Várzea Grande',
        short_name: 'Parada',
        description: 'Acompanhe os ônibus de Cuiabá e Várzea Grande em tempo real.',
        lang: 'pt-BR',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        // One value only in a manifest: the dark surface (--theme-color, tokens.css).
        theme_color: '#1c1e21',
        background_color: '#1c1e21',
        icons: [
          { src: 'icons/icon-192-1d342980.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512-e63106aa.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-512-maskable-f9815cb4.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Fonts are fetched when first used and kept by the runtime route below: a rider in
        // "Economia de dados" (system fonts) never downloads them.
        globPatterns: ['**/*.{js,mjs,css,html,svg,png}'],
        globIgnores: [
          'data/**',
          ...TRIP_CHUNKS,
          ...LOCATION_CHUNKS,
          ...INSTALL_ICONS,
          // Inlined into sw.js (inlineSwNotify), never fetched on its own.
          'sw-notify.js',
          // Fetched when a notification is first shown, like the install icon beside it.
          'icons/badge-*.png',
        ],
        navigateFallback: 'index.html',
        // The live feed is a same-origin GET too: never answer it with the app shell.
        navigateFallbackDenylist: [/\/api\//],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // The plugin sets this only with injectRegister 'auto'. Without it a new version waited
        // until every Parada tab was closed; src/state/swUpdate.ts reloads the page it takes over.
        skipWaiting: true,
        runtimeCaching: [
          {
            // The lazy trip chunks: hashed names, so immutable once fetched (planning works offline).
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\/assets\/(?:plan|places|walk)-[\w-]+\.(?:js|css)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'parada-trip',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // The lazy location chunks: hashed names, immutable once fetched (location works offline).
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              /\/assets\/(?:LocationCard|locationWatch|mapLocation|locationCopy|Diag)-[\w-]+\.(?:js|css)$/.test(
                url.pathname,
              ),
            handler: 'CacheFirst',
            options: {
              cacheName: 'parada-location',
              expiration: { maxEntries: 12 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Live positions: always the network, never a cached copy.
            urlPattern: /\/api\/vehicles(?:\?|$)/,
            handler: 'NetworkOnly',
          },
          {
            // Static network and timetable, versioned by content (?v=<hash>): downloaded once per
            // version, never revalidated on start.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\/data\/[^/]+\.json$/.test(url.pathname) && url.searchParams.has('v'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'parada-data',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Unversioned (a build without the hash): from cache, refreshed in the background.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\/data\/[^/]+\.json$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'parada-data',
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Self-hosted fonts: immutable per name, kept once used.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\/fonts\/[^/]+\.woff2$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'parada-fonts',
              expiration: { maxEntries: 4 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Style JSON and TileJSON (/planet) name the current tile set, so they must be able to change.
            urlPattern: new RegExp(`^${MAP_ORIGIN_RE}/(?:styles/|planet(?:\\?|$))`),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'parada-map-style',
              expiration: { maxEntries: 8, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Vector tiles (versioned paths), glyphs and sprites: immutable per URL.
            urlPattern: new RegExp(`^${MAP_ORIGIN_RE}/`),
            handler: 'CacheFirst',
            options: {
              cacheName: 'parada-map-tiles',
              expiration: {
                maxEntries: 1500,
                maxAgeSeconds: 14 * 24 * 3600,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
    // The tap on a system notification opens its page, and a push shows its alert (public/sw-notify.js).
    inlineSwNotify(),
  ],
  // /api/vehicles through the same slimming proxy as the Cloudflare Function (src/realtime).
  server: { proxy: vehiclesDevProxy() },
  preview: { proxy: vehiclesDevProxy() },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    include: ['{src,functions,scripts}/**/*.test.{ts,tsx}'],
    exclude: ['node_modules', 'dist', 'docs', 'fixtures', 'public/data'],
    environment: 'node',
  },
});
