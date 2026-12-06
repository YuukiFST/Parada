import { describe, expect, it } from 'vitest';
import type { Network, Trajeto, VehicleFix } from '../core/types';
import { createEngine } from './index';
import { buildSimNetwork, canonicalShapes, latLngAt } from './sim';
import { offsetLatLng } from './sim/network';

const T0 = 1_700_000_000_000;
const sim = buildSimNetwork(canonicalShapes());
const reta = sim.trajetoById.get('reta')!;
const vaiVolta = sim.trajetoById.get('vai-volta')!;

/** One line whose ida and volta run the same 4 km street in opposite directions. */
function sharedStreet(): { net: Network; ida: Trajeto; volta: Trajeto } {
  const net = buildSimNetwork([
    {
      id: 'ida',
      points: [
        [0, 0],
        [4000, 0],
      ],
    },
    {
      id: 'volta',
      points: [
        [4000, 0],
        [0, 0],
      ],
    },
  ]);
  const ida = net.trajetoById.get('ida')!;
  const volta = net.trajetoById.get('volta')!;
  ida.sentido = 'ida';
  volta.sentido = 'volta';
  volta.lineId = ida.lineId;
  net.lines = [{ ...net.lines[0]!, trajetoIds: ['ida', 'volta'] }];
  net.lineById = new Map(net.lines.map((l) => [l.id, l]));
  return { net, ida, volta };
}

function fix(t: Trajeto, distM: number, tSec: number, o: Partial<VehicleFix> = {}): VehicleFix {
  const [lat, lng, brg] = latLngAt(t, distM);
  return {
    id: 'bus',
    prefixo: '1234',
    lat,
    lng,
    headingDeg: brg,
    speedKmh: 30,
    transmittedAt: T0 + tSec * 1000,
    receivedAt: T0 + tSec * 1000 + 5000,
    lineId: t.lineId,
    lineNumber: null,
    trajetoId: t.id,
    sentido: t.sentido,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
    ...o,
  };
}

describe('direction', () => {
  it('reassigns a bus labelled volta that advances in the ida direction on a shared street', () => {
    const { net, ida, volta } = sharedStreet();
    const e = createEngine(net);
    // Labelled volta, but each fix lies further along ida (further BACK along volta).
    e.ingest([fix(ida, 1000, 0, { trajetoId: 'volta', sentido: 'volta', headingDeg: null })]);
    expect(e.view('bus', T0 + 6000)!.match!.trajetoId).toBe('volta');
    e.ingest([fix(ida, 1250, 30, { trajetoId: 'volta', sentido: 'volta', headingDeg: null })]);
    const v = e.view('bus', T0 + 36_000)!;
    expect(v.match!.trajetoId).toBe('ida');
    expect(v.inferredTrajetoId).toBe('ida');
    expect(v.fix.trajetoId).toBe('volta');
    expect(v.displayState).toBe('on-route');
    expect(Math.abs(((v.bearingDeg! - 90 + 540) % 360) - 180)).toBeLessThan(10);
    // Arrivals follow the corrected direction: an ida stop ahead lists it, a volta one does not.
    const idaStop = ida.stops.find((s) => s.distM > 1500)!.stopId;
    const voltaStop = volta.stops.find((s) => s.distM > 3000 - 1250)!.stopId;
    expect(e.arrivals(idaStop, T0 + 36_000).map((a) => a.trajetoId)).toEqual(['ida']);
    expect(e.arrivals(voltaStop, T0 + 36_000)).toEqual([]);
    // Still corrected on the next fix, and the marker keeps moving forward along ida.
    e.ingest([fix(ida, 1500, 60, { trajetoId: 'volta', sentido: 'volta', headingDeg: null })]);
    expect(e.view('bus', T0 + 66_000)!.match!.trajetoId).toBe('ida');
  });

  it('does not switch a standing bus whose GPS drifts backwards', () => {
    const { net, volta } = sharedStreet();
    const e = createEngine(net);
    e.ingest([fix(volta, 2000, 0)]);
    e.ingest([fix(volta, 1965, 30, { speedKmh: 3 })]);
    e.ingest([fix(volta, 1930, 60, { speedKmh: 2 })]);
    expect(e.view('bus', T0 + 66_000)!.match!.trajetoId).toBe('volta');
  });

  it('marks a bus moving against a trajeto without sibling as reversing, drawn at its fix and not in arrivals', () => {
    const e = createEngine(sim);
    e.ingest([fix(reta, 2000, 0, { headingDeg: null })]);
    e.ingest([fix(reta, 1700, 30, { headingDeg: null })]);
    const v = e.view('bus', T0 + 60_000)!;
    expect(v.match!.distM).toBeCloseTo(1700, -1);
    expect(v.displayState).toBe('uncertain');
    expect(e.arrivals(reta.stops[0]!.stopId, T0 + 60_000)).toEqual([]);
  });
});

