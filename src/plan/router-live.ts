/**
 * `enrichWithLive`: next buses at each boarding stop and an expected arrival range. A ride's
 * departures are either all live (engine arrivals of buses on that trajeto) or all planned
 * (timetable), never a mix; the arrival range widens when it rests on the timetable.
 */
import type { Arrival, Confidence } from '../core/types';
import type { Schedules } from '../data/codec';
import type { PlanIndex } from './index-build';
import { makeCtx, plannedPasses, type QueryCtx } from './router-time';
import type {
  Departures,
  Itinerary,
  ProbableDeparture,
  LiveItinerary,
  RideLeg,
  RideLegLive,
  TimeRange,
} from './types';

/**
 * Live ETA error band (s) at confidence `alta`, fitted to the engine's ratcheted p90 errors
 * (.perf/baselines.json: 85 s at 2 min, 158 s at 5 min, 235 s at 10 min): 40 s + 33 % of the ETA.
 */
function liveErrS(etaS: number, c: Confidence): number {
  const base = 40 + 0.33 * etaS;
  return c === 'alta' ? base : c === 'media' ? base * 1.5 : base * 2;
}

/**
 * In-vehicle time range as a factor of the estimate: p10 and p90 of observed over estimated ride
 * time between stops (1489 stop pairs in fixtures/live/, median 2.3 km), measured after the
 * `TABLE_PACE_BIAS` correction (scripts/eval/plan.ts → rideTime.tabela.ratioP10P50P90 =
 * 0.69 / 1.00 / 1.40). Saturday afternoon only; the learned basis has no separate measure yet and
 * uses the same band.
 */
export const RIDE_FACTOR_LOW = 0.69;
export const RIDE_FACTOR_HIGH = 1.4;
/** Walking range as a factor of the estimate (pace and real street detour vary). */
const WALK_FACTOR_LOW = 0.9;
const WALK_FACTOR_HIGH = 1.3;

/** Stop-position of a ride's boarding stop on its trajeto (the one followed by its next stop). */
function boardPos(ix: PlanIndex, leg: RideLeg): { t: number; pos: number } | null {
  const t = ix.trajIdx.get(leg.trajetoId);
  if (t === undefined) return null;
  const stops = ix.trajetos[t]!.stops;
  const next = leg.stopIds[1];
  let fallback = -1;
  for (let p = 0; p < stops.length - 1; p++) {
    if (stops[p]!.stopId !== leg.boardStopId) continue;
    if (stops[p + 1]!.stopId === next) return { t, pos: p };
    if (fallback < 0) fallback = p;
  }
  return fallback >= 0 ? { t, pos: fallback } : null;
}

function liveFor(
  leg: RideLeg,
  arrivals: readonly Arrival[],
  nowMs: number,
  reach: TimeRange,
): { departures: Departures; boardAt: TimeRange } | null {
  const mine = arrivals
    .filter((a) => a.trajetoId === leg.trajetoId && a.lineId === leg.lineId)
    .sort((a, b) => a.etaSec - b.etaSec);
  if (mine.length === 0) return null;
  const at = (a: Arrival, sign: number) =>
    nowMs + (a.etaSec + sign * liveErrS(a.etaSec, a.confidence)) * 1000;
  const forLo = mine.find((a) => at(a, 1) >= reach.earliestMs);
  const forHi = mine.find((a) => at(a, -1) >= reach.latestMs);
  if (!forLo) return null;
  return {
    departures: {
      kind: 'ao-vivo',
      items: mine.map((a) => ({
        vehicleId: a.vehicleId,
        prefixo: a.prefixo,
        etaS: Math.round(a.etaSec),
        confidence: a.confidence,
        catchable: nowMs + a.etaSec * 1000 >= reach.latestMs,
      })),
    },
    boardAt: {
      earliestMs: Math.max(reach.earliestMs, at(forLo, -1)),
      // No live bus surely after the rider arrives: the next one is beyond what is tracked.
      latestMs: forHi ? Math.max(reach.latestMs, at(forHi, 1)) : NaN,
    },
  };
}

