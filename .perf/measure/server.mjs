// Static server for a production build in .perf/.dist, as the CDN serves it: gzip for text assets,
// the cache headers of public/_headers, and a strong ETag with 304 answers (Cloudflare Pages
// revalidates the same way).
//
// /api/vehicles, by `opts.vehicles`:
//   'frame' (default)  the recorded frame (e2e/fixtures), re-timed to now, in the app's wire format.
//   'replay'           the app's own proxy handler (src/realtime/proxy.ts, the code the Cloudflare
//                      Function runs), fed by a fake upstream that replays a recording of the real
//                      fleet (fixtures/live) in real time, re-timed to now. The live feed is never
//                      reached in either mode.
//
// Byte counting (`opts.count`): every request carrying the cookie `parada_perf=<tag>` adds its bytes
// to that tag: request line and headers, response status line, headers and body as written on the
// socket (compressed). HTTP/1.1, so headers are counted uncompressed (HTTP/2 would compress them).
//
// startServer(dir, opts) → { url, close(), counts(tag), reset(tag) }
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { vehiclesBody } from '../../e2e/support/network.ts';
import { createVehiclesHandler as currentHandler } from '../../src/realtime/proxy.ts';
import { ROOT } from './paths.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};
const COMPRESS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg']);

/** public/_headers, as Cloudflare Pages applies it. */
function cacheControl(rel) {
  if (rel === '/sw.js' || rel.startsWith('/workbox-') || rel === '/registerSW.js')
    return 'no-cache';
  if (rel.startsWith('/assets/') || rel.startsWith('/fonts/'))
    return 'public, max-age=31536000, immutable';
  if (rel.startsWith('/data/')) return 'public, max-age=300, must-revalidate';
  if (rel.startsWith('/icons/')) return 'public, max-age=604800';
  return 'no-cache';
}

export const REPLAY_RECORDING = 'fixtures/live/vehicles-2026-12-05.ndjson';

/**
 * Upstream `fetch` stand-in replaying a recording in real time from now: the newest frame
 * whose `updatedAt` is at or before the same offset into the recording (looping), with every time
 * shifted to `clock()`. Frames switch at their `updatedAt`, as the real upstream does (~16 s apart).
 */
