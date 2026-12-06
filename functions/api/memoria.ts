/**
 * Cloudflare Pages Function: GET /api/memoria
 * The last line the feed reported for each bus (src/realtime/memoria.ts), read from the Workers
 * Cache copy that /api/vehicles keeps up to date. Clients fetch it once per session; the engine
 * uses it as a prior for buses that come without a line.
 */
import {
  createEdgeMemory,
  createMemoriaHandler,
  workersCache,
} from '../../src/realtime/memoria.ts';

interface PagesContext {
  request: Request;
  waitUntil(p: Promise<unknown>): void;
}

// Read-only here: the table is filled by functions/api/vehicles.ts and shared through the cache.
// A fresh copy is read at most once a minute per isolate.
let edge = createEdgeMemory({ cache: workersCache });
let loadedAt = 0;
const handler = createMemoriaHandler(() => {
  const now = Date.now();
  if (now - loadedAt > 60_000) {
    edge = createEdgeMemory({ cache: workersCache });
    loadedAt = now;
  }
  return edge.body();
});

export const onRequest = (ctx: PagesContext): Promise<Response> => handler(ctx.request);