/**
 * Past the timetable, an inferred-line bus on the leg's trajeto (the app excludes these from live
 * departures): an approximate time with the widest band (`baixa`), never live.
 */
function probableFor(
  leg: RideLeg,
  arrivals: readonly Arrival[],
  nowMs: number,
  reach: TimeRange,
): { departures: Departures; boardAt: TimeRange } | null {
  const mine = arrivals
    .filter((a) => a.trajetoId === leg.trajetoId && a.lineId === leg.lineId)
    .sort((a, b) => a.etaSec - b.etaSec);
  const at = (a: Arrival, sign: number) =>
    nowMs + (a.etaSec + sign * liveErrS(a.etaSec, 'baixa')) * 1000;
  const forLo = mine.find((a) => at(a, 1) >= reach.earliestMs);
  if (!forLo) return null;
  const forHi = mine.find((a) => at(a, -1) >= reach.latestMs);
  const items: ProbableDeparture[] = mine.map((a) => ({
    vehicleId: a.vehicleId,
    prefixo: a.prefixo,
    approxS: Math.round(a.etaSec / 60) * 60,
    catchable: nowMs + a.etaSec * 1000 >= reach.latestMs,
  }));
  return {
    departures: { kind: 'provavel', items },
    boardAt: {
      earliestMs: Math.max(reach.earliestMs, at(forLo, -1)),
      latestMs: forHi ? Math.max(reach.latestMs, at(forHi, 1)) : NaN,
    },
  };
}

/** The itinerary's basis is its least certain ride's. */
const BASIS_RANK: Record<LiveItinerary['basis'], number> = {
  'ao-vivo': 0,
  programado: 1,
  provavel: 2,
  estimado: 3,
};

/** No planned bus within this many hours: the line "is not running now". */
export const NOT_RUNNING_H = 3;
const DAY_MS = 86_400_000;

/**
 * The next planned pass after today's last one: the first of the next day that has one, on that
 * day's type (a line may not run on Sunday), looking up to a week ahead.
 */
function tomorrowFirst(ctx: QueryCtx, sch: Schedules, t: number, pos: number): number | null {
  for (let d = 1; d <= 7; d++) {
    const next = makeCtx(
      ctx.ix,
      { x: 0, y: 0 },
      ctx.midnightMs + d * DAY_MS + 1,
      undefined,
      undefined,
      sch,
    );
    const first = plannedPasses(next, t, pos, 0, 1)[0];
    if (first !== undefined) return next.midnightMs + first * 1000;
  }
  return null;
}

/**
 * Timetable departures, anchored: the rider boards the first planned pass they surely reach
 * (`reach.latestMs`), so the boarding is a clock time, not a band of early and late buses and a
 * second interval (owner, 2026-12-05: "12–74 min" is honest but useless). With nothing in the next
 * `NOT_RUNNING_H` hours the line is not running now, and the next pass is said instead.
 */
function plannedFor(
  today: QueryCtx,
  t: number,
  pos: number,
  reach: TimeRange,
  sch: Schedules,
): { departures: Departures; boardAt: TimeRange } | null {
  // A boarding after midnight reads the next day's timetable.
  const ctx =
    reach.earliestMs >= today.midnightMs + DAY_MS
      ? makeCtx(today.ix, { x: 0, y: 0 }, reach.earliestMs, undefined, undefined, sch)
      : today;
  if (!ctx.sched?.deps[t]) return null;
  const fromLocal = (reach.earliestMs - ctx.midnightMs) / 1000;
  const passes = plannedPasses(ctx, t, pos, fromLocal, 8).map((s) => ctx.midnightMs + s * 1000);
  const anchor = passes.find((p) => p >= reach.latestMs);
  if (anchor === undefined || anchor - reach.latestMs > NOT_RUNNING_H * 3_600_000) {
    const nextToday = passes[0];
    const next = nextToday ?? tomorrowFirst(ctx, sch, t, pos);
    if (next === null) return null;
    return {
      departures: { kind: 'fora-de-hora', nextAtMs: next, tomorrow: nextToday === undefined },
      boardAt: { earliestMs: next, latestMs: next },
    };
  }
  return {
    departures: {
      kind: 'programado',
      items: passes
        .filter((p) => p >= anchor)
        .slice(0, 4)
        .map((p) => ({ atMs: p, atFirstStop: pos === 0, catchable: true })),
    },
    boardAt: { earliestMs: anchor, latestMs: anchor },
  };
}

