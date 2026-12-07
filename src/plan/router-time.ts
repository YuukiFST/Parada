/**
 * Time estimates for the router: in-vehicle seconds per trajeto (learned pace, schedule pace,
 * default speed, in that order) and waiting time from the timetable interval at the hour.
 */
import type { DaySchedule, DayType, Schedules } from '../data/codec';
import { DEFAULT_SPEED_KMH } from '../engine/params';
import { dayPasses, fracAt } from '../state/schedule';
import type { PlanIndex } from './index-build';
import type { AfterTimetable, LiveBus, PlanPace, RideBasis, WaitBasis, WalkParams } from './types';
import { DETOUR_FACTOR, WALK_SPEED_MPS } from './walk-params';

/** One walking model for the planner and `walkPath`'s estimate: measured detour 1.36, 1.2 m/s. */
export const DEFAULT_WALK: WalkParams = { detourFactor: DETOUR_FACTOR, speedMps: WALK_SPEED_MPS };

/**
 * Timetable and default pace run slow against what buses do: observed over estimated ride time
 * between stops had a median of 0.85 (`tabela`) and 0.83 (`padrao`) on the recordings in
 * fixtures/live/ (scripts/eval/plan.ts, docs/como-chegar-roteador.md). Both are multiplied by this.
 */
export const TABLE_PACE_BIAS = 0.85;
/**
 * A stretch counts as learned when the engine has seen at least this many traversals of it
 * (distance-weighted `learnedN`); below it the corrected timetable pace is used.
 */
export const LEARNED_MIN_N = 1;

/** Ranking and timing constants; reasons in docs/como-chegar-roteador.md. */
export interface RouterParams {
  /** Weight of a walking second against a riding second in the ranking cost. */
  walkReluctance: number;
  /** Ranking cost added per transfer (not a duration). */
  transferPenaltyS: number;
  /** Real seconds added per transfer to get off and reach the next stop's curb. */
  minTransferS: number;
  /** Wait assumed for a trajeto with no timetable. */
  unknownWaitS: number;
  /** Seconds a circular line is assumed to stand at its terminal when a ride passes it. */
  loopLayoverS: number;
  /** A trajeto with no planned departure within this many seconds counts as not running. */
  noServiceAfterS: number;
  /** Door-to-stop average speed used to guess when a later leg boards (for its interval). */
  doorToStopMps: number;
  /** Offset of local time from UTC in minutes (Cuiabá: UTC-4, no daylight saving since 2019). */
  utcOffsetMin: number;
}

export const DEFAULT_ROUTER_PARAMS: RouterParams = {
  walkReluctance: 2,
  transferPenaltyS: 300,
  minTransferS: 60,
  unknownWaitS: 900,
  loopLayoverS: 300,
  noServiceAfterS: 3 * 3600,
  doorToStopMps: 4,
  utcOffsetMin: -240,
};

const DEFAULT_PACE = 3.6 / DEFAULT_SPEED_KMH;
/** No trip lasts longer (scripts/guard.ts refuses a build with one). */
const MAX_TRIP_MIN = 180;
const WINDOW_S = 45 * 60;
const DAY_S = 86_400;

interface SchedView {
  /**
   * Planned departures per trajeto: null when the trajeto has no timetable at all (wait
   * unknown), empty when it has one but no trip on this day type (it does not run that day).
   * Local seconds of the day, ascending; the previous day's last trips come first, shifted by
   * -24 h (line 711's 25:00 is today's 01:00). Trips of unknown duration are left out: no time
   * after their first stop would be true.
   */
  deps: (number[] | null)[];
  /** First departure of the day's own table, Infinity when it has none. */
  firstDep: Float64Array;
  /** Median planned trip seconds per trajeto, NaN when unknown. */
  medDurS: Float64Array;
  /** The trajeto the same bus continues on after the last stop of this one, -1 when none. */
  through: Int32Array;
}

