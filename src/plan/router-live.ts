/**
 * `enrichWithLive`: next buses at each boarding stop and an expected arrival range. A ride's
 * departures are either all live (engine arrivals of buses on that trajeto) or all planned
 * (timetable), never a mix; the arrival range widens when it rests on the timetable.
 */
import type { Arrival, Confidence } from '../core/types';
import type { Schedules } from '../data/codec';
import type { PlanIndex } from './index-build';
import { etaBounds } from '../state/etaRange';
import { DEFAULT_ROUTER_PARAMS, makeCtx, plannedPasses, type QueryCtx } from './router-time';
import type {
  Departures,
  Itinerary,
  LiveItinerary,
  RideLeg,
  RideLegLive,
  TimeRange,
} from './types';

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

/**
 * Buses of the leg's trajeto, soonest first, each between the ends of its measured range
 * (`etaBounds`), and the boarding they allow. `catchable` goes by the early end: a rider is never
 * told they catch a bus that may already have passed.
 */
function busesFor(
  leg: RideLeg,
  arrivals: readonly Arrival[],
  nowMs: number,
  reach: TimeRange,
  levelOf: (a: Arrival) => Confidence,
) {
  const mine = arrivals
    .filter((a) => a.trajetoId === leg.trajetoId && a.lineId === leg.lineId)
    .sort((a, b) => a.etaSec - b.etaSec)
    .map((a) => {
      const { loS, hiS } = etaBounds(a.etaSec, levelOf(a));
      const loMs = nowMs + loS * 1000;
      return {
        a,
        earliestS: Math.floor(loS),
        loMs,
        hiMs: nowMs + hiS * 1000,
        catchable: loMs >= reach.latestMs,
      };
    });
  const forLo = mine.find((b) => b.hiMs >= reach.earliestMs);
  if (!forLo) return null;
  const forHi = mine.find((b) => b.catchable);
  return {
    mine,
    boardAt: {
      earliestMs: Math.max(reach.earliestMs, forLo.loMs),
      // No live bus surely after the rider arrives: the next one is beyond what is tracked.
      latestMs: forHi ? forHi.hiMs : NaN,
    },
  };
}

type Boarding = { departures: Departures; boardAt: TimeRange };

function liveFor(
  leg: RideLeg,
  arrivals: readonly Arrival[],
  nowMs: number,
  reach: TimeRange,
): Boarding | null {
  const got = busesFor(leg, arrivals, nowMs, reach, (a) => a.confidence);
  if (!got) return null;
  const items = got.mine.map(({ a, earliestS, catchable }) => ({
    vehicleId: a.vehicleId,
    prefixo: a.prefixo,
    etaS: Math.round(a.etaSec),
    earliestS,
    confidence: a.confidence,
    catchable,
  }));
  return { departures: { kind: 'ao-vivo', items }, boardAt: got.boardAt };
}

/**
 * Past the timetable, an inferred-line bus on the leg's trajeto (the app excludes these from live
 * departures): an approximate time with the widest range (`baixa`), never live.
 */