/**
 * Attach the next buses at each boarding stop and an expected arrival range. `arrivalsAt` is the
 * engine's `arrivals(stopId, nowMs)`; `schedules` may be null (not loaded). When the latest
 * boarding cannot be bounded (no further bus known), the range uses twice the planned or
 * assumed interval.
 */
export function enrichWithLive(
  ix: PlanIndex,
  itinerary: Itinerary,
  arrivalsAt: (stopId: string) => readonly Arrival[],
  schedules: Schedules | null,
  nowMs: number,
  /**
   * Buses never used for a departure: the app passes the engine's inferred-line buses, whose line
   * is a guess ("linha provável"); a planned trip must not rest on one.
   */
  exclude: (vehicleId: string) => boolean = () => false,
): LiveItinerary {
  let core = enrichCore(ix, itinerary, arrivalsAt, schedules, nowMs, exclude);
  let later: number | null = null;
  // A connection that only runs on a later service (the first bus still runs tonight, the next one
  // not): the whole trip moves to that service, so the rider is not left at a transfer overnight.
  for (let tries = 0; tries < 2; tries++) {
    const broken = core.rides.slice(1).find((r) => r.departures.kind === 'fora-de-hora');
    if (broken?.departures.kind !== 'fora-de-hora') break;
    const leadS = secondsBefore(itinerary, broken.legIndex, core.minTransferS);
    const at = broken.departures.nextAtMs - leadS * 1000;
    core = enrichCore(ix, itinerary, () => [], schedules, at, exclude);
    later = core.rides[0]?.boardAt.earliestMs ?? at;
  }
  const off = core.rides[0]?.departures;
  if (off?.kind === 'fora-de-hora') later = off.nextAtMs;
  const { lo, hi, rides, basis, est } = core;
  // The night's wait is not part of the trip: it starts when the rider leaves for the first bus.
  const walk0 = itinerary.legs[0]?.kind === 'walk' ? itinerary.legs[0].durationS : 0;
  const localDay = (ms: number) => Math.floor((ms + core.utcOffsetMin * 60_000) / DAY_MS);
  const startsLater =
    later === null
      ? null
      : {
          departureMs: later,
          leaveAtMs: later - walk0 * 1000,
          tomorrow: localDay(later) > localDay(nowMs),
        };
  const tripS = startsLater
    ? {
        lo: Math.round(walk0 * WALK_FACTOR_LOW + (lo - startsLater.departureMs) / 1000),
        hi: Math.round(walk0 * WALK_FACTOR_HIGH + (hi - startsLater.departureMs) / 1000),
      }
    : { lo: Math.round((lo - nowMs) / 1000), hi: Math.round((hi - nowMs) / 1000) };
  return {
    itinerary,
    rides,
    arriveAt: { earliestMs: Math.round(lo), latestMs: Math.round(hi) },
    arriveEstMs: Math.round(Math.min(Math.max(est, lo), hi)),
    basis,
    startsLater,
    tripS,
  };
}

