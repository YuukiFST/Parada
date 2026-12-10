/**
 * Cloudflare Pages Function: GET /api/memoria
 * The last line the feed reported for each bus (src/realtime/memoria.ts): the Workers Cache copy
 * that /api/vehicles keeps up to date, joined with the table the collector Worker (coletor/) writes
 * to D1 every minute. Without the database or its table, the cache copy alone.
 */
import {
  createEdgeMemory,
  createMemoriaHandler,
  withCollected,
  workersCache,
  type CollectedMemory,
} from '../../src/realtime/memoria.ts';

// Minimal hand-written D1 types (no @cloudflare/workers-types dependency).
interface D1 {
  prepare(sql: string): { all(): Promise<{ results: Record<string, unknown>[] }> };
}
interface PagesContext {
  request: Request;
  env: { BANCO?: D1 };
}

/** An isolate reads the cache and the database at most this often. */
const REREAD_MS = 60_000;

/** Row 5 of `textos` (coletor/banco.ts); null when there is no database, table or row to read. */
async function readCollected(db: D1 | undefined): Promise<CollectedMemory | null> {
  if (!db) return null;
  try {
    const { results } = await db.prepare('SELECT texto FROM textos WHERE chave = 5').all();
    const text = results[0]?.texto;
    // SAFETY: only the collector writes the row.
    return typeof text === 'string' ? (JSON.parse(text) as CollectedMemory) : null;
  } catch (e) {
    console.error(JSON.stringify({ rota: '/api/memoria', erro: String(e) }));
    return null;
  }
}

// Read-only here: the cache table is filled by functions/api/vehicles.ts.
let edge = createEdgeMemory({ cache: workersCache });
let collected: Promise<CollectedMemory | null> = Promise.resolve(null);
let loadedAt = 0;

async function body(db: D1 | undefined): Promise<string> {
  const now = Date.now();
  if (now - loadedAt > REREAD_MS) {
    loadedAt = now;
    edge = createEdgeMemory({ cache: workersCache });
    collected = readCollected(db);
  }
  const [text, table] = await Promise.all([edge.body(), collected]);
  return table ? withCollected(text, table, now) : text;
}

export const onRequest = ({ request, env }: PagesContext): Promise<Response> =>
  createMemoriaHandler(() => body(env.BANCO))(request);