function replayUpstream(file, clock) {
  const startMs = clock();
  const frames = fs
    .readFileSync(path.join(ROOT, file), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
    .map((f) => ({ ...f, u: Date.parse(f.payload.updatedAt) }))
    .sort((a, b) => a.u - b.u);
  const t0 = frames[0].u;
  const span = frames.at(-1).u - t0;
  return async () => {
    const now = clock();
    const elapsed = now - startMs;
    const loop = Math.floor(elapsed / span);
    const at = t0 + (elapsed - loop * span);
    let k = 0;
    while (k + 1 < frames.length && frames[k + 1].u <= at) k++;
    const f = frames[k];
    const shiftMs = now - at;
    const shiftS = Math.round(shiftMs / 1000);
    const p = f.payload;
    const payload = {
      ...p,
      updatedAt: new Date(Date.parse(p.updatedAt) + shiftMs).toISOString(),
      vehicles: p.vehicles.map((v) => (typeof v.ts === 'number' ? { ...v, ts: v.ts + shiftS } : v)),
    };
    return new Response(JSON.stringify(payload), {
      headers: { 'content-type': 'application/json', date: new Date(now).toUTCString() },
    });
  };
}

export async function startServer(dir, opts = {}) {
  const cache = new Map();
  const tally = new Map();
  const load = (file) => {
    let e = cache.get(file);
    if (!e) {
      const raw = fs.readFileSync(file);
      const ext = path.extname(file);
      e = {
        raw,
        gz: COMPRESS.has(ext) ? zlib.gzipSync(raw, { level: 9 }) : null,
        type: TYPES[ext] ?? 'application/octet-stream',
        etag: `"${createHash('sha1').update(raw).digest('hex').slice(0, 20)}"`,
      };
      cache.set(file, e);
    }
    return e;
  };
  // PARADA_PERF_PROXY: another handler module (the "before" numbers in docs/dados-moveis.md).
  const createVehiclesHandler = process.env.PARADA_PERF_PROXY
    ? (await import(pathToFileURL(path.resolve(process.env.PARADA_PERF_PROXY)).href))
        .createVehiclesHandler
    : currentHandler;
  // `opts.clockOffsetMs`: the replayed feed's clock, ahead of or behind this machine's.
  const clock = () => Date.now() + (opts.clockOffsetMs ?? 0);
  const vehicles =
    opts.vehicles === 'replay'
      ? createVehiclesHandler({ fetch: replayUpstream(REPLAY_RECORDING, clock), now: clock })
      : null;

  const count = (req, res) => {
    const tag = /(?:^|;\s*)parada_perf=([\w-]+)/.exec(String(req.headers.cookie ?? ''))?.[1];
    if (!tag) return;
    let reqBytes = `${req.method} ${req.url} HTTP/1.1\r\n`.length + 2;
    for (let i = 0; i < req.rawHeaders.length; i += 2)
      reqBytes += req.rawHeaders[i].length + 2 + req.rawHeaders[i + 1].length + 2;
    let body = 0;
    const write = res.write.bind(res);
    const end = res.end.bind(res);
    const size = (c) => (c == null ? 0 : typeof c === 'string' ? Buffer.byteLength(c) : c.length);
    res.write = (c, ...a) => {
      body += size(c);
      return write(c, ...a);
    };
    res.end = (c, ...a) => {
      if (typeof c !== 'function') body += size(c);
      return end(c, ...a);
    };
    res.on('finish', () => {
      // `_header` is the exact header block Node wrote (status line included).
      const head = typeof res._header === 'string' ? Buffer.byteLength(res._header) : 0;
      let t = tally.get(tag);
      if (!t)
        tally.set(tag, (t = { bytes: 0, requests: 0, feed_bytes: 0, feed_requests: 0, urls: [] }));
      const total = reqBytes + head + body;
      t.bytes += total;
      t.requests++;
      if (req.url?.includes('/api/vehicles')) {
        t.feed_bytes += total;
        t.feed_requests++;
      }
      t.urls.push(`${res.statusCode} ${total} ${req.url}`);
    });
  };

  const server = http.createServer(async (req, res) => {
    if (opts.count !== false) count(req, res);
    const url = new URL(req.url ?? '/', 'http://x');
    const gzipOk = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
    if (/^\/api\/vehicles\/?$/.test(url.pathname)) {
      if (vehicles) {
        const headers = new Headers();
        for (let i = 0; i < req.rawHeaders.length; i += 2)
          headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
        const r = await vehicles(
          new Request(`http://x${req.url}`, { method: req.method ?? 'GET', headers }),
        );
        const buf = Buffer.from(await r.arrayBuffer());
        const out = {};
        r.headers.forEach((v, k) => (out[k] = v));
        const gz = gzipOk && buf.length > 0;
        if (gz) out['content-encoding'] = 'gzip';
        res.writeHead(r.status, out);
        return res.end(gz ? zlib.gzipSync(buf, { level: 6 }) : buf);
      }
      const body = zlib.gzipSync(vehiclesBody(Date.now(), url.search.slice(1)));
      res.writeHead(200, {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'cache-control': 'no-store',
      });
      return res.end(body);
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(dir, rel);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    const e = load(file);
    const gzip = e.gz && gzipOk;
    const headers = {
      'content-type': e.type,
      'cache-control': cacheControl(rel),
      etag: e.etag,
      ...(gzip ? { 'content-encoding': 'gzip', vary: 'accept-encoding' } : {}),
    };
    if (req.headers['if-none-match'] === e.etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(200, headers);
    res.end(gzip ? e.gz : e.raw);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        counts: (tag) =>
          tally.get(tag) ?? { bytes: 0, requests: 0, feed_bytes: 0, feed_requests: 0, urls: [] },
        reset: (tag) => tally.delete(tag),
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(() => r());
          }),
      });
    });
  });
}