/** Estimated seconds from leaving the origin to reaching the boarding of leg `legIndex`. */
function secondsBefore(it: Itinerary, legIndex: number, minTransferS: number): number {
  let s = 0;
  let ridesSeen = 0;
  for (let i = 0; i < legIndex; i++) {
    const l = it.legs[i]!;
    if (l.kind === 'walk') s += l.durationS;
    else {
      s += l.ridingS + (ridesSeen > 0 ? minTransferS : 0);
      ridesSeen++;
    }
  }
  return s + (ridesSeen > 0 ? minTransferS : 0);
}

/** One enrichment pass at `nowMs`: departures per ride and the running arrival range. */
function enrichCore(
  ix: PlanIndex,
  itinerary: Itinerary,
  arrivalsAt: (stopId: string) => readonly Arrival[],
  schedules: Schedules | null,
  nowMs: number,
  exclude: (vehicleId: string) => boolean,
) {
  const ctx = makeCtx(ix, { x: 0, y: 0 }, nowMs, undefined, undefined, schedules);
  let lo = nowMs;
  let hi = nowMs;
  let est = nowMs;
  let basis: LiveItinerary['basis'] = 'ao-vivo';
  const rides: RideLegLive[] = [];
  itinerary.legs.forEach((leg, legIndex) => {
    if (leg.kind === 'walk') {
      lo += leg.durationS * WALK_FACTOR_LOW * 1000;
      hi += leg.durationS * WALK_FACTOR_HIGH * 1000;
      est += leg.durationS * 1000;
      return;
    }
    if (rides.length > 0) {
      lo += ctx.p.minTransferS * 1000;
      hi += ctx.p.minTransferS * 1000;
      est += ctx.p.minTransferS * 1000;
    }
    const reach = { earliestMs: lo, latestMs: hi };
    const bp = boardPos(ix, leg);
    const arrivals = arrivalsAt(leg.boardStopId).filter((a) => !exclude(a.vehicleId));
    const live = liveFor(leg, arrivals, nowMs, reach);
    const planned =
      live || !bp || !schedules ? null : plannedFor(ctx, bp.t, bp.pos, reach, schedules);
    // Tonight's timetable is over and only inferred-line buses are on the road: "provável".
    const probable =
      live || (planned && planned.departures.kind !== 'fora-de-hora')
        ? null
        : probableFor(
            leg,
            arrivalsAt(leg.boardStopId).filter((a) => exclude(a.vehicleId)),
            nowMs,
            reach,
          );
    const got = live ?? probable ?? planned;
    const mine = live ? 'ao-vivo' : probable ? 'provavel' : planned ? 'programado' : 'estimado';
    if (BASIS_RANK[mine] > BASIS_RANK[basis]) basis = mine;
    const interval = leg.busesPerHour ? 3600 / leg.busesPerHour : 2 * ctx.p.unknownWaitS;
    const boardAt = got?.boardAt ?? { earliestMs: lo, latestMs: NaN };
    if (Number.isNaN(boardAt.latestMs)) boardAt.latestMs = hi + 2 * interval * 1000;
    const departures = got?.departures ?? { kind: 'sem-dados' };
    rides.push({ legIndex, departures, boardAt });
    // Point estimate: the first live bus at or after the rider, else the anchored planned pass.
    const liveBoard =
      departures.kind === 'ao-vivo'
        ? departures.items.map((d) => nowMs + d.etaS * 1000).find((at) => at >= est)
        : undefined;
    est =
      liveBoard ??
      (departures.kind === 'ao-vivo' ? boardAt.latestMs : Math.max(est, boardAt.earliestMs));
    est += leg.ridingS * 1000;
    lo = boardAt.earliestMs + leg.ridingS * RIDE_FACTOR_LOW * 1000;
    hi = boardAt.latestMs + leg.ridingS * RIDE_FACTOR_HIGH * 1000;
  });
  return {
    rides,
    lo,
    hi,
    est,
    basis,
    minTransferS: ctx.p.minTransferS,
    utcOffsetMin: ctx.p.utcOffsetMin,
  };
}
