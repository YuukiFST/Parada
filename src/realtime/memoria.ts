/**
 * Last reported line per bus, kept by the proxy and the collector and served at /api/memoria.
 *
 * The upstream reports a line for about half the fleet by day and for none of it late at night
 * (docs/precisao-linha-nao-informada.md). Each upstream refresh the proxy fetches anyway is
 * read for its labelled fixes: `vehicleId → [routeId, patternKey, at]`. The engine uses the table
 * for buses that come without a line, only once their movement fits it (src/engine/infer.ts).
 *
 * Body (`GET /api/memoria`), with ages in whole minutes before `t` to keep it small:
 *
 *   { "t": <epoch s>, "m": { "<vehicleId>": ["<routeId>", "<patternKey>" | null, <minutes ago>] } }
 *
 * The proxy only learns while someone uses the app. The collector (coletor/memoria.ts) learns
 * every minute into D1, and `withCollected` joins its table to the proxy's: the newer entry wins,
 * and a bus it is following without a line gets a 4th field, the whole metres it has gone along
 * that line, and a 5th, the direction (`Sentido`) it went them in, absent when that is unclear.
 *
 * Entries older than MEMORY_MAX_AGE_MS are dropped: a line seen in the morning still helps at
 * night, not the next day. Pure apart from the optional Workers Cache store below, which keeps
 * the table between requests and isolates of one Cloudflare data centre (free; entries can be
 * evicted at any time, and each data centre has its own copy).
 */
import type { Sentido } from '../core/types.ts';
import type { SlimBody } from './wire.ts';
import { CORS_HEADERS, matchesEtag } from './proxy.ts';
import { fnv1a } from './subset.ts';

/** Entries older than this are forgotten (morning line still known at night, not next day). */
export const MEMORY_MAX_AGE_MS = 18 * 3600 * 1000;
/** Browser and edge cache lifetime of /api/memoria (seconds). */
export const MEMORY_HTTP_MAX_AGE_S = 300;
/** The shared copy is rewritten at most this often when only ages changed. */
export const MEMORY_PERSIST_MS = 5 * 60 * 1000;
/** …and at most this often when an entry changed line or a new bus appeared. */
export const MEMORY_PERSIST_CHANGED_MS = 30 * 1000;
/** Followed metres are served only while the collector's table is at most this old. */
export const FOLLOWED_MAX_AGE_MS = 5 * 60 * 1000;

/** The row the collector writes (coletor/banco.ts, `TEXT.memory`). Times are epoch seconds. */
export interface CollectedMemory {
  /** The collector run that wrote it. */
  at: number;
  m: Record<
    string,
    [routeId: string, pattern: string | null, seen: number, followedM?: number, way?: Sentido]
  >;
}

type BodyRow = [string, string | null, number, number?, Sentido?];

/** The proxy's body with the collector's table joined in. */
export function withCollected(body: string, collected: CollectedMemory, nowMs: number): string {
  // SAFETY: `body` comes from `createLineMemory().body`.
  const out = JSON.parse(body) as { t: number; m: Record<string, BodyRow> };
  const following = nowMs - collected.at * 1000 <= FOLLOWED_MAX_AGE_MS;
  for (const [id, [r, p, seen, followedM, way]] of Object.entries(collected.m)) {
    const ageMs = nowMs - seen * 1000;
    if (ageMs > MEMORY_MAX_AGE_MS) continue;
    const age = Math.max(0, Math.floor(ageMs / 60_000));
    let row = out.m[id];
    if (!row || age <= row[2]) row = out.m[id] = [r, p, age];
    if (following && followedM !== undefined && row[0] === r) {
      row[3] = followedM;
      if (way) row[4] = way;
    }
  }
  return JSON.stringify(out);
}

interface Entry {
  r: string;
  p: string | null;
  /** ms epoch of the last labelled fix with this assignment. */
  at: number;
}

export interface LineMemoryTable {
  /** Learn from one upstream refresh; true when a bus got a new line or pattern. */
  observe(body: SlimBody): boolean;
  /** Merge a body from `body()` (another isolate's copy); newer entries win. */
  merge(json: string): void;
  /** The /api/memoria body at nowMs (old entries dropped). */
  body(nowMs: number): string;
  readonly size: number;
}