function probableFor(
  leg: RideLeg,
  arrivals: readonly Arrival[],
  nowMs: number,
  reach: TimeRange,
): Boarding | null {
  const got = busesFor(leg, arrivals, nowMs, reach, () => 'baixa');
  if (!got) return null;
  const items = got.mine.map(({ a, earliestS, catchable }) => ({
    vehicleId: a.vehicleId,
    prefixo: a.prefixo,
    approxS: Math.round(a.etaSec / 60) * 60,
    earliestS,
    catchable,
  }));
  return { departures: { kind: 'provavel', items }, boardAt: got.boardAt };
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
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Within this wait a transfer is worth starting for; past it a later first bus is looked for. */
export const CONNECTION_WAIT_MIN = 60;

/**
 * Planned passes from `fromMs` on (ms), each read in the timetable of the day it falls on (a line
 * may not run on Sunday): those of the next `NOT_RUNNING_H` hours' days, else of the first day
 * within a week that has one. Null when the trajeto has no timetable.
 */
function passesFrom(
  ix: PlanIndex,
  sch: Schedules,
  t: number,
  pos: number,
  fromMs: number,
): number[] | null {
  const out: number[] = [];
  let at = fromMs;
  for (let d = 0; d <= 7; d++) {
    const ctx = makeCtx(ix, { x: 0, y: 0 }, at, undefined, undefined, sch);
    const day = plannedPasses(ctx, t, pos, ctx.depLocalS);
    if (!day) return null;
    for (const s of day) out.push(ctx.midnightMs + s * 1000);
    at = ctx.midnightMs + DAY_MS;
    if (out.length > 0 && at > fromMs + NOT_RUNNING_H * HOUR_MS) break;
  }
  return out;
}

/**
 * Timetable departures, anchored: the rider boards the first planned pass they surely reach
 * (`reach.latestMs`), so the boarding is a clock time, not a band of early and late buses and a
 * second interval (owner, 2026-12-05: "12–74 min" is honest but useless). With nothing in the next
 * `NOT_RUNNING_H` hours the line is not running now, and the next pass is said instead.
 */
function plannedFor(
  ctx: QueryCtx,
  t: number,
  pos: number,
  reach: TimeRange,
  sch: Schedules,
): Boarding | null {
  const passes = passesFrom(ctx.ix, sch, t, pos, reach.latestMs);
  const anchor = passes?.[0];
  if (!passes || anchor === undefined) return null;
  const boardAt = { earliestMs: anchor, latestMs: anchor };
  if (anchor - reach.latestMs > NOT_RUNNING_H * HOUR_MS) {
    const localDay = (ms: number) => Math.floor((ms + ctx.p.utcOffsetMin * 60_000) / DAY_MS);
    const tomorrow = localDay(anchor) > localDay(reach.latestMs);
    return { departures: { kind: 'fora-de-hora', nextAtMs: anchor, tomorrow }, boardAt };
  }
  const items = passes
    .slice(0, 4)
    .map((p) => ({ atMs: p, atFirstStop: pos === 0, catchable: true }));
  return { departures: { kind: 'programado', items }, boardAt };
}

type Core = ReturnType<typeof enrichCore>;

/**
 * The trip on its first later service: the first pass of the first line, from `fromMs` on, whose
 * connections each leave within `waitMs` of the rider surely being there. Null when no pass within
 * a week does.
 */
function firstService(
  ix: PlanIndex,
  it: Itinerary,
  sch: Schedules,
  fromMs: number,
  waitMs: number,
): { atMs: number; core: Core } | null {
  const leg = it.legs.find((l) => l.kind === 'ride');
  const bp = leg && boardPos(ix, leg);
  if (!bp) return null;
  const walkMs =
    it.legs[0]?.kind === 'walk' ? Math.ceil(it.legs[0].durationS * WALK_FACTOR_HIGH * 1000) : 0;
  let from = fromMs;
  for (let tries = 0; tries < 60 && from < fromMs + 7 * DAY_MS; tries++) {
    const atMs = passesFrom(ix, sch, bp.t, bp.pos, from)?.[0];
    if (atMs === undefined) return null;
    const core = enrichCore(
      ix,
      it,
      () => [],
      sch,
      atMs - walkMs,
      () => false,
    );
    const late = core.rides.findIndex(
      (r, i) =>
        i > 0 && r.boardAt.earliestMs - r.reachMs > waitMs && r.departures.kind !== 'sem-dados',
    );
    if (late < 0) return { atMs, core };
    // Skip the passes too early for that connection even after the longest accepted waits before it.
    const { reachMs, boardAt } = core.rides[late]!;
    from = Math.max(atMs + 1000, atMs + (boardAt.earliestMs - reachMs) - waitMs * late);
  }
  return null;
}

/**
 * The first service worth starting: connections within `CONNECTION_WAIT_MIN`, unless that one
 * leaves over `NOT_RUNNING_H` hours after the first whose connections run at all.
 */
function laterService(ix: PlanIndex, it: Itinerary, sch: Schedules, fromMs: number) {
  const any = firstService(ix, it, sch, fromMs, NOT_RUNNING_H * HOUR_MS);
  const good = firstService(ix, it, sch, any?.atMs ?? fromMs, CONNECTION_WAIT_MIN * 60_000);
  return good && (!any || good.atMs - any.atMs <= NOT_RUNNING_H * HOUR_MS) ? good : any;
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
  const localDay = (ms: number) =>
    Math.floor((ms + DEFAULT_ROUTER_PARAMS.utcOffsetMin * 60_000) / DAY_MS);
  let core = enrichCore(ix, itinerary, arrivalsAt, schedules, nowMs, exclude);
  let later: number | null = null;
  const off = core.rides[0]?.departures;
  if (off?.kind === 'fora-de-hora') later = off.nextAtMs;
  // A ride that only runs on a later service (the first bus still runs tonight, the next one not):
  // the whole trip moves to that service, so the rider is not left at a transfer overnight.
  if (
    schedules &&
    core.rides.length > 1 &&
    core.rides.some((r) => r.departures.kind === 'fora-de-hora')
  ) {
    const found = laterService(ix, itinerary, schedules, later ?? core.rides[0]!.reachMs);
    if (found) {
      core = found.core;
      later = found.atMs;
      // Still true of the first line itself: it is not running now.
      if (off?.kind === 'fora-de-hora')
        core.rides[0]!.departures = {
          ...off,
          nextAtMs: later,
          tomorrow: localDay(later) > localDay(nowMs),
        };
    }
  }
  const { lo, hi, rides, basis, est } = core;
  // The night's wait is not part of the trip: it starts when the rider leaves for the first bus.
  const walk0 = itinerary.legs[0]?.kind === 'walk' ? itinerary.legs[0].durationS : 0;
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
  /** `reachMs`: when the rider is surely at the stop. */
  const rides: (RideLegLive & { reachMs: number })[] = [];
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
    rides.push({ legIndex, departures, boardAt, reachMs: reach.latestMs });
    // Point estimate: the live bus the rider surely catches, else the anchored planned pass.
    const caught =
      departures.kind === 'ao-vivo' ? departures.items.find((d) => d.catchable) : undefined;
    est = caught
      ? nowMs + caught.etaS * 1000
      : departures.kind === 'ao-vivo'
        ? boardAt.latestMs
        : Math.max(est, boardAt.earliestMs);
    est += leg.ridingS * 1000;
    lo = boardAt.earliestMs + leg.ridingS * RIDE_FACTOR_LOW * 1000;
    hi = boardAt.latestMs + leg.ridingS * RIDE_FACTOR_HIGH * 1000;
  });
  return { rides, lo, hi, est, basis };
}
