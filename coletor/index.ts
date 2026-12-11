/**
 * Entry of the collector Worker (wrangler.jsonc). The cron only calls a Durable Object, which does
 * the minute's work: the free plan stops a cron that passes its CPU limit of 10 ms, while the
 * object's is 30 s per call (README.md, "CPU"). Global scope builds the network once per isolate.
 */
import { UPSTREAM_URL } from '../src/realtime/proxy';
import type { D1 } from './banco';
import { collect, status, type CollectorDeps } from './coletar';
import { unpackRoads, type PackedRoads } from './rede';
import packed from './.cache/rede.json';

// Minimal hand-written Workers types (no @cloudflare/workers-types dependency).
interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown, options: { locationHint: 'enam' }): { fetch(url: string): Promise<Response> };
}
interface Env {
  BANCO: D1;
  COLETA: DurableObjectNamespace;
  /** Another source, for local tests. */
  FONTE?: string;
}

// SAFETY: scripts/coletor/rede.mjs writes this file with `packRoads`.
const roads = unpackRoads(packed as unknown as PackedRoads);

const depsOf = (env: Env): CollectorDeps => ({
  db: env.BANCO,
  roads,
  source: env.FONTE ?? UPSTREAM_URL,
  fetch: (input, init) => fetch(input, init),
  now: Date.now,
});

/** Runs one minute per call. Keeps nothing itself: all the state is in D1. */
export class Coleta {
  private readonly env: Env;

  constructor(_state: unknown, env: Env) {
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const scheduledMs = Number(new URL(request.url).searchParams.get('em'));
    return Response.json(await collect(depsOf(this.env), scheduledMs));
  }
}

export default {
  async scheduled(event: { scheduledTime: number }, env: Env): Promise<void> {
    // In the database's region (README.md, step 1).
    const coleta = env.COLETA.get(env.COLETA.idFromName('coleta'), { locationHint: 'enam' });
    const res = await coleta.fetch(`https://coleta/?em=${event.scheduledTime}`);
    console.log(await res.text());
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'GET' || new URL(request.url).pathname !== '/')
      return new Response('Not found', { status: 404 });
    return Response.json(await status(depsOf(env)), { headers: { 'Cache-Control': 'no-store' } });
  },
};
