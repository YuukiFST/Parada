import { afterEach, describe, expect, it, vi } from 'vitest';
import networkRaw from '../../public/data/network.json?raw';
import schedulesRaw from '../../public/data/schedules.json?raw';
import fixtureRoute from '../../fixtures/gtfs/mapamtu/route-40697-007.json';
import { MAP_BOUNDS } from '../core/config';
import { haversineM } from '../core/geo';
import {
  cumulativeM,
  decodeNetwork,
  decodeSchedules,
  projectStops,
  type EncodedNetwork,
  type EncodedSchedules,
} from './codec';

const enc = JSON.parse(networkRaw) as EncodedNetwork;
const net = decodeNetwork(enc);

describe('decodeNetwork on the generated network.json', () => {
  // Wall clock: only in the perf ratchet (PARADA_TIMING=1), on an idle machine; the parallel unit run
  // measured 32–50 ms against 17 ms alone (docs/design/review/r3-fechamento.md, step 4).
  it.runIf(import.meta.env.PARADA_TIMING === '1')('decodes 137 routes in under 50 ms', () => {
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      decodeNetwork(JSON.parse(networkRaw) as EncodedNetwork);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = times[2]!;
    console.info(
      `decode (parse + build): first ${times.join(', ')} ms sorted; median ${median.toFixed(1)} ms`,
    );
    expect(net.lines.length).toBeGreaterThanOrEqual(100);
    expect(median).toBeLessThan(50);
  });

  it('round-trips the encoded data', () => {
    expect(net.builtAt).toBe(enc.b);
    expect(net.stops.map((s) => s.id)).toEqual(enc.s.i);
    expect(net.lines.map((l) => [l.id, l.numero, l.nome])).toEqual(enc.l);
    expect(net.trajetos.map((t) => Number(t.id))).toEqual(enc.t.map((t) => t[0]));
    // Coordinates are quantised to 1e-5°.
    for (const s of net.stops) {
      expect(Math.round(s.lat * 1e5) / 1e5).toBeCloseTo(s.lat, 9);
      expect(Math.round(s.lng * 1e5) / 1e5).toBeCloseTo(s.lng, 9);
    }
    expect(net.lineById.size).toBe(net.lines.length);
    expect(net.stopById.size).toBe(net.stops.length);
    expect(net.trajetoById.size).toBe(net.trajetos.length);
  });

  it('has well-formed trajetos', () => {
    for (const t of net.trajetos) {
      expect(t.stops.length, t.id).toBeGreaterThanOrEqual(2);
      expect(t.shape.length / 2, t.id).toBeGreaterThanOrEqual(2);
      expect(t.cumM.length).toBe(t.shape.length / 2);
      expect(t.cumM[0]).toBe(0);
      expect(t.lengthM).toBe(t.cumM[t.cumM.length - 1]);
      expect(net.lineById.get(t.lineId)?.trajetoIds).toContain(t.id);
      let prev = 0;
      for (const ts of t.stops) {
        const s = net.stopById.get(ts.stopId);
        expect(s, `${t.id} ${ts.stopId}`).toBeDefined();
        expect(s!.trajetoIds).toContain(t.id);
        expect(ts.distM, `${t.id} ${ts.stopId}`).toBeGreaterThanOrEqual(prev);
        expect(ts.distM).toBeLessThanOrEqual(t.lengthM);
        prev = ts.distM;
      }
    }
    for (const l of net.lines) expect(l.trajetoIds.length, l.numero).toBeGreaterThan(0);
  });

  it('keeps coordinates inside MAP_BOUNDS (outliers are reported, not dropped)', () => {
    const [[w, s], [e, n]] = MAP_BOUNDS;
    const inside = (lng: number, lat: number) => lng >= w && lng <= e && lat >= s && lat <= n;
    // Upstream bbox (derived from stops; shapes run up to ~40 m past terminal stops), 0.001° margin.
    const [fw, fs, fe, fn] = net.feed.bbox;
    const M = 1e-3;
    const inFeed = (lng: number, lat: number) =>
      lng >= fw - M && lng <= fe + M && lat >= fs - M && lat <= fn + M;
    const outStops = net.stops.filter((p) => !inside(p.lng, p.lat));
    const outShapes = net.trajetos.filter((t) => {
      for (let i = 0; i < t.shape.length; i += 2)
        if (!inside(t.shape[i]!, t.shape[i + 1]!)) return true;
      return false;
    });
    if (outStops.length || outShapes.length) {
      // Known: MAP_BOUNDS (src/core/config.ts) is smaller than the served network, which reaches
      // north to -15.279 (Ovidio Paulo dos Santos) and east to -55.777. Reported, not dropped.
      console.warn(
        `outside MAP_BOUNDS: ${outStops.length} stops (${outStops
          .slice(0, 8)
          .map((p) => `${p.id} ${p.lat},${p.lng}`)
          .join('; ')} …); ${outShapes.length} trajetos ${outShapes.map((t) => t.id).join(' ')}`,
      );
    }
    // Every point is at least inside the upstream bbox: no stray coordinates.
    for (const p of net.stops) expect(inFeed(p.lng, p.lat), p.id).toBe(true);
    for (const t of net.trajetos) {
      for (let i = 0; i < t.shape.length; i += 2)
        expect(inFeed(t.shape[i]!, t.shape[i + 1]!), t.id).toBe(true);
    }
    // Outliers stay in the data, and only a small fraction is affected.
    expect(outStops.length).toBeLessThan(net.stops.length * 0.05);
  });

  it('matches route 007 pattern 56 from the fixture', () => {
    const p = fixtureRoute.directions[0]!.patterns.find((x) => x.id === 56)!;
    const t = net.trajetoById.get('56')!;
    expect(t.lineId).toBe('40697');
    expect(t.sentido).toBe('ida');
    expect(net.lineById.get('40697')!.numero).toBe('007');
    expect(t.stops[0]!.stopId).toBe(p.stops[0]!.id);
    expect(t.stops.at(-1)!.stopId).toBe(p.stops.at(-1)!.id);
    expect(t.stops.length).toBe(p.stops.length);
    const first = net.stopById.get(p.stops[0]!.id)!;
    expect(haversineM(first.lat, first.lng, p.stops[0]!.lat, p.stops[0]!.lon)).toBeLessThan(1);
    expect(net.trajetoById.get('55')!.sentido).toBe('volta');
  });

  it('places stops near their shapes', () => {
    const offs: { t: string; s: string; m: number }[] = [];
    for (const t of net.trajetos) {
      const ll: number[] = [];
      for (const ts of t.stops) {
        const s = net.stopById.get(ts.stopId)!;
        ll.push(s.lng, s.lat);
      }
      const { offsetM } = projectStops(t.shape, t.cumM, ll);
      offsetM.forEach((m, k) => offs.push({ t: t.id, s: t.stops[k]!.stopId, m }));
    }
    offs.sort((a, b) => b.m - a.m);
    const over50 = offs.filter((o) => o.m > 50).length;
    console.info(
      `stop→shape offset after monotone assignment: p50 ${offs[offs.length >> 1]!.m.toFixed(1)} m, >50 m: ${over50}, worst ${offs
        .slice(0, 5)
        .map((o) => `${o.t}/${o.s} ${o.m.toFixed(0)} m`)
        .join(', ')}`,
    );
    expect(offs[offs.length >> 1]!.m).toBeLessThan(25);
  });
});

