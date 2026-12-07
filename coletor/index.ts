/** Entry of the collector Worker (wrangler.jsonc). Global scope builds the network once per isolate. */
import { UPSTREAM_URL } from '../src/realtime/proxy';
import { warmUp } from './aquecer';
import type { D1 } from './banco';
import { collect, status, type CollectorDeps } from './coletar';
import { unpackRoads, type PackedRoads } from './rede';
import packed from './.cache/rede.json';

interface Env {
  BANCO: D1;
  /** Another source, for local tests. */
  FONTE?: string;
}

// SAFETY: scripts/coletor/rede.mjs writes this file with `packRoads`.
const roads = unpackRoads(packed as unknown as PackedRoads);
warmUp(roads);

const depsOf = (env: Env): CollectorDeps => ({
  db: env.BANCO,
  roads,
  source: env.FONTE ?? UPSTREAM_URL,
  fetch: (input, init) => fetch(input, init),
  now: Date.now,
});

export default {
  async scheduled(event: { scheduledTime: number }, env: Env): Promise<void> {
    console.log(JSON.stringify(await collect(depsOf(env), event.scheduledTime)));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'GET' || new URL(request.url).pathname !== '/')
      return new Response('Not found', { status: 404 });
    return Response.json(await status(depsOf(env)), { headers: { 'Cache-Control': 'no-store' } });
  },
};
