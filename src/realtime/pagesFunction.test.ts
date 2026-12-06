import { afterEach, describe, expect, it, vi } from 'vitest';
import raw1 from '../../fixtures/gtfs/mapamtu/vehicles-1.json?raw';
// Lives here, not beside the Function: every file under functions/ becomes a Pages route and is
// bundled by Cloudflare, which cannot resolve vitest or a ?raw import.
import { onRequest } from '../../functions/api/vehicles';

describe('Pages Function /api/vehicles', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('serves the slim payload from upstream without a Workers cache', async () => {
    const upstream = vi.fn(
      async () => new Response(raw1, { headers: { 'Content-Type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', upstream);
    const waits: Promise<unknown>[] = [];
    const res = await onRequest({
      request: new Request('https://parada.example/api/vehicles'),
      waitUntil: (p) => void waits.push(p),
    });
    await Promise.all(waits);
    expect(res.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
    const body = (await res.json()) as { v: unknown[]; updatedAt: number };
    expect(Array.isArray(body.v)).toBe(true);
    expect(body.v.length).toBeGreaterThan(250);
    expect(Number.isFinite(body.updatedAt)).toBe(true);
  });
});
