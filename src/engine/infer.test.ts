import { describe, expect, it } from 'vitest';
import type { Network, Trajeto, VehicleFix } from '../core/types';
import { createEngine } from './index';
import { buildSimNetwork, latLngAt } from './sim';

/**
 * 'ida' runs 6 km east, 'volta' is its reverse (same line), 'outra' (another line) shares the
 * first 2 km of 'ida' and then turns north.
 */
function testNetwork(): Network {
  const base = buildSimNetwork([
    {
      id: 'ida',
      points: [
        [0, 0],
        [6000, 0],
      ],
    },
    {
      id: 'volta',
      points: [
        [6000, 0],
        [0, 0],
      ],
    },
    {
      id: 'outra',
      points: [
        [0, 0],
        [2000, 0],
        [2000, 4000],
      ],
    },
  ]);
  const volta = base.trajetoById.get('volta')!;
  const ida = base.trajetoById.get('ida')!;
  volta.lineId = ida.lineId;
  const lines = base.lines.filter((l) => l.id !== 'line-volta');
  lines.find((l) => l.id === ida.lineId)!.trajetoIds.push('volta');
  return { ...base, lines, lineById: new Map(lines.map((l) => [l.id, l])) };
}

const net = testNetwork();
const T0 = 1_700_000_000_000;
const traj = (id: string): Trajeto => net.trajetoById.get(id)!;

function fix(t: Trajeto, distM: number, tSec: number, o: Partial<VehicleFix> = {}): VehicleFix {
  const [lat, lng, brg] = latLngAt(t, distM);
  return {
    id: 'bus',
    prefixo: '1',
    lat,
    lng,
    headingDeg: brg,
    speedKmh: 36,
    transmittedAt: T0 + tSec * 1000,
    receivedAt: T0 + tSec * 1000 + 30_000,
    lineId: null,
    lineNumber: null,
    trajetoId: null,
    sentido: null,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
    ...o,
  };
}

/** Fixes every 30 s at 10 m/s along `t` from `fromM` to `toM`. */
function drive(t: Trajeto, fromM: number, toM: number, o: Partial<VehicleFix> = {}): VehicleFix[] {
  const out: VehicleFix[] = [];
  for (let k = 0; fromM + 300 * k <= toM; k++) out.push(fix(t, fromM + 300 * k, 30 * k, o));
  return out;
}

