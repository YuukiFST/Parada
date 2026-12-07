/**
 * Ground truth of one session: when each bus passed each stop, and what became of every
 * prediction made about it.
 *
 * "The bus arrived at stop S at time T": two consecutive fixes of the bus, at most MAX_GAP_MS
 * apart, both with a reported line and matched by the engine on a trajeto of that line, lie before
 * and after S along the trajeto; T is interpolated linearly between them. T is therefore never
 * further from the real passage than the gap between the two fixes, if the match is right.
 */
import type { Network, Stop, Trajeto, VehicleFix } from '../../../src/core/types';
import { HORIZONS } from './metrics.ts';
import type { Estimate, Query } from './types';

export const MAX_GAP_MS = 60_000;
/** A trip the bus has been away from this long is over. */
const TRIP_LOST_MS = 600_000;
/** A fall this large along the trajeto is a new trip; less is GPS noise. */
const NEW_TRIP_BACK_M = 400;
/** A bus this close to a stop may have served it without the match saying so. */
const NEAR_STOP_M = 150;
/** After a longer silence the straight line between two fixes says nothing of the streets between. */
const MAX_PATH_GAP_MS = 120_000;
/** The bus must be heard this long after leaving the trip to say it did not come. */
const SEEN_AFTER_MS = 300_000;

export interface Prediction {
  query: Query;
  /** One per predictor, in the order they were given; null = none. */
  estimates: (Estimate | null)[];
  /** Distinct per bus and trip. */
  trip: string;
}
/**
 * `chegou`: passed the stop, time known. `nao_veio`: kept transmitting past the predicted time and
 * never came within NEAR_STOP_M of the stop. `sumiu`: stopped transmitting. `inconclusiva`: passed
 * during a gap, near the stop off the trajeto, or the match jumped back. `aberta`: still on the way
 * at the session's end.
 */
export type Outcome = 'chegou' | 'nao_veio' | 'sumiu' | 'inconclusiva' | 'aberta';
export type Settle = (p: Prediction, outcome: Outcome, at: number) => void;

export interface Arrival {
  at: number;
  gapMs: number;
  lineId: string;
  /** Per predictor and horizon of real lead: 1 covered, 0 not, null outside the session. */
  covered: (0 | 1 | null)[][];
}

interface Waiting {
  preds: Prediction[];
  near: boolean;
}
interface Trip {
  key: string;
  traj: Trajeto;
  t: number;
  d: number;
  maxD: number;
  waiting: Map<number, Waiting>;
  /** Passage time per stop index; NaN when it fell in a gap. */
  passed: Map<number, number>;
}
interface Bus {
  fix: VehicleFix;
  trips: Map<string, Trip>;
}

/** Metres from a stop to the straight line between two fixes. */
function pathDistM(a: VehicleFix, b: VehicleFix, s: Stop): number {
  const kx = 111_320 * Math.cos((s.lat * Math.PI) / 180);
  const ax = (a.lng - s.lng) * kx;
  const ay = (a.lat - s.lat) * 110_540;
  const dx = (b.lng - a.lng) * kx;
  const dy = (b.lat - a.lat) * 110_540;
  const l2 = dx * dx + dy * dy;
  const f = l2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / l2)) : 0;
  return Math.hypot(ax + f * dx, ay + f * dy);
}

export class TruthTracker {
  private readonly buses = new Map<string, Bus>();
  private readonly samples: number[] = [];
  private tripSeq = 0;
  private readonly net: Network;
  private readonly sessionStart: number;
  private readonly predictors: number;
  private readonly settle: Settle;
  private readonly arrived: (a: Arrival) => void;

  constructor(
    net: Network,
    sessionStart: number,
    predictors: number,
    settle: Settle,
    arrived: (a: Arrival) => void,
  ) {
    this.net = net;
    this.sessionStart = sessionStart;
    this.predictors = predictors;
    this.settle = settle;
    this.arrived = arrived;
  }

  lastFixAt(id: string): number {
    return this.buses.get(id)?.fix.transmittedAt ?? -Infinity;
  }

  /** The bus's newest fix; `match` only when it counts as truth (reported line, engine match). */
  fix(fix: VehicleFix, match: { trajetoId: string; distM: number } | null): void {
    let bus = this.buses.get(fix.id);
    if (!bus) this.buses.set(fix.id, (bus = { fix, trips: new Map() }));
    const silent = fix.transmittedAt - bus.fix.transmittedAt > MAX_PATH_GAP_MS;
    for (const trip of bus.trips.values()) {
      if (trip.traj.id === match?.trajetoId) continue;
      for (const [j, w] of trip.waiting) {
        const stop = this.net.stopById.get(trip.traj.stops[j]!.stopId);
        if (silent || !stop || pathDistM(bus.fix, fix, stop) <= NEAR_STOP_M) w.near = true;
      }
    }
    bus.fix = fix;
    const traj = match && this.net.trajetoById.get(match.trajetoId);
    if (traj) this.advance(bus, traj, fix.transmittedAt, match.distM);
  }

