/**
 * Regression (owner, 2026-12-05): with no live bus, a trip's arrival was a range like "12–74 min",
 * honest but useless. It is now anchored on the next planned departure the rider can catch, so the
 * range is only as wide as the measured ride-time error; with no planned bus in the next hours the
 * line is "not running now" and the next departure is given instead.
 */
import { describe, expect, it } from 'vitest';
import type { Network, Stop, Trajeto } from '../core/types';
import { cumulativeM, type DaySchedule, type Schedules } from '../data/codec';
import { buildPlanIndex, enrichWithLive, planTrips } from './index';
import { NOT_RUNNING_H, RIDE_FACTOR_HIGH, RIDE_FACTOR_LOW } from './router-live';

const at = (x: number) => ({ lat: -15.6, lng: -56.1 + x * 0.004 });
/** Monday 2026-12-07 08:00 in Cuiabá (UTC-4). */
const MONDAY_8H = Date.parse('2026-12-07T12:00:00Z');
const MIDNIGHT = MONDAY_8H - 8 * 3_600_000;

function line(): Network {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const stops: Stop[] = ids.map((id, k) => ({ id, nome: id, ...at(k), trajetoIds: ['T'] }));
  const shape = stops.flatMap((s) => [s.lng, s.lat]);
  const cumM = cumulativeM(shape);
  const t: Trajeto = {
    id: 'T',
    lineId: 'L',
    sentido: 'ida',
    headsign: 'Fim',
    shape,
    cumM,
    lengthM: cumM[cumM.length - 1]!,
    stops: ids.map((stopId, k) => ({ stopId, distM: cumM[k]! })),
  };
  const l = { id: 'L', numero: '101', nome: 'Linha 101', trajetoIds: ['T'] };
  return {
    builtAt: 'test',
    lines: [l],
    stops,
    trajetos: [t],
    lineById: new Map([['L', l]]),
    stopById: new Map(stops.map((s) => [s.id, s])),
    trajetoById: new Map([['T', t]]),
  };
}

const sched = (deps: number[]): Schedules => {
  const day: DaySchedule = { depSecs: deps, durMin: deps.map(() => 20) };
  return {
    builtAt: 'test',
    feed: { publisher: '', version: '', start: '', end: '', loadedAt: '', bbox: [0, 0, 0, 0] },
    dates: { util: '20261207', sabado: '20261205', domingo: '20261206' },
    byTrajeto: new Map([['T', { util: day, sabado: day, domingo: day }]]),
  };
};

describe('timetable-anchored arrival', () => {
  const ix = buildPlanIndex(line());
  // One bus an hour, the next at 08:40 from the first stop.
  const hourly = sched([6.666 * 3600, 7.666 * 3600, 8.666 * 3600, 9.666 * 3600, 10.666 * 3600]);
  const trip = planTrips(ix, { from: at(0), to: at(6), departAtMs: MONDAY_8H, schedules: hourly });
  const it0 = trip.itineraries.find((x) => !x.walkOnly)!;

  it('boards the next planned bus and is only as wide as the ride-time error', () => {
    const live = enrichWithLive(ix, it0, () => [], hourly, MONDAY_8H);
    const ride = live.rides[0]!;
    expect(ride.departures.kind).toBe('programado');
    expect(ride.boardAt.earliestMs).toBe(ride.boardAt.latestMs);
    const leg = it0.legs[ride.legIndex]!;
    const ridingS = leg.kind === 'ride' ? leg.ridingS : 0;
    const width = live.arriveAt.latestMs - live.arriveAt.earliestMs;
    const after = it0.legs.slice(ride.legIndex + 1);
    const walkAfterS = after.reduce((s, l) => s + (l.kind === 'walk' ? l.durationS : 0), 0);
    expect(width).toBeLessThanOrEqual(
      Math.round((ridingS * (RIDE_FACTOR_HIGH - RIDE_FACTOR_LOW) + walkAfterS * 0.4) * 1000) + 1,
    );
    expect(live.arriveEstMs).toBeGreaterThanOrEqual(live.arriveAt.earliestMs);
    expect(live.arriveEstMs).toBeLessThanOrEqual(live.arriveAt.latestMs);
  });

  it('says the line is not running now, and when it next leaves', () => {
    const lateNight = sched([5 * 3600]);
    const live = enrichWithLive(ix, it0, () => [], lateNight, MIDNIGHT + 23 * 3_600_000);
    const d = live.rides[0]!.departures;
    expect(d.kind).toBe('fora-de-hora');
    if (d.kind !== 'fora-de-hora') return;
    expect(d.tomorrow).toBe(true);
    expect(d.nextAtMs).toBe(MIDNIGHT + 24 * 3_600_000 + 5 * 3_600_000);
    expect(NOT_RUNNING_H).toBe(3);
  });
});
