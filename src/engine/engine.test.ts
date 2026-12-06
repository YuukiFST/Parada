import { describe, expect, it } from 'vitest';
import type { Trajeto, VehicleFix } from '../core/types';
import { haversineM } from '../core/geo';
import { createEngine } from './index';
import { buildSimNetwork, canonicalShapes, latLngAt } from './sim';
import { NOISE_TOL_M, STALE_AFTER_S } from './params';

const net = buildSimNetwork(canonicalShapes());
const reta = net.trajetoById.get('reta')!;
const T0 = 1_700_000_000_000;

function fix(
  t: Trajeto | null,
  distM: number,
  tSec: number,
  o: Partial<VehicleFix> = {},
): VehicleFix {
  const [lat, lng, brg] = t ? latLngAt(t, distM) : [-15.7, -56.0, 0];
  return {
    id: 'bus',
    prefixo: '1234',
    lat,
    lng,
    headingDeg: brg,
    speedKmh: 36,
    transmittedAt: T0 + tSec * 1000,
    receivedAt: T0 + tSec * 1000 + 5000,
    lineId: t?.lineId ?? null,
    lineNumber: null,
    trajetoId: t?.id ?? null,
    sentido: null,
    progressPct: null,
    passengers: 12,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
    ...o,
  };
}

const distOf = (e: ReturnType<typeof createEngine>, now: number): number =>
  e.view('bus', now)!.match!.distM;

describe('engine prediction', () => {
  it('advances a moving bus from its last fix and returns raw GPS when unmatched', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1100, 10)]);
    const v = e.view('bus', T0 + 20_000)!;
    expect(v.match!.distM).toBeGreaterThan(1150);
    expect(v.ageSec).toBe(10);
    const u = createEngine(net);
    const raw = fix(null, 0, 0, { headingDeg: 123 });
    u.ingest([raw]);
    const uv = u.view('bus', T0 + 1000)!;
    expect(uv.match).toBeNull();
    expect([uv.lat, uv.lng, uv.bearingDeg]).toEqual([raw.lat, raw.lng, 123]);
  });

  it('keeps a bus with ignition off in place and flags stale fixes', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 0, { ignition: false, speedKmh: 0 })]);
    expect(distOf(e, T0 + 60_000)).toBeCloseTo(1000, 0);
    expect(e.view('bus', T0 + (STALE_AFTER_S + 1) * 1000)!.stale).toBe(true);
    expect(e.view('bus', T0 + 10_000)!.stale).toBe(false);
  });

  it('stops a silent bus after the prediction horizon', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 500, 0), fix(reta, 600, 10)]);
    const a = distOf(e, T0 + 200_000);
    const b = distOf(e, T0 + 400_000);
    expect(b).toBe(a);
  });

  it('holds the marker for a backward correction within the noise tolerance', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1100, 10)]);
    const shownBefore = distOf(e, T0 + 15_000 + 5000 - 1);
    // New fix lands slightly behind the displayed position, received at T0+20 s.
    const behind = shownBefore - NOISE_TOL_M / 2 - 5 * 10; // compensate own-speed advance
    e.ingest([fix(reta, behind, 15)]);
    let last = shownBefore;
    for (let t = 20_000; t <= 23_000; t += 100) {
      const d = distOf(e, T0 + t);
      expect(d).toBeGreaterThanOrEqual(last - 1e-9);
      last = d;
    }
  });

  it('converges smoothly to a forward correction in about one second', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 10, { speedKmh: 0 })]);
    const before = distOf(e, T0 + 15_000 - 1);
    e.ingest([fix(reta, 1150, 12, { speedKmh: 0 })]); // received at T0+17 s
    const at0 = distOf(e, T0 + 17_000);
    const mid = distOf(e, T0 + 17_500);
    const end = distOf(e, T0 + 18_100);
    expect(at0).toBeCloseTo(before, 0);
    expect(mid).toBeGreaterThan(at0);
    expect(mid).toBeLessThan(end);
    expect(end).toBeCloseTo(1150, 0);
  });

  it('jumps instead of animating beyond the teleport threshold', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 500, 0, { speedKmh: 0 })]);
    distOf(e, T0 + 4000);
    e.ingest([fix(reta, 3000, 10, { speedKmh: 0 })]);
    expect(distOf(e, T0 + 15_000)).toBeCloseTo(3000, 0);
  });

  it('ingestSnapshot keeps history of persisting ids and drops the rest; remove drops', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1000, 0, { id: 'other' })]);
    e.ingestSnapshot([fix(reta, 1100, 10)]);
    expect(e.view('other', T0)).toBeNull();
    expect(e.views(T0 + 10_000)).toHaveLength(1);
    // History kept: a stale out-of-order fix is ignored.
    e.ingest([fix(reta, 900, 5)]);
    expect(e.fixMatch('bus')!.distM).toBeCloseTo(1100, 0);
    e.remove(['bus']);
    expect(e.views(T0)).toHaveLength(0);
  });

  it('reuses the views array and view objects', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 0)]);
    const a = e.views(T0 + 1000);
    const b = e.views(T0 + 2000);
    expect(a).toBe(b);
    expect(a[0]).toBe(b[0]);
  });
});

