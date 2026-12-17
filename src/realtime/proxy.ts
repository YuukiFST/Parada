/**
 * Caching vehicles proxy, written against the Fetch API only so the same code runs in the
 * Cloudflare Pages Function (functions/api/vehicles.ts) and in the Vite dev/preview server.
 *
 * Freshness rule: a cached copy is served until the upstream's next refresh is due
 * (`updatedAt + periodMs`; the source refreshes every 15.81 to 16.25 s, measured in
 * docs/dados-moveis.md). From then on it is re-checked as soon as it is older than `recheckMs`
 * (2 s), so a client that asks just after the refresh never gets the copy from before it. When the
 * refresh is late by more than `lateMs` the source has stalled and is asked every `ttlMs` only.
 *
 * Each request fetches for itself and shares only the finished copy, never a pending promise: in a
 * Worker the fetch and its timer belong to the request that started them, and die with it. A
 * request awaiting them then never ends, and Cloudflare answers it with error 1101.
 *
 * Subsets (subset.ts): the upstream is still fetched once and the whole slimmed fleet cached for
 * every rider; a request with `linhas`/`bbox`/`ids` (or `todos=1`) gets only its buses, filtered
 * from that cached copy, in the compact format. Every 200 carries an ETag of its body (without the
 * response-time `now`); a request whose `If-None-Match` equals it gets a 304 with no body.
 */
import { compactJson, filterBody, fnv1a, parseSubset } from './subset.ts';
import { slimUpstream, stampBody, type SlimBody } from './wire.ts';

export const UPSTREAM_URL = 'https://mapamtu.hopto.org/api/vehicles';

export interface CachedEntry {
  body: string; // JSON of SlimBody
  fetchedAt: number; // proxy clock, ms
  updatedAt: number; // upstream refresh instant, ms
}

/** Second-level store (e.g. the Workers Cache API). Failures must not throw. */
export interface EntryStore {
  get(): Promise<CachedEntry | null>;
  put(entry: CachedEntry): Promise<void>;
}

/** Background work the host keeps alive after the response (Workers `ctx.waitUntil`). */
export type WaitUntil = (p: Promise<unknown>) => void;

export interface ProxyOptions {
  fetch?: typeof fetch;
  now?: () => number;
  store?: EntryStore | null;
  upstreamUrl?: string;
  timeoutMs?: number;
  ttlMs?: number;
  recheckMs?: number;
  periodMs?: number;
  lateMs?: number;
  /**
   * 'local': trust the host clock (Cloudflare). 'upstream-date': correct the host clock with the
   * upstream HTTP `Date` header (dev machines are often off by minutes).
   */
  clock?: 'local' | 'upstream-date';
  /**
   * Called with each upstream refresh this handler fetched (the line memory of /api/memoria
   * learns from it, memoria.ts), and with the request's `waitUntil`. Must not throw.
   */
  onUpstream?: (body: SlimBody, waitUntil?: WaitUntil) => void;
}

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': 'ETag',
  'Access-Control-Max-Age': '86400',
};

/** `waitUntil` is the one of the request's own context: another request's may be over. */
export type VehiclesHandler = (req: Request, waitUntil?: WaitUntil) => Promise<Response>;

/**
 * `If-None-Match` against our ETag, weak or strong: a CDN that compresses the body turns the strong
 * ETag the client received into `W/"…"`, and a strict compare would then never answer 304.
 */
