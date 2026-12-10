// Build sizes of a production build. Builds into .perf/.dist (never the shared dist/); the same tree
// gives the same bytes.
//
// buildFakes() makes a second, measurement-only build into .perf/.dist-fakes with the dev fakes
// compiled in (VITE_PARADA_FAKES=1, src/state/deps.ts), so the runtime group can load
// `?fake=1&frota=450` on production code. It is never measured for size and never shipped.
//
// "Map chunk" = the lazy controller chunk (MapLibre inside it), its CSS and MapLibre's worker: what
// the app loads only once the map mounts.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DIST, DIST_DATA, DIST_FAKES, ROOT } from './paths.mjs';

const gz = (buf) => zlib.gzipSync(buf, { level: 9 }).length;
const isMapAsset = (f) => /^(controller|maplibre-gl-worker)-/.test(f);

// A string only src/dev/fakes.ts holds (a fake line name): its presence means the fakes shipped.
const FAKES_MARKER = 'Boa Esperança / Porto';

function viteBuild(outDir, env = {}) {
  const r = spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
      'build',
      '--config',
      'e2e/vite.config.ts',
      '--outDir',
      outDir,
      '--emptyOutDir',
      '--logLevel',
      'error',
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      // vite.config.ts puts the commit id in the bundle, which moves the gzip sizes by tens of bytes
      // from one commit to the next: a fixed one of the same length keeps the ±0 limits repeatable.
      env: { ...process.env, VITE_APP_VERSION: '0.0.0 (0000000)', ...env },
    },
  );
  if (r.status !== 0) throw new Error(`vite build failed:\n${r.stderr || r.stdout}`);
}

export function build() {
  viteBuild(DIST);
}

/** The production build again, into .perf/.dist-data, for the data group. */
export function buildData() {
  viteBuild(DIST_DATA);
}

export function buildFakes() {
  viteBuild(DIST_FAKES, { VITE_PARADA_FAKES: '1' });
  const assets = path.join(DIST_FAKES, 'assets');
  const has = fs
    .readdirSync(assets)
    .some(
      (f) =>
        f.endsWith('.js') && fs.readFileSync(path.join(assets, f), 'utf8').includes(FAKES_MARKER),
    );
  if (!has)
    throw new Error(
      'the fakes build has no fakes (VITE_PARADA_FAKES did not reach src/state/deps.ts)',
    );
}

export function sizes() {
  const assets = path.join(DIST, 'assets');
  const files = fs.readdirSync(assets).filter((f) => !f.endsWith('.map'));
  const read = (f) => fs.readFileSync(path.join(assets, f));
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const entryName = /<script type="module"[^>]*src="\.?\/?assets\/([^"]+\.js)"/.exec(html)?.[1];
  if (!entryName) throw new Error('entry chunk not found in index.html');
  const entry = read(entryName);
  const js = files.filter((f) => /\.m?js$/.test(f));
  const css = files.filter((f) => f.endsWith('.css'));
  const sum = (list, fn) => list.reduce((a, f) => a + fn(read(f)), 0);
  const leaked = js.filter((f) => read(f).includes(FAKES_MARKER));
  if (leaked.length)
    throw new Error(`the dev fakes are in the production build: ${leaked.join(', ')}`);
  const network = fs.readFileSync(path.join(DIST, 'data', 'network.json'));

  // Precache: the URLs workbox lists in sw.js, at their raw size on disk.
  const sw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
  const urls = [...sw.matchAll(/\{url:"([^"]+)",revision:/g)].map((m) => m[1]);
  if (urls.length === 0) throw new Error('no precache manifest in sw.js');
  const precache = urls.reduce((a, u) => a + fs.statSync(path.join(DIST, u)).size, 0);

  return {
    entry_js_bytes: entry.length,
    entry_js_gzip_bytes: gz(entry),
    app_js_gzip_bytes: sum(
      js.filter((f) => !isMapAsset(f)),
      gz,
    ),
    map_js_gzip_bytes: sum(js.filter(isMapAsset), gz),
    css_gzip_bytes: sum(css, gz),
    network_json_gzip_bytes: gz(network),
    precache_bytes: precache,
    precache_entries: urls.length,
    // "Como chegar": the lazy planner and trip views, the places search, and its index.
    plan_js_gzip_bytes: sum(
      js.filter((f) => /^plan-/.test(f)),
      gz,
    ),
    places_js_gzip_bytes: sum(
      js.filter((f) => /^places-/.test(f)),
      gz,
    ),
    places_json_gzip_bytes: gz(fs.readFileSync(path.join(DIST, 'data', 'places.json'))),
  };
}