describe('projectStops', () => {
  it('keeps distM monotone on a shape that doubles back over itself', () => {
    // Out along a street and back on the same street: 0→1000 m east, then back west.
    const lat = -15.6;
    const dLng = 1000 / (Math.cos((lat * Math.PI) / 180) * 111_195.08);
    const shape = [-56.1, lat, -56.1 + dLng, lat, -56.1, lat + 0.00002];
    const cum = cumulativeM(shape);
    // Stops at 300 m (out), 900 m (out), then 600 m and 200 m on the way back.
    const at = (m: number) => -56.1 + (m / 1000) * dLng;
    const stops = [at(300), lat, at(900), lat, at(600), lat, at(200), lat];
    const { distM } = projectStops(shape, cum, stops);
    expect(distM[0]).toBeCloseTo(300, -1);
    expect(distM[1]).toBeCloseTo(900, -1);
    expect(distM[2]).toBeCloseTo(1400, -1);
    expect(distM[3]).toBeCloseTo(1800, -1);
  });
});

describe('decodeSchedules', () => {
  const sch = decodeSchedules(JSON.parse(schedulesRaw) as EncodedSchedules);
  it('has sorted departures for known trajetos', () => {
    expect(sch.byTrajeto.size).toBeGreaterThan(0);
    for (const [id, rec] of sch.byTrajeto) {
      expect(net.trajetoById.has(id), id).toBe(true);
      for (const day of Object.values(rec)) {
        expect(day.durMin.length).toBe(day.depSecs.length);
        for (let i = 1; i < day.depSecs.length; i++)
          expect(day.depSecs[i]!).toBeGreaterThanOrEqual(day.depSecs[i - 1]!);
      }
    }
    const t56 = sch.byTrajeto.get('56')!;
    expect(t56.util.depSecs.length).toBeGreaterThan(10);
  });
});

describe('loadNetwork', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('shares one in-flight request and can retry after a failure', async () => {
    const { loadNetwork } = await import('./index');
    let calls = 0;
    const fetchMock = vi.fn(async (url: string) => {
      calls++;
      // Versioned by content in a build (vite.config.ts → VITE_DATA_VERSION).
      expect(url).toMatch(/data\/network\.json(?:\?v=[0-9a-f]+)?$/);
      if (calls === 1) return new Response('nope', { status: 503 });
      return new Response(networkRaw, { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.allSettled([loadNetwork(), loadNetwork()]);
    expect(a.status).toBe('rejected');
    expect(b.status).toBe('rejected');
    expect(calls).toBe(1);
    const [c, d] = await Promise.all([loadNetwork(), loadNetwork()]);
    expect(calls).toBe(2);
    expect(c).toBe(d);
    expect(c.trajetos.length).toBe(net.trajetos.length);
  });
});

describe('trip-minute table (pace prior source)', () => {
  it('matches the medians of schedules.json for every trajeto and day type', () => {
    const sch = decodeSchedules(JSON.parse(schedulesRaw) as EncodedSchedules);
    expect(net.tripMinByTrajeto.size).toBe(net.trajetos.length);
    for (const [id, rec] of sch.byTrajeto) {
      const m = net.tripMinByTrajeto.get(id)!;
      for (const dt of ['util', 'sabado', 'domingo'] as const) {
        const durs = rec[dt].durMin.filter((x) => x > 0).sort((a, b) => a - b);
        expect(m[dt]).toBe(durs.length ? durs[durs.length >> 1] : undefined);
      }
    }
  });
  it('decodes an older file without the table to an empty map', () => {
    const old: EncodedNetwork = { ...enc };
    delete old.m;
    expect(decodeNetwork(old).tripMinByTrajeto.size).toBe(0);
  });
});
