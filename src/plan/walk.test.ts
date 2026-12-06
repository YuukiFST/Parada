import { afterEach, describe, expect, it, vi } from 'vitest';
import { haversineM } from '../core/geo';
import {
  decodePolyline,
  DETOUR_FACTOR,
  estimateWalk,
  resetWalkState,
  walkPath,
  WALK_SPEED_MPS,
  type WalkOptions,
} from './walk';

// Real pair: stop Av. Brasília, 204 → Shopping Três Américas (122 m straight).
const STOP = { lat: -15.61127, lng: -56.07296 };
const MALL = { lat: -15.61203, lng: -56.07378 };
// OSRM foot answer for that pair, routing.openstreetmap.de, 2026-12-05 (fields Parada reads).
const OSRM_OK = {
  code: 'Ok',
  routes: [{ distance: 129.9, geometry: 'hah~AbwfuIl@x@`@h@BDJIFHD@h@v@' }],
  waypoints: [
    { distance: 2.7, location: [-56.072976, -15.611251] },
    { distance: 3.5, location: [-56.0738, -15.612005] },
  ],
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

/** Options with an injected fetch and a clock that never makes a test wait. */
function online(
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>,
  extra: WalkOptions = {},
): WalkOptions {
  return {
    online: true,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => 0,
    sleep: () => Promise.resolve(),
    ...extra,
  };
}

afterEach(() => resetWalkState());

describe('estimateWalk', () => {
  it('is the straight line times the detour factor at the default speed', () => {
    const e = estimateWalk(STOP, MALL);
    expect(e.source).toBe('estimativa');
    const straight = haversineM(STOP.lat, STOP.lng, MALL.lat, MALL.lng);
    expect(straight).toBeCloseTo(121.6, 0);
    expect(e.distanceM).toBe(Math.round(straight * DETOUR_FACTOR));
    expect(e.durationS).toBe(Math.round(e.distanceM / WALK_SPEED_MPS));
    expect(e.geometry).toEqual([
      [STOP.lng, STOP.lat],
      [MALL.lng, MALL.lat],
    ]);
  });
});

describe('walkPath', () => {
  it('never calls the router unless the UI allows it', async () => {
    const fetchImpl = vi.fn();
    const out = await walkPath(STOP, MALL, { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(out.source).toBe('estimativa');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns the route, joined to the real endpoints, with snap legs counted', async () => {
    const fetchImpl = vi.fn<(url: string) => Promise<Response>>(() => json(OSRM_OK));
    const out = await walkPath(STOP, MALL, online(fetchImpl, { speedMps: 1 }));
    expect(out.source).toBe('rota');
    expect(out.distanceM).toBe(Math.round(129.9 + 2.7 + 3.5));
    expect(out.durationS).toBe(out.distanceM);
    expect(out.geometry[0]).toEqual([STOP.lng, STOP.lat]);
    expect(out.geometry.at(-1)).toEqual([MALL.lng, MALL.lat]);
    expect(out.geometry.length).toBe(2 + decodePolyline(OSRM_OK.routes[0]!.geometry).length);
    const url = new URL(fetchImpl.mock.calls[0]![0]);
    expect(url.pathname.endsWith('/-56.07296,-15.61127;-56.07378,-15.61203')).toBe(true);
  });

  it.each([
    ['an HTTP error', () => json({}, 429)],
    ['a NoRoute answer', () => json({ code: 'NoRoute', routes: [] })],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('falls back to the estimate on %s', async (_label, impl) => {
    const out = await walkPath(STOP, MALL, online(impl));
    expect(out).toEqual(estimateWalk(STOP, MALL));
  });

  it('falls back to the estimate when the router is slower than the timeout', async () => {
    const hang = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      });
    const t0 = performance.now();
    const out = await walkPath(STOP, MALL, online(hang, { timeoutMs: 40 }));
    expect(out.source).toBe('estimativa');
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it('reuses a route for the same leg without a second request', async () => {
    const fetchImpl = vi.fn<(url: string) => Promise<Response>>(() => json(OSRM_OK));
    await walkPath(STOP, MALL, online(fetchImpl));
    const again = await walkPath(STOP, MALL, online(fetchImpl, { speedMps: 1 }));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(again.durationS).toBe(again.distanceM);
  });

  it('spaces requests at least one second apart (FOSSGIS terms)', async () => {
    const fetchImpl = vi.fn<(url: string) => Promise<Response>>(() => json(OSRM_OK));
    const sleep = vi.fn(() => Promise.resolve());
    const opts = online(fetchImpl, { sleep, now: () => 5000 });
    await walkPath(STOP, MALL, opts);
    await walkPath(MALL, STOP, opts);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it('rethrows when the caller aborts', async () => {
    const ctrl = new AbortController();
    const hang = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      });
    const p = walkPath(STOP, MALL, online(hang, { signal: ctrl.signal }));
    ctrl.abort(new Error('closed'));
    await expect(p).rejects.toThrow('closed');
  });
});

describe('decodePolyline', () => {
  it('decodes the reference example from the polyline algorithm docs', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
  });
});
