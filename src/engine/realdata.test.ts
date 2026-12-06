import { describe, expect, it } from 'vitest';
import type { Trajeto, VehicleFix } from '../core/types';
import type { DaySchedule, Schedules } from '../data/codec';
import { createEngine, pacePriorFromSchedules } from './index';
import { buildSimNetwork, canonicalShapes, latLngAt } from './sim';
import { DEFAULT_SPEED_KMH } from './params';

const net = buildSimNetwork(canonicalShapes());
const reta = net.trajetoById.get('reta')!;
const T0 = 1_700_000_000_000;

function fix(t: Trajeto, distM: number, tSec: number, o: Partial<VehicleFix> = {}): VehicleFix {
  const [lat, lng, brg] = latLngAt(t, distM);
  return {
    id: 'bus',
    prefixo: '1234',
    lat,
    lng,
    headingDeg: brg,
    speedKmh: null,
    transmittedAt: T0 + tSec * 1000,
    receivedAt: T0 + tSec * 1000 + 40_000,
    lineId: t.lineId,
    lineNumber: null,
    trajetoId: t.id,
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

const day = (durMin: number[]): DaySchedule => ({
  depSecs: durMin.map((_, i) => 21600 + i * 1800),
  durMin,
});
function schedulesFor(t: Trajeto, durMin: number[]): Schedules {
  return {
    builtAt: '',
    feed: { publisher: '', version: '', start: '', end: '', loadedAt: '' } as Schedules['feed'],
    dates: { util: '', sabado: '', domingo: '' },
    byTrajeto: new Map([[t.id, { util: day(durMin), sabado: day([]), domingo: day([]) }]]),
  };
}

describe('engine on real-feed conditions', () => {
  it('predicts forward from fixes without speed (null) using fix history', () => {
    const e = createEngine(net);
    e.ingest([fix(reta, 1000, 0), fix(reta, 1300, 30)]);
    const p = e.predict('bus', T0 + 90_000)!;
    expect(p.distM).toBeGreaterThan(1400);
    expect(p.distM).toBeLessThan(1800);
    // A single null-speed fix still advances on the learned/default profile.
    const f = createEngine(net);
    f.ingest([fix(reta, 1000, 0)]);
    expect(f.predict('bus', T0 + 60_000)!.distM).toBeGreaterThan(1000);
  });

  it('uses the schedule prior for ETAs before anything is learned', () => {
    // Trip planned at half the default speed → ETA about twice the default.
    const kmh = DEFAULT_SPEED_KMH / 2;
    const durMin = Math.round(((reta.lengthM / 1000) * 60) / kmh);
    const prior = pacePriorFromSchedules(
      net,
      schedulesFor(reta, [durMin, durMin, durMin + 5]),
      'util',
    );
    expect(prior.get(reta.id)).toBeCloseTo((durMin * 60) / reta.lengthM, 6);
    const stop = reta.stops[8]!;
    const plain = createEngine(net);
    const withPrior = createEngine(net, { pacePrior: prior });
    for (const e of [plain, withPrior]) e.ingest([fix(reta, 1000, 0, { receivedAt: T0 })]);
    const a = plain.etaTo('bus', stop.stopId, stop.distM, T0)!;
    const b = withPrior.etaTo('bus', stop.stopId, stop.distM, T0)!;
    expect(b / a).toBeGreaterThan(1.8);
    expect(b / a).toBeLessThan(2.2);
    expect(withPrior.arrivals(stop.stopId, T0)[0]!.etaSec).toBeCloseTo(b, 6);
    // setPacePrior swaps it later (schedules loaded after the engine).
    plain.setPacePrior(prior);
    expect(plain.etaTo('bus', stop.stopId, stop.distM, T0)).toBeCloseTo(b, 6);
  });

  it('ignores implausible schedule speeds', () => {
    const prior = pacePriorFromSchedules(net, schedulesFor(reta, [1]), 'util');
    expect(prior.has(reta.id)).toBe(false);
  });
});