/**
 * A line turns around downtown without stopping: line 311's 37 weekday arrivals at Est. Ipiranga
 * all meet a "volta" leaving that stop in the same minute, while at its other end the bus rests
 * for 16 min. The rider may stay aboard when at least this share of the arrivals do.
 */
const THROUGH_SHARE = 0.95;
const THROUGH_WITHIN_S = 60;

function throughTrajetos(ix: PlanIndex, deps: SchedView['deps'], ends: number[][]): Int32Array {
  const byLine = new Map<string, number[]>();
  ix.trajetos.forEach((t, k) => byLine.set(t.lineId, [...(byLine.get(t.lineId) ?? []), k]));
  return Int32Array.from(ix.trajetos, (t, k) => {
    const arrivals = ends[k]!;
    const lastStop = t.stops.at(-1)?.stopId;
    const meets = (next: number[]) =>
      arrivals.filter((s) => {
        const at = next[lowerBound(next, s - THROUGH_WITHIN_S)];
        return at !== undefined && at <= s + THROUGH_WITHIN_S;
      }).length;
    const next = byLine.get(t.lineId)!.find((b) => {
      const d = deps[b];
      if (b === k || ix.circular[k] || !d?.length || arrivals.length === 0) return false;
      if (ix.trajetos[b]!.sentido === t.sentido || ix.trajetos[b]!.stops[0]?.stopId !== lastStop)
        return false;
      return meets(d) >= THROUGH_SHARE * arrivals.length;
    });
    return next ?? -1;
  });
}

const timedTrips = (day: DaySchedule): { depS: number; durS: number }[] =>
  day.depSecs
    .map((depS, i) => ({ depS, durS: (day.durMin[i] ?? 0) * 60 }))
    .filter((x) => x.durS > 0);

const schedCache = new WeakMap<Schedules, Map<string, SchedView>>();

/** The previous day's trips that left up to this long before midnight may still be running. */
const LATE_TRIP_S = MAX_TRIP_MIN * 60;

function schedViewOf(
  ix: PlanIndex,
  schedules: Schedules,
  day: DayType,
  dayBefore: DayType,
): SchedView {
  let byDay = schedCache.get(schedules);
  if (!byDay) schedCache.set(schedules, (byDay = new Map()));
  const key = `${day}|${dayBefore}|${ix.trajetos.length}|${ix.network.builtAt}`;
  const hit = byDay.get(key);
  if (hit) return hit;
  const medDurS = new Float64Array(ix.trajetos.length).fill(NaN);
  const firstDep = new Float64Array(ix.trajetos.length).fill(Infinity);
  const ends: number[][] = ix.trajetos.map(() => []);
  const own = ix.trajetos.map((t, k) => {
    const all = schedules.byTrajeto.get(t.id);
    if (!all) return null;
    const trips = timedTrips(all[day]);
    const durs = trips.map((x) => x.durS).sort((a, b) => a - b);
    if (durs.length > 0) medDurS[k] = durs[durs.length >> 1]!;
    if (trips[0]) firstDep[k] = trips[0].depS;
    ends[k] = trips.map((x) => x.depS + x.durS);
    return trips.map((x) => x.depS);
  });
  const deps = own.map((today, k) => {
    const before = schedules.byTrajeto.get(ix.trajetos[k]!.id)?.[dayBefore];
    if (!today || !before) return today;
    const late = timedTrips(before).filter((x) => x.depS >= DAY_S - LATE_TRIP_S);
    if (late.length === 0) return today;
    if (Number.isNaN(medDurS[k]!)) medDurS[k] = late[0]!.durS;
    return [...late.map((x) => x.depS - DAY_S), ...today].sort((a, b) => a - b);
  });
  const view = { deps, firstDep, medDurS, through: throughTrajetos(ix, own, ends) };
  byDay.set(key, view);
  return view;
}