export function createLineMemory(): LineMemoryTable {
  const m = new Map<string, Entry>();
  const put = (id: string, r: string, p: string | null, at: number): boolean => {
    const cur = m.get(id);
    if (cur && cur.at >= at) return false;
    if (cur && cur.r === r && cur.p === p) {
      cur.at = at;
      return false;
    }
    m.set(id, { r, p, at });
    return true;
  };
  return {
    observe(body) {
      let changed = false;
      for (const v of body.v) if (v.r && put(v.i, v.r, v.p, v.t * 1000)) changed = true;
      return changed;
    },
    merge(json) {
      try {
        const o = JSON.parse(json) as { t?: unknown; m?: unknown };
        if (typeof o.t !== 'number' || typeof o.m !== 'object' || o.m === null) return;
        for (const [id, row] of Object.entries(o.m as Record<string, unknown>)) {
          if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[2] !== 'number')
            continue;
          const p = typeof row[1] === 'string' ? row[1] : null;
          put(id, row[0], p, (o.t - row[2] * 60) * 1000);
        }
      } catch {
        /* a broken copy is ignored */
      }
    },
    body(nowMs) {
      const out: Record<string, [string, string | null, number]> = {};
      for (const [id, e] of m) {
        if (nowMs - e.at > MEMORY_MAX_AGE_MS) {
          m.delete(id);
          continue;
        }
        out[id] = [e.r, e.p, Math.max(0, Math.floor((nowMs - e.at) / 60_000))];
      }
      return JSON.stringify({ t: Math.floor(nowMs / 1000), m: out });
    },
    get size() {
      return m.size;
    },
  };
}

// ── Shared copy (Workers Cache API) ─────────────────────────────────────────────────────────

/** Structural subset of the Workers Cache API (no @cloudflare/workers-types dependency). */
export interface CacheLike {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}

export const MEMORY_CACHE_KEY = 'https://parada-cache.internal/api/memoria/v1';

export function workersCache(): CacheLike | null {
  const c = (globalThis as { caches?: { default?: CacheLike } }).caches;
  return c?.default ?? null;
}

async function readShared(cache: CacheLike | null): Promise<string | null> {
  if (!cache) return null;
  try {
    const res = await cache.match(MEMORY_CACHE_KEY);
    return res ? await res.text() : null;
  } catch {
    return null;
  }
}

/**
 * The proxy side: learns from each upstream refresh and rewrites the shared copy, merged with
 * what other isolates wrote, at most every MEMORY_PERSIST_CHANGED_MS when something changed and
 * every MEMORY_PERSIST_MS otherwise. Failures never reach the vehicles response.
 */
export function createEdgeMemory(opts: {
  cache: () => CacheLike | null;
  now?: () => number;
  waitUntil?: (p: Promise<unknown>) => void;
}) {
  const table = createLineMemory();
  const now = opts.now ?? Date.now;
  let loaded: Promise<void> | null = null;
  let lastPut = 0;
  let dirty = false;
  const load = () =>
    (loaded ??= readShared(opts.cache()).then((j) => {
      if (j) table.merge(j);
    }));
  async function persist(): Promise<void> {
    const cache = opts.cache();
    if (!cache) return;
    const shared = await readShared(cache);
    if (shared) table.merge(shared);
    await cache.put(
      MEMORY_CACHE_KEY,
      new Response(table.body(now()), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${Math.round(MEMORY_MAX_AGE_MS / 1000)}`,
        },
      }),
    );
  }
  return {
    table,
    observe(body: SlimBody): void {
      const p = load()
        .then(() => {
          if (table.observe(body)) dirty = true;
          const t = now();
          const due = t - lastPut >= (dirty ? MEMORY_PERSIST_CHANGED_MS : MEMORY_PERSIST_MS);
          if (!due || table.size === 0) return;
          lastPut = t;
          dirty = false;
          return persist();
        })
        .catch(() => undefined);
      opts.waitUntil?.(p);
    },
    /** Current body: this isolate's table merged with the shared copy. */
    async body(): Promise<string> {
      await load().catch(() => undefined);
      return table.body(now());
    },
  };
}

/**
 * GET /api/memoria. Cacheable at the edge and in the browser for MEMORY_HTTP_MAX_AGE_S; the
 * service worker has no route for it, so it never keeps it longer (vite.config.ts).
 */
export function createMemoriaHandler(getBody: () => Promise<string>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    const base = { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' };
    if (req.method !== 'GET' && req.method !== 'HEAD')
      return new Response('{"error":"method not allowed"}', {
        status: 405,
        headers: { ...base, 'Cache-Control': 'no-store', Allow: 'GET, HEAD, OPTIONS' },
      });
    const body = await getBody();
    const etag = `"${fnv1a(body)}"`;
    const headers = {
      ...base,
      'Cache-Control': `public, max-age=${MEMORY_HTTP_MAX_AGE_S}`,
      ETag: etag,
    };
    if (matchesEtag(req.headers.get('if-none-match'), etag))
      return new Response(null, { status: 304, headers });
    return new Response(req.method === 'HEAD' ? null : body, { status: 200, headers });
  };
}
