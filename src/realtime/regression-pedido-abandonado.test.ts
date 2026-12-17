/**
 * Regression (2026-12-17): production answered 500 (Cloudflare error 1101) while the source was up.
 * Requests awaited the fetch another request had started; when that rider left, the Worker dropped
 * the fetch without settling it, and every later request there waited for it forever.
 */
import { expect, it } from 'vitest';
import { createVehiclesHandler } from './proxy';

it('a request whose fetch died with its rider never blocks the next riders', async () => {
  let fetches = 0;
  const handler = createVehiclesHandler({
    fetch: (() =>
      ++fetches === 1
        ? new Promise<Response>(() => undefined) // dropped with its request: never settles
        : Promise.resolve(
            Response.json({
              updatedAt: new Date().toISOString(),
              vehicles: [{ id: 'a', lat: -15.6, lon: -56.1, ts: Date.now() / 1000 }],
            }),
          )) as unknown as typeof fetch,
  });
  const ask = () => handler(new Request('https://parada.example/api/vehicles?todos=1'));
  void ask();
  const res = await Promise.race([
    ask(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
  ]);
  expect(res?.status).toBe(200);
});