describe('display monotonicity', () => {
  it('holds a small backward fix without reversing the marker', () => {
    const e = createEngine(sim);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1080, 10)]);
    e.ingest([fix(reta, 1070, 20)]); // 10 m behind the last fix: GPS noise
    let last = -Infinity;
    for (let t = 20_000; t <= 40_000; t += 500) {
      const d = e.view('bus', T0 + t)!.match!.distM;
      expect(d).toBeGreaterThanOrEqual(last - 1e-9);
      last = d;
    }
    expect(e.view('bus', T0 + 30_000)!.match!.trajetoId).toBe('reta');
  });
});

describe('fix sanity', () => {
  it('drops a single teleport off the route and returns, but applies a confirmed jump', () => {
    const e = createEngine(sim);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1100, 10)]);
    const [lat, lng] = offsetLatLng(reta.shape[1 * 2 + 1]!, reta.shape[1 * 2]!, 0, 5000);
    e.ingest([fix(reta, 1200, 20, { lat, lng })]); // 5 km north in 10 s: impossible
    const held = e.view('bus', T0 + 26_000)!;
    expect(held.match!.trajetoId).toBe('reta');
    expect(held.match!.distM).toBeGreaterThan(1100);
    e.ingest([fix(reta, 1300, 30)]); // back on route: the teleport is discarded
    expect(e.fixMatch('bus')!.distM).toBeCloseTo(1300, -1);

    const f = createEngine(sim);
    f.ingest([fix(reta, 1000, 0)]);
    const far = fix(reta, 0, 10, { lat, lng, trajetoId: null, lineId: null });
    f.ingest([far]);
    f.ingest([{ ...far, transmittedAt: T0 + 40_000, receivedAt: T0 + 45_000 }]);
    const v = f.view('bus', T0 + 46_000)!;
    expect([v.lat, v.lng]).toEqual([lat, lng]);
  });
});

describe('first-fix ambiguity', () => {
  it('does not extrapolate a first fix on an out-and-back shape', () => {
    const e = createEngine(sim);
    e.ingest([fix(vaiVolta, 1000, 0, { headingDeg: null, speedKmh: null })]);
    const a = e.view('bus', T0 + 6000)!;
    const b = e.view('bus', T0 + 30_000)!;
    expect(a.displayState).toBe('uncertain');
    expect(b.match!.distM).toBeCloseTo(a.match!.distM, 3);
  });
});

describe('off route', () => {
  it('reports a sustained detour as off-route with its offset, then re-joins', () => {
    const e = createEngine(sim);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1100, 10)]);
    for (let i = 1; i <= 4; i++) {
      const [lat, lng] = latLngAt(reta, 1100 + i * 100);
      const [olat, olng] = offsetLatLng(lat, lng, 0, 250);
      e.ingest([fix(reta, 0, 10 + i * 20, { lat: olat, lng: olng })]);
    }
    const off = e.view('bus', T0 + 96_000)!;
    expect(off.displayState).toBe('off-route');
    expect(off.match).toBeNull();
    expect(off.offsetM!).toBeGreaterThan(200);
    expect(e.arrivals(reta.stops[8]!.stopId, T0 + 96_000)).toEqual([]);
    e.ingest([fix(reta, 1600, 110)]);
    const back = e.view('bus', T0 + 116_000)!;
    expect(back.displayState).toBe('on-route');
    expect(back.offsetM!).toBeLessThan(10);
  });
});

describe('bearing', () => {
  it('keeps the bearing of a stopped bus instead of the noisy feed heading', () => {
    const e = createEngine(sim);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1100, 10)]);
    e.ingest([fix(reta, 1101, 40, { speedKmh: 0, headingDeg: 270 })]);
    e.ingest([fix(reta, 1100, 70, { speedKmh: 0, headingDeg: 180 })]);
    const b = e.view('bus', T0 + 80_000)!.bearingDeg!;
    expect(Math.abs(((b - 90 + 540) % 360) - 180)).toBeLessThan(5);
  });

  it('detects a feed that reports math angles (0 = east, counter-clockwise)', () => {
    const e = createEngine(sim);
    // Five buses running east along reta (compass 90, math 0), 25 calibration pairs.
    for (let k = 0; k <= 5; k++) {
      for (let b = 0; b < 5; b++)
        e.ingest([fix(reta, 100 + k * 150, k * 15, { id: `b${b}`, headingDeg: 0 })]);
    }
    const [lat, lng] = offsetLatLng(
      ...(latLngAt(reta, 500).slice(0, 2) as [number, number]),
      0,
      400,
    );
    e.ingest([
      fix(reta, 0, 400, { id: 'off', lat, lng, trajetoId: null, lineId: null, headingDeg: 0 }),
    ]);
    expect(e.view('off', T0 + 401_000)!.bearingDeg).toBeCloseTo(90, 5);
  });
});