export function matchesEtag(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const bare = (t: string) => t.trim().replace(/^W\//, '');
  return ifNoneMatch.split(',').some((t) => t.trim() === '*' || bare(t) === etag);
}

export function createVehiclesHandler(opts: ProxyOptions = {}): VehiclesHandler {
  const doFetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const hostNow = opts.now ?? Date.now;
  const store = opts.store ?? null;
  const upstreamUrl = opts.upstreamUrl ?? UPSTREAM_URL;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const ttlMs = opts.ttlMs ?? 10_000;
  const recheckMs = opts.recheckMs ?? 2000;
  const periodMs = opts.periodMs ?? 15_800;
  const lateMs = opts.lateMs ?? 8000;
  const useUpstreamDate = opts.clock === 'upstream-date';

  let clockOffset = 0; // added to hostNow() to get true time
  let memory: CachedEntry | null = null;
  /** The cached body parsed once, for per-request subset filtering. */
  let parsed: { body: string; value: SlimBody } | null = null;
  const parsedBody = (e: CachedEntry): SlimBody => {
    if (parsed?.body !== e.body) parsed = { body: e.body, value: JSON.parse(e.body) as SlimBody };
    return parsed.value;
  };
  const now = () => hostNow() + clockOffset;

  const isFresh = (e: CachedEntry, t: number): boolean => {
    const age = t - e.fetchedAt;
    if (age < 0) return false;
    const overdue = t - (e.updatedAt + periodMs);
    // `updatedAt` is the upstream's clock: one running ahead must not freeze the copy.
    if (overdue < 0) return age < periodMs;
    return age < (overdue < lateMs ? recheckMs : ttlMs);
  };

  async function fetchUpstream(waitUntil?: WaitUntil): Promise<CachedEntry | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const t0 = hostNow();
      const res = await doFetch(upstreamUrl, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const raw: unknown = await res.json();
      if (useUpstreamDate) {
        const date = Date.parse(res.headers.get('date') ?? '');
        // Date has 1 s resolution: take the middle of its second, against the request midpoint.
        if (Number.isFinite(date)) clockOffset = date + 500 - (t0 + hostNow()) / 2;
      }
      const body = slimUpstream(raw);
      if (!body) return null;
      try {
        opts.onUpstream?.(body, waitUntil);
      } catch {
        /* the vehicles response never depends on the line memory */
      }
      return { body: JSON.stringify(body), fetchedAt: now(), updatedAt: body.updatedAt };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function refresh(waitUntil?: WaitUntil): Promise<CachedEntry | null> {
    const e = await fetchUpstream(waitUntil);
    if (e) {
      memory = e;
      if (store) {
        const p = store.put(e).catch(() => undefined);
        waitUntil?.(p);
      }
    }
    return e;
  }

  const json = (body: string, status: number, extra: Record<string, string> = {}) =>
    new Response(body, {
      status,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...extra,
      },
    });

  return async (req, waitUntil) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json('{"error":"method not allowed"}', 405, { Allow: 'GET, HEAD, OPTIONS' });
    }
    const subset = parseSubset(new URL(req.url).searchParams);
    if (subset === 'bad') return json('{"error":"bad subset"}', 400);
    let entry = memory;
    if (store && (!entry || !isFresh(entry, now()))) {
      // Another isolate may have refreshed the shared copy already.
      const shared = await store.get().catch(() => null);
      if (shared && (!entry || shared.fetchedAt > entry.fetchedAt)) entry = memory = shared;
    }
    let stale = false;
    let source = 'hit';
    if (!entry || !isFresh(entry, now())) {
      const fresh = await refresh(waitUntil);
      if (fresh) {
        entry = fresh;
        source = 'miss';
      } else if (entry) {
        stale = true;
        source = 'stale';
      } else {
        return json('{"error":"upstream unavailable"}', 502);
      }
    }
    const stored = subset ? compactJson(filterBody(parsedBody(entry), subset)) : entry.body;
    const etag = `"${fnv1a(stored)}${stale ? '-s' : ''}"`;
    const headers = {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Cache': source,
      ETag: etag,
    };
    if (matchesEtag(req.headers.get('if-none-match'), etag))
      return new Response(null, { status: 304, headers });
    const body = req.method === 'HEAD' ? null : stampBody(stored, now(), stale);
    return new Response(body, { status: 200, headers });
  };
}
