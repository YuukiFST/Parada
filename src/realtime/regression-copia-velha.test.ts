/**
 * Regression (2026-12-06): the proxy believed the source refreshed every 30 s. It refreshes every
 * 16 s, so a rider asking just after a refresh got the copy from before it for up to 10 s more.
 */
import { expect, it } from 'vitest';
import { createVehiclesHandler } from './proxy';

it('a request just after the source refreshed never gets the previous copy', async () => {
  const start = Date.parse('2026-12-06T12:00:00Z');
  const period = 16_000;
  let t = start;
  let fetches = 0;
  const updatedAt = () => start + Math.floor((t - start) / period) * period;
  const handler = createVehiclesHandler({
    fetch: (async () => {
      fetches++;
      return Response.json({
        updatedAt: new Date(updatedAt()).toISOString(),
        vehicles: [{ id: 'a', lat: -15.6, lon: -56.1, ts: updatedAt() / 1000 }],
      });
    }) as unknown as typeof fetch,
    now: () => t,
    store: null,
  });
  let late = 0;
  // Riders asking every half second for ten minutes.
  for (; t < start + 600_000; t += 500) {
    const body = (await (
      await handler(new Request('https://parada.example/api/vehicles'))
    ).json()) as {
      updatedAt: number;
    };
    if (body.updatedAt < updatedAt() && t - updatedAt() >= 2000) late++;
  }
  expect(late).toBe(0);
  // No more than the source's own pace and one early check each.
  expect(fetches).toBeLessThanOrEqual(2 * Math.ceil(600_000 / period));
});
