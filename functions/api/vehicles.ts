/**
 * Cloudflare Pages Function: GET /api/vehicles
 * Slimmed, briefly cached copy of https://mapamtu.hopto.org/api/vehicles with CORS.
 * Logic lives in src/realtime/proxy.ts (shared with the Vite dev server); this file only wires the
 * Workers Cache API in as the cross-isolate store.
 */
import {
  createVehiclesHandler,
  type CachedEntry,
  type EntryStore,
} from '../../src/realtime/proxy.ts';
import { createEdgeMemory, workersCache as memoryCache } from '../../src/realtime/memoria.ts';

// Minimal hand-written Workers types (no @cloudflare/workers-types dependency).
interface WorkersCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}
interface PagesContext {
  request: Request;
  waitUntil(p: Promise<unknown>): void;
}

const CACHE_KEY = 'https://parada-cache.internal/api/vehicles/v1';

function workersCache(): WorkersCache | null {
  const c = (globalThis as { caches?: { default?: WorkersCache } }).caches;
  return c?.default ?? null;
}

const cacheStore: EntryStore = {
  async get() {
    const cache = workersCache();
    if (!cache) return null;
    try {
      const res = await cache.match(CACHE_KEY);
      if (!res) return null;
      const fetchedAt = Number(res.headers.get('x-fetched-at'));
      const updatedAt = Number(res.headers.get('x-updated-at'));
      if (!Number.isFinite(fetchedAt) || !Number.isFinite(updatedAt)) return null;
      return { body: await res.text(), fetchedAt, updatedAt } satisfies CachedEntry;
    } catch {
      return null;
    }
  },
  async put(e) {
    const cache = workersCache();
    if (!cache) return;
    await cache.put(
      CACHE_KEY,
      new Response(e.body, {
        headers: {
          'Content-Type': 'application/json',
          // Kept for a day as the last good copy; freshness is decided from x-fetched-at.
          'Cache-Control': 'public, max-age=86400',
          'x-fetched-at': String(e.fetchedAt),
          'x-updated-at': String(e.updatedAt),
        },
      }),
    );
  },
};

let waitUntil: ((p: Promise<unknown>) => void) | null = null;

// Last reported line per bus, learnt from each upstream refresh and kept in the Workers Cache
// for GET /api/memoria (functions/api/memoria.ts). Nothing is added to the vehicles response.
const memory = createEdgeMemory({ cache: memoryCache, waitUntil: (p) => waitUntil?.(p) });

// Module scope: the in-memory copy and in-flight dedupe are shared by requests in one isolate.
const handler = createVehiclesHandler({
  store: cacheStore,
  waitUntil: (p) => waitUntil?.(p),
  onUpstream: (body) => memory.observe(body),
});

export const onRequest = (ctx: PagesContext): Promise<Response> => {
  waitUntil = (p) => ctx.waitUntil(p);
  return handler(ctx.request);
};