  private advance(bus: Bus, traj: Trajeto, t: number, d: number): void {
    let trip = bus.trips.get(traj.id);
    if (trip && (t - trip.t > TRIP_LOST_MS || d < trip.maxD - NEW_TRIP_BACK_M)) {
      this.close(bus, trip, 'restarted');
      trip = undefined;
    }
    if (!trip) {
      const key = `${this.sessionStart}:${bus.fix.id}:${this.tripSeq++}`;
      trip = { key, traj, t, d, maxD: d, waiting: new Map(), passed: new Map() };
      bus.trips.set(traj.id, trip);
      return;
    }
    const gap = t - trip.t;
    for (let j = 0; j < traj.stops.length; j++) {
      const s = traj.stops[j]!.distM;
      if (s <= trip.maxD) continue;
      if (s > d) break;
      const at = gap <= MAX_GAP_MS ? trip.t + ((s - trip.d) / (d - trip.d)) * gap : NaN;
      this.pass(trip, j, at, gap);
    }
    trip.t = t;
    trip.d = d;
    trip.maxD = Math.max(trip.maxD, d);
  }

  private pass(trip: Trip, j: number, at: number, gapMs: number): void {
    const preds = trip.waiting.get(j)?.preds ?? [];
    trip.waiting.delete(j);
    trip.passed.set(j, at);
    const known = Number.isFinite(at);
    for (const p of preds) this.settle(p, known ? 'chegou' : 'inconclusiva', at);
    if (!known) return;
    const covered = Array.from({ length: this.predictors }, (_, i) =>
      HORIZONS.map(({ lo, hi }): 0 | 1 | null => {
        const from = at - Math.min(hi, 1800) * 1000;
        const to = at - lo * 1000;
        if (from < this.sessionStart || !this.samples.some((x) => x > from && x <= to)) return null;
        const hit = preds.some((p) => p.estimates[i] && p.query.now > from && p.query.now <= to);
        return hit ? 1 : 0;
      }),
    );
    this.arrived({ at, gapMs, lineId: trip.traj.lineId, covered });
  }

  /** An instant at which predictions are asked for. Forgets trips and buses long gone. */
  sample(now: number): void {
    this.samples.push(now);
    while (this.samples[0]! < now - 3_600_000) this.samples.shift();
    for (const [id, bus] of this.buses) {
      for (const trip of bus.trips.values())
        if (now - trip.t > 2 * TRIP_LOST_MS) this.close(bus, trip, 'lost');
      if (bus.trips.size === 0 && now - bus.fix.transmittedAt > 2 * TRIP_LOST_MS)
        this.buses.delete(id);
    }
  }

  /** Key of the trip a prediction belongs to, or null when the bus has no truth to compare with. */
  tripOf(vehicleId: string, trajetoId: string): string | null {
    const bus = this.buses.get(vehicleId);
    const trip = bus?.trips.get(trajetoId);
    return bus && trip && trip.t === bus.fix.transmittedAt ? trip.key : null;
  }

  predicted(p: Prediction, stopIndex: number): void {
    const { vehicleId, trajetoId } = p.query;
    const trip = this.buses.get(vehicleId)?.trips.get(trajetoId);
    if (!trip) throw new Error(`prediction for a bus without a trip: ${vehicleId} ${trajetoId}`);
    if (trip.traj.stops[stopIndex]!.distM <= trip.maxD) {
      const at = trip.passed.get(stopIndex) ?? NaN;
      this.settle(p, Number.isFinite(at) ? 'chegou' : 'inconclusiva', at);
      return;
    }
    let w = trip.waiting.get(stopIndex);
    if (!w) trip.waiting.set(stopIndex, (w = { preds: [], near: false }));
    w.preds.push(p);
  }

  end(): void {
    for (const bus of this.buses.values())
      for (const trip of bus.trips.values()) this.close(bus, trip, 'session over');
  }

  private close(bus: Bus, trip: Trip, why: 'restarted' | 'lost' | 'session over'): void {
    bus.trips.delete(trip.traj.id);
    const seen = bus.fix.transmittedAt;
    for (const [j, w] of trip.waiting) {
      // Back on the same trajeto further behind: a new trip or a match jump, nobody can tell.
      const unsure =
        why === 'restarted' || w.near || trip.traj.stops[j]!.distM - trip.maxD <= NEAR_STOP_M;
      for (const p of w.preds) {
        const due = p.query.now + p.query.todaySec * 1000;
        const outcome: Outcome = unsure
          ? 'inconclusiva'
          : seen >= Math.max(trip.t + SEEN_AFTER_MS, due)
            ? 'nao_veio'
            : why === 'session over'
              ? 'aberta'
              : 'sumiu';
        this.settle(p, outcome, NaN);
      }
    }
  }
}