/** First index with xs[i] >= v. */
function lowerBound(xs: number[], v: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface QueryCtx {
  ix: PlanIndex;
  p: RouterParams;
  walk: WalkParams;
  pace: PlanPace;
  nowMs: number;
  /** Departure time in local seconds after midnight. */
  depLocalS: number;
  /** Local midnight of the departure day, ms epoch. */
  midnightMs: number;
  dayType: DayType;
  dayBefore: DayType;
  schedules: Schedules | null;
  sched: SchedView | null;
  fromX: number;
  fromY: number;
  /** Boardings rejected because no planned bus runs soon (for the no-route reason). */
  notRunning: number;
  /** Buses on the road per trajeto index, for trips past the timetable (empty without live). */
  live: Map<number, LiveBus[]>;
  /** Outputs of the last `waitAt` call. */
  waitBasis: WaitBasis;
  perHour: number;
  /** Set with `waitBasis` `onibus-na-rua`: whether that bus's line was reported. */
  afterTimetable: AfterTimetable | null;
}

export function makeCtx(
  ix: PlanIndex,
  from: { x: number; y: number },
  departAtMs: number,
  walk: Partial<WalkParams> | undefined,
  pace: PlanPace | undefined,
  schedules: Schedules | null | undefined,
  p: RouterParams = DEFAULT_ROUTER_PARAMS,
  liveBuses: readonly LiveBus[] = [],
): QueryCtx {
  const live = new Map<number, LiveBus[]>();
  for (const b of liveBuses) {
    const t = ix.trajIdx.get(b.trajetoId);
    if (t === undefined || !Number.isFinite(b.distM)) continue;
    const list = live.get(t);
    if (list) list.push(b);
    else live.set(t, [b]);
  }
  const localMs = departAtMs + p.utcOffsetMin * 60_000;
  const depLocalS = (((localMs / 1000) % DAY_S) + DAY_S) % DAY_S;
  const dayTypeAt = (ms: number): DayType => {
    const wd = new Date(ms).getUTCDay();
    return wd === 0 ? 'domingo' : wd === 6 ? 'sabado' : 'util';
  };
  const dayType = dayTypeAt(localMs);
  const dayBefore = dayTypeAt(localMs - DAY_S * 1000);
  ix.scratch.stamp++;
  return {
    ix,
    p,
    walk: { ...DEFAULT_WALK, ...walk },
    pace: pace ?? {},
    nowMs: departAtMs,
    depLocalS,
    midnightMs: departAtMs - depLocalS * 1000,
    dayType,
    dayBefore,
    schedules: schedules ?? null,
    sched: schedules ? schedViewOf(ix, schedules, dayType, dayBefore) : null,
    fromX: from.x,
    fromY: from.y,
    notRunning: 0,
    live,
    waitBasis: 'desconhecido',
    perHour: NaN,
    afterTimetable: null,
  };
}

/** Fill the cumulative ride seconds of trajeto t for this query, once. */
export function ensureRide(ctx: QueryCtx, t: number): void {
  const sc = ctx.ix.scratch;
  if (sc.rideStamp[t] === sc.stamp) return;
  sc.rideStamp[t] = sc.stamp;
  const ix = ctx.ix;
  const traj = ix.trajetos[t]!;
  const prior = ctx.pace.prior?.get(traj.id);
  const pace = (prior ?? DEFAULT_PACE) * TABLE_PACE_BIAS;
  const model = ctx.pace.model;
  sc.rideSource[t] = prior !== undefined ? 1 : 0;
  const a = ix.trajStart[t]!;
  const b = ix.trajStart[t + 1]!;
  sc.rideCum[a] = 0;
  sc.learnCum[a] = 0;
  for (let p = a + 1; p < b; p++) {
    const gap = ix.posGapM[p]!;
    const along = ix.posDistM[p]! - ix.posDistM[p - 1]!;
    let sec = gap * pace;
    let learned = 0;
    if (model && gap === along && along > 0) {
      const r = model.remaining(traj.id, ix.posDistM[p - 1]!, ix.posDistM[p]!, ctx.nowMs);
      // Unlearned stretches keep the corrected timetable pace (the model's own fallback is the
      // uncorrected prior); learned ones take the engine's segment speeds.
      if (r.learnedN >= LEARNED_MIN_N) {
        sec = r.sec;
        learned = r.learnedN * along;
      }
    }
    sc.rideCum[p] = sc.rideCum[p - 1]! + sec;
    sc.learnCum[p] = sc.learnCum[p - 1]! + learned;
  }
}

/** Number of stops of trajeto t, and the length of its scan (doubled minus one for loops). */
export function scanLength(ix: PlanIndex, t: number): { n: number; len: number } {
  const n = ix.trajStart[t + 1]! - ix.trajStart[t]!;
  return { n, len: ix.circular[t] ? 2 * n - 2 : n };
}

/** Local stop-position of doubled index i (loops repeat after the terminal). */
export function localPos(n: number, i: number): number {
  return i < n ? i : i - (n - 1);
}

/** Cumulative ride seconds at doubled index i of trajeto t (ensureRide first). */
export function rideAt(ctx: QueryCtx, t: number, n: number, i: number): number {
  const a = ctx.ix.trajStart[t]!;
  const cum = ctx.ix.scratch.rideCum;
  if (i < n) return cum[a + i]!;
  return cum[a + n - 1]! + ctx.p.loopLayoverS + cum[a + i - (n - 1)]!;
}

/** Distance along the trajeto between doubled indices (for leg metres). */
export function distBetween(ix: PlanIndex, t: number, n: number, i: number, j: number): number {
  const a = ix.trajStart[t]!;
  const upTo = (k: number) => {
    let d = 0;
    for (let p = a + 1; p <= a + k; p++) d += ix.posGapM[p]!;
    return d;
  };
  const at = (k: number) => (k < n ? upTo(k) : upTo(n - 1) + upTo(k - (n - 1)));
  return at(j) - at(i);
}

/** Basis of the in-vehicle time between doubled indices i < j of trajeto t. */
export function rideBasis(ctx: QueryCtx, t: number, n: number, i: number, j: number): RideBasis {
  const a = ctx.ix.trajStart[t]!;
  const learn = ctx.ix.scratch.learnCum;
  const cumL = (k: number) => (k < n ? learn[a + k]! : learn[a + n - 1]! + learn[a + k - (n - 1)]!);
  const metres = distBetween(ctx.ix, t, n, i, j);
  if (ctx.pace.model && metres > 0 && (cumL(j) - cumL(i)) / metres >= 1) return 'aprendido';
  return ctx.ix.scratch.rideSource[t] === 1 ? 'tabela' : 'padrao';
}

/**
 * Expected wait (s) to board trajeto t at stop-position `pos` when arriving there at local
 * second `atLocalS`: half the planned interval around that time, else the time to the next
 * planned bus, else `unknownWaitS`. Infinity when no planned bus passes within
 * `noServiceAfterS`. Sets ctx.waitBasis and ctx.perHour.
 */
export function waitAt(ctx: QueryCtx, t: number, pos: number, atLocalS: number): number {
  const deps = ctx.sched?.deps[t] ?? null;
  ctx.afterTimetable = null;
  // No timetable, or (in the "everything running" rerun for the no-route reason) none today.
  const firstDep = ctx.sched?.firstDep[t] ?? Infinity;
  if (!deps || (firstDep === Infinity && ctx.p.noServiceAfterS === Infinity)) {
    ctx.waitBasis = 'desconhecido';
    ctx.perHour = NaN;
    return ctx.p.unknownWaitS;
  }
  const ix = ctx.ix;
  const traj = ix.trajetos[t]!;
  const med = ctx.sched!.medDurS[t]!;
  const frac = traj.lengthM > 0 ? ix.posDistM[ix.trajStart[t]! + pos]! / traj.lengthM : 0;
  const a = ix.trajStart[t]!;
  const offset = Number.isFinite(med) ? frac * med : ix.scratch.rideCum[a + pos]!;
  const x = atLocalS - offset;
  const k = lowerBound(deps, x);
  const next = k < deps.length ? deps[k]! : firstDep + DAY_S;
  // No planned bus left within the service horizon (the window below would still count the
  // evening's last, already gone): only a bus on the road can serve this stop now.
  if (next - x > ctx.p.noServiceAfterS) {
    const w = liveWait(ctx, t, pos, atLocalS);
    if (w === Infinity) ctx.notRunning++;
    return w;
  }
  const n = lowerBound(deps, x + WINDOW_S) - lowerBound(deps, x - WINDOW_S);
  ctx.perHour = (n * 3600) / (2 * WINDOW_S);
  if (n >= 2) {
    ctx.waitBasis = 'intervalo-tabela';
    return (2 * WINDOW_S) / n / 2;
  }
  ctx.waitBasis = 'proxima-tabela';
  return Math.max(0, next - x);
}

/** Cumulative ride seconds of trajeto t at `distM` along it, interpolated between stops. */
function rideCumAtM(ctx: QueryCtx, t: number, distM: number): number {
  const ix = ctx.ix;
  const a = ix.trajStart[t]!;
  const b = ix.trajStart[t + 1]!;
  const cum = ix.scratch.rideCum;
  if (distM <= ix.posDistM[a]!) return cum[a]!;
  for (let p = a + 1; p < b; p++) {
    const d1 = ix.posDistM[p]!;
    if (d1 < distM) continue;
    const d0 = ix.posDistM[p - 1]!;
    const f = d1 > d0 ? Math.min(1, Math.max(0, (distM - d0) / (d1 - d0))) : 1;
    return cum[p - 1]! + f * (cum[p]! - cum[p - 1]!);
  }
  return Infinity; // past the last stop: the trip is over
}

/**
 * Wait (s) for the first bus on the road on trajeto t that reaches stop-position `pos` at or
 * after the rider (`atLocalS`), from its position at the departure time and the router's pace.
 * A bus with a reported line wins over an earlier one with an inferred line. Infinity when none.
 */
function liveWait(ctx: QueryCtx, t: number, pos: number, atLocalS: number): number {
  const buses = ctx.live.get(t);
  if (!buses) return Infinity;
  ensureRide(ctx, t);
  const stopCum = ctx.ix.scratch.rideCum[ctx.ix.trajStart[t]! + pos]!;
  let best = Infinity;
  let bestGuess = Infinity;
  for (const b of buses) {
    const eta = stopCum - rideCumAtM(ctx, t, b.distM);
    if (!(eta >= 0)) continue;
    const w = ctx.depLocalS + eta - atLocalS;
    if (w < 0) continue;
    if (b.lineReported) best = Math.min(best, w);
    else bestGuess = Math.min(bestGuess, w);
  }
  if (best === Infinity && bestGuess === Infinity) return Infinity;
  ctx.waitBasis = 'onibus-na-rua';
  ctx.perHour = NaN;
  ctx.afterTimetable = best < Infinity ? 'linha-informada' : 'linha-provavel';
  return best < Infinity ? best : bestGuess;
}

/**
 * Planned passes of trajeto t at stop-position pos on ctx's local day, local seconds, ascending,
 * from `fromLocalS` on: the times the stop screen shows (`dayPasses`). Null without a timetable.
 */
export function plannedPasses(
  ctx: QueryCtx,
  t: number,
  pos: number,
  fromLocalS: number,
): number[] | null {
  const traj = ctx.ix.trajetos[t]!;
  const rec = ctx.schedules?.byTrajeto.get(traj.id);
  if (!rec) return null;
  const frac = pos === 0 ? 0 : fracAt(traj, traj.stops[pos]!.distM);
  return dayPasses(rec, ctx.dayType, ctx.dayBefore, frac).filter(
    (s) => s >= Math.max(0, fromLocalS) && s < DAY_S,
  );
}
