/**
 * Regression (2026-12-05, Cloudflare readiness): Cloudflare turns a strong ETag into a weak one
 * (`W/"…"`) when it compresses the response, and the app echoes whatever ETag it received. The
 * proxy compared `If-None-Match` strictly, so behind Cloudflare no poll would ever get a 304 and
 * every unchanged subset would be downloaded again.
 */
import { expect, it } from 'vitest';
import raw1 from '../../fixtures/gtfs/mapamtu/vehicles-1.json?raw';
import { createVehiclesHandler } from './proxy';

it('a weak If-None-Match of the current subset gets a 304 with no body', async () => {
  const t = Date.parse('2026-12-05T15:53:45Z');
  const handler = createVehiclesHandler({
    fetch: (async () => new Response(raw1)) as unknown as typeof fetch,
    now: () => t,
    store: null,
  });
  const url = 'https://parada.example/api/vehicles?linhas=40761';
  const first = await handler(new Request(url));
  const etag = first.headers.get('etag');
  expect(first.status).toBe(200);
  expect(etag).toMatch(/^"/);

  const weak = await handler(new Request(url, { headers: { 'If-None-Match': `W/${etag!}` } }));
  expect(weak.status).toBe(304);
  expect(await weak.text()).toBe('');
});