describe('trajeto inference', () => {
  it('stays raw while two trajetos fit, then infers the one the bus follows', () => {
    const e = createEngine(net);
    const fixes = drive(traj('ida'), 0, 4500);
    const firstAccepted = (): number => {
      for (let k = 0; k < fixes.length; k++) {
        e.ingest([fixes[k]!]);
        if (e.trajetoOf('bus')!.trajetoId !== null) return k;
        const v = e.view('bus', fixes[k]!.receivedAt)!;
        expect(v.match).toBeNull();
        expect(v.lat).toBe(fixes[k]!.lat);
        expect(v.inferredTrajetoId).toBeNull();
      }
      return -1;
    };
    const k = firstAccepted();
    // 'outra' fits as well up to 2000 m: no acceptance before the shapes split.
    expect(k).toBeGreaterThan(2000 / 300);
    const last = fixes[k]!;
    expect(e.trajetoOf('bus')).toEqual({ trajetoId: 'ida', inferred: true });
    const v = e.view('bus', last.receivedAt)!;
    expect(v.inferredTrajetoId).toBe('ida');
    expect(v.match?.trajetoId).toBe('ida');
    // Snapped and predicted ahead of the last fix.
    expect(e.predict('bus', last.receivedAt)!.distM).toBeGreaterThan(
      last.lat === v.lat ? 0 : 300 * k,
    );
    // Eligible for arrivals, never with 'alta' confidence.
    const stop = traj('ida').stops.find((s) => s.distM > 300 * k + 300)!;
    const arr = e.arrivals(stop.stopId, last.receivedAt);
    expect(arr).toHaveLength(1);
    expect(arr[0]!.trajetoId).toBe('ida');
    expect(arr[0]!.lineNumber).toBe(net.lineById.get(traj('ida').lineId)!.numero);
    expect(arr[0]!.confidence).not.toBe('alta');
  });

  it('never infers a parked bus', () => {
    const e = createEngine(net);
    for (let k = 0; k < 30; k++) e.ingest([fix(traj('ida'), 3000, 30 * k, { speedKmh: 0 })]);
    expect(e.trajetoOf('bus')).toEqual({ trajetoId: null, inferred: false });
  });

  it('accepts faster with the line the feed gave the bus before', () => {
    const cold = createEngine(net);
    const warm = createEngine(net);
    // The warm engine saw the bus on 'volta' (same line) ending its trip at the west terminal.
    warm.ingest(
      drive(traj('volta'), 5000, 5900, { trajetoId: 'volta', lineId: traj('volta').lineId }).map(
        (f) => ({
          ...f,
          transmittedAt: f.transmittedAt - 600_000,
          receivedAt: f.receivedAt - 600_000,
        }),
      ),
    );
    const fixes = drive(traj('ida'), 0, 4500);
    const at = (e: ReturnType<typeof createEngine>): number => {
      for (let k = 0; k < fixes.length; k++) {
        e.ingest([fixes[k]!]);
        if (e.trajetoOf('bus')!.trajetoId !== null) return k;
      }
      return Infinity;
    };
    const kWarm = at(warm);
    const kCold = at(cold);
    expect(kWarm).toBeLessThan(kCold);
    expect(warm.trajetoOf('bus')!.trajetoId).toBe('ida');
  });

  it('replaces a feed trajeto going the wrong way by its sibling, marked inferred', () => {
    const e = createEngine(net);
    // The feed says 'volta' (westbound) but the bus drives east along 'ida'.
    const fixes = drive(traj('ida'), 2500, 5500, {
      trajetoId: 'volta',
      lineId: traj('volta').lineId,
    });
    for (const f of fixes) e.ingest([f]);
    expect(e.trajetoOf('bus')).toEqual({ trajetoId: 'ida', inferred: true });
    const last = fixes.at(-1)!;
    expect(e.view('bus', last.receivedAt)!.inferredTrajetoId).toBe('ida');
    // When the feed gets it right again, the feed trajeto is used as is.
    const back = drive(traj('volta'), 500, 1500, {
      trajetoId: 'volta',
      lineId: traj('volta').lineId,
    }).map((f) => ({
      ...f,
      transmittedAt: f.transmittedAt + 3_600_000,
      receivedAt: f.receivedAt + 3_600_000,
    }));
    for (const f of back) e.ingest([f]);
    expect(e.trajetoOf('bus')).toEqual({ trajetoId: 'volta', inferred: false });
  });

  it('persists the vehicle → line table with the model, compatible with the old format', () => {
    const a = createEngine(net);
    a.ingest(drive(traj('volta'), 0, 900, { trajetoId: 'volta', lineId: traj('volta').lineId }));
    const json = a.exportModel();
    const parsed = JSON.parse(json) as { v: number; ids: Record<string, unknown[]> };
    expect(parsed.v).toBe(1);
    expect(parsed.ids.bus?.slice(0, 2)).toEqual([traj('volta').lineId, 'volta']);
    const b = createEngine(net);
    b.importModel(json);
    expect(JSON.parse(b.exportModel()).ids.bus).toEqual(parsed.ids.bus);
    // A snapshot without `ids` (previous app version) still imports; garbage is ignored.
    const c = createEngine(net);
    c.importModel(JSON.stringify({ v: 1, segM: 200, t: {} }));
    c.importModel('{"v":1,"segM":200,"t":{},"ids":{"x":[1,2]}}');
    c.importModel('not json');
    expect(JSON.parse(c.exportModel()).ids).toEqual({});
  });
});
