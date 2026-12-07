/**
 * Cloudflare Pages Function: GET /api/ritmo?linhas=<id>,<id>
 * How long the last buses took on each road stretch of those lines in the past half hour
 * (`PaceAnswer`, src/realtime/ritmo.ts), computed by the collector Worker (coletor/) and read from
 * the D1 database both share. Without the database, or with an old pace, it answers
 * `{"ritmo":null,"motivo":…}`: never an old number.
 *
 * The body carries no clock, so the ETag changes only when the pace of these lines does, and a 304
 * means "still so now".
 */
import { CORS_HEADERS, matchesEtag } from '../../src/realtime/proxy.ts';
import type { NoPaceReason, PaceAnswer, PaceBody } from '../../src/realtime/ritmo.ts';
import { fnv1a, parseSubset } from '../../src/realtime/subset.ts';

// Minimal hand-written D1 types (no @cloudflare/workers-types dependency).
interface D1 {
  prepare(sql: string): { all(): Promise<{ results: Record<string, unknown>[] }> };
}
interface PagesContext {
  request: Request;
  env: { BANCO?: D1 };
}

/** Table `textos`, rows 1 and 2 (coletor/banco.ts). */
interface Published {
  v: string;
  /** Epoch seconds of the last positions in it. */
  ate: number;
  /** [stretch number, traversals, median seconds] */
  trechos: [number, number, number][];
}
/** What the numbers mean, written once per network. */
interface Names {
  v: string;
  /** [stretch id, line ids separated by spaces] */
  trechos: [string, string][];
  linhas: PaceBody['linhas'];
}

const WINDOW_MIN = 30;
const MAX_AGE_MS = 5 * 60_000;
/** An isolate reads the database at most this often. */
const REREAD_MS = 30_000;

type Loaded = { pace: Published; names: Names } | NoPaceReason;
let loaded: { at: number; value: Promise<Loaded> } | null = null;
let names: Names | null = null;

// SAFETY: only the collector writes these rows. Verified by: scripts/coletor/conferir.mjs
async function readRow<T>(db: D1, key: 1 | 2): Promise<T | null> {
  const { results } = await db.prepare(`SELECT texto FROM textos WHERE chave = ${key}`).all();
  const text = results[0]?.texto;
  return typeof text === 'string' ? (JSON.parse(text) as T) : null;
}

async function load(db: D1): Promise<Loaded> {
  const pace = await readRow<Published>(db, 1);
  if (pace && names?.v !== pace.v) names = await readRow<Names>(db, 2);
  return pace && names?.v === pace.v ? { pace, names } : 'sem-dados';
}

function select({ pace, names }: Exclude<Loaded, string>, lines: readonly string[]): PaceBody {
  const asked = new Set(lines);
  const body: PaceBody = { v: pace.v, janelaMin: WINDOW_MIN, trechos: {}, linhas: {} };
  for (const [stretch, n, median] of pace.trechos) {
    const [id, ofLines] = names.trechos[stretch]!;
    if (ofLines.split(' ').some((l) => asked.has(l))) body.trechos[id] = [n, median];
  }
  for (const line of asked) {
    const own = Object.entries(names.linhas[line] ?? {}).filter(
      ([pair, id]) => pair in body.trechos || (id !== null && id in body.trechos),
    );
    if (own.length) body.linhas[line] = Object.fromEntries(own);
  }
  return body;
}

async function answer(
  db: D1 | undefined,
  lines: readonly string[],
  now: number,
): Promise<PaceAnswer> {
  if (!db) return { ritmo: null, motivo: 'sem-banco' };
  if (!loaded || now - loaded.at > REREAD_MS) loaded = { at: now, value: load(db) };
  try {
    const value = await loaded.value;
    if (typeof value === 'string') return { ritmo: null, motivo: value };
    if (now - value.pace.ate * 1000 > MAX_AGE_MS) return { ritmo: null, motivo: 'atrasado' };
    return { ritmo: select(value, lines) };
  } catch (e) {
    console.error(JSON.stringify({ rota: '/api/ritmo', erro: String(e) }));
    names = null;
    return { ritmo: null, motivo: 'erro' };
  }
}

export const onRequest = async ({ request, env }: PagesContext): Promise<Response> => {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  const headers = { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' };
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response('{"error":"method not allowed"}', {
      status: 405,
      headers: { ...headers, 'Cache-Control': 'no-store', Allow: 'GET, HEAD, OPTIONS' },
    });
  const subset = parseSubset(new URL(request.url).searchParams);
  if (subset === null || subset === 'bad' || subset.lines.length === 0)
    return new Response('{"error":"bad linhas"}', {
      status: 400,
      headers: { ...headers, 'Cache-Control': 'no-store' },
    });
  const body = JSON.stringify(await answer(env.BANCO, subset.lines, Date.now()));
  const etag = `"${fnv1a(body)}"`;
  const cached = { ...headers, 'Cache-Control': 'public, max-age=60', ETag: etag };
  if (matchesEtag(request.headers.get('if-none-match'), etag))
    return new Response(null, { status: 304, headers: cached });
  return new Response(request.method === 'HEAD' ? null : body, { headers: cached });
};