describe('engine arrivals', () => {
  const stopA = reta.stops[5]!; // 2050 m
  const stopB = reta.stops[8]!; // 3190 m

  it('lists vehicles that have not passed the stop, sorted by ETA', () => {
    const e = createEngine(net);
    e.ingest([
      fix(reta, 1000, 0, { id: 'far' }),
      fix(reta, 1800, 0, { id: 'near', etaByStopSec: { [stopA.stopId]: 60 } }),
      fix(reta, 2600, 0, { id: 'passed' }),
    ]);
    const arr = e.arrivals(stopA.stopId, T0 + 1000);
    expect(arr.map((a) => a.vehicleId)).toEqual(['near', 'far']);
    expect(arr[0]!.source).toBe('operadora'); // nothing learned yet
    expect(arr[1]!.source).toBe('modelo');
    expect(arr[1]!.distM).toBeGreaterThan(1000);
    expect(arr[0]!.lineNumber).toBe(net.lineById.get(reta.lineId)!.numero);
    expect(e.arrivals(stopB.stopId, T0 + 1000)).toHaveLength(3);
    expect(e.arrivals('unknown', T0)).toEqual([]);
  });

  it('learns segment speeds and blends with the operator; model round-trips through JSON', () => {
    const e = createEngine(net);
    // A bus crossing the trajeto at 10 m/s, one fix every 10 s.
    for (let s = 0; s <= 380; s += 10) e.ingest([fix(reta, 100 + s * 10, s, { id: 'learner' })]);
    const now = T0 + 1000;
    e.ingest([fix(reta, 1050, 0, { id: 'b', etaByStopSec: { [stopA.stopId]: 300 } })]);
    const a = e.arrivals(stopA.stopId, now).find((x) => x.vehicleId === 'b')!;
    expect(a.source).toBe('combinado');
    // ~1000 m at learned 10 m/s ≈ 100 s, pulled a little toward the operator's 300 s.
    expect(a.etaSec).toBeGreaterThan(90);
    expect(a.etaSec).toBeLessThan(200);

    const json = e.exportModel();
    const fresh = createEngine(net);
    fresh.importModel(json);
    fresh.importModel('not json');
    fresh.ingest([fix(reta, 1050, 0, { id: 'b' })]);
    const b = fresh.arrivals(stopA.stopId, now)[0]!;
    const c = e.arrivals(stopA.stopId, now).find((x) => x.vehicleId === 'b')!;
    expect(b.source).toBe('modelo');
    expect(Math.abs(b.etaSec - c.etaSec)).toBeLessThan(80);
    expect(b.etaSec).toBeLessThan(140);
  });

  it('confidence falls with fix age', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 0)]);
    const fresh = e.arrivals(stopB.stopId, T0 + 5000)[0]!;
    const old = e.arrivals(stopB.stopId, T0 + 400_000)[0]!;
    expect(fresh.confidence).not.toBe('baixa');
    expect(old.confidence).toBe('baixa');
    expect(haversineM(0, 0, 0, 0)).toBe(0);
  });
});
