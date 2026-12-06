/**
 * Time estimates for the router: in-vehicle seconds per trajeto (learned pace, schedule pace,
 * default speed, in that order) and waiting time from the timetable interval at the hour.
 */
import type { DayType, Schedules } from '../data/codec';
import { DEFAULT_SPEED_KMH } from '../engine/params';
import type { PlanIndex } from './index-build';
import type { PlanPace, RideBasis, WaitBasis, WalkParams } from './types';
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
const WINDOW_S = 45 * 60;
const DAY_S = 86_400;

interface SchedView {
  deps: (number[] | null)[];
  /** Median planned trip seconds per trajeto, NaN when unknown. */
  medDurS: Float64Array;
}

const schedCache = new WeakMap<Schedules, Map<string, SchedView>>();

function schedViewOf(ix: PlanIndex, schedules: Schedules, day: DayType): SchedView {
  let byDay = schedCache.get(schedules);
  if (!byDay) schedCache.set(schedules, (byDay = new Map()));
  const key = `${day}|${ix.trajetos.length}|${ix.network.builtAt}`;
  const hit = byDay.get(key);
  if (hit) return hit;
  const medDurS = new Float64Array(ix.trajetos.length).fill(NaN);
  const deps = ix.trajetos.map((t, k) => {
    const rec = schedules.byTrajeto.get(t.id)?.[day];
    if (!rec || rec.depSecs.length === 0) return null;
    const durs = rec.durMin.filter((d) => d > 0).sort((a, b) => a - b);
    if (durs.length > 0) medDurS[k] = durs[durs.length >> 1]! * 60;
    return rec.depSecs;
  });
  const view = { deps, medDurS };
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
  sched: SchedView | null;
  fromX: number;
  fromY: number;
  /** Boardings rejected because no planned bus runs soon (for the no-route reason). */
  notRunning: number;
  /** Outputs of the last `waitAt` call. */
  waitBasis: WaitBasis;
  perHour: number;
}

export function makeCtx(
  ix: PlanIndex,
  from: { x: number; y: number },
  departAtMs: number,
  walk: Partial<WalkParams> | undefined,
  pace: PlanPace | undefined,
  schedules: Schedules | null | undefined,
  p: RouterParams = DEFAULT_ROUTER_PARAMS,
): QueryCtx {
  const localMs = departAtMs + p.utcOffsetMin * 60_000;
  const depLocalS = (((localMs / 1000) % DAY_S) + DAY_S) % DAY_S;
  const wd = new Date(localMs).getUTCDay();
  const dayType: DayType = wd === 0 ? 'domingo' : wd === 6 ? 'sabado' : 'util';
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
    sched: schedules ? schedViewOf(ix, schedules, dayType) : null,
    fromX: from.x,
    fromY: from.y,
    notRunning: 0,
    waitBasis: 'desconhecido',
    perHour: NaN,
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
  if (!deps) {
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
  const n = lowerBound(deps, x + WINDOW_S) - lowerBound(deps, x - WINDOW_S);
  ctx.perHour = (n * 3600) / (2 * WINDOW_S);
  if (n >= 2) {
    ctx.waitBasis = 'intervalo-tabela';
    return (2 * WINDOW_S) / n / 2;
  }
  const k = lowerBound(deps, x);
  const next = k < deps.length ? deps[k]! : deps[0]! + DAY_S;
  if (next - x > ctx.p.noServiceAfterS) {
    ctx.notRunning++;
    return Infinity;
  }
  ctx.waitBasis = 'proxima-tabela';
  return Math.max(0, next - x);
}

/** Planned passes of trajeto t at stop-position pos, local seconds, from `fromLocalS` on. */
export function plannedPasses(
  ctx: QueryCtx,
  t: number,
  pos: number,
  fromLocalS: number,
  count: number,
): number[] {
  const deps = ctx.sched?.deps[t] ?? null;
  if (!deps) return [];
  const ix = ctx.ix;
  const traj = ix.trajetos[t]!;
  const med = ctx.sched!.medDurS[t]!;
  const frac = traj.lengthM > 0 ? ix.posDistM[ix.trajStart[t]! + pos]! / traj.lengthM : 0;
  const offset = Number.isFinite(med) ? frac * med : 0;
  const out: number[] = [];
  for (let k = lowerBound(deps, fromLocalS - offset); k < deps.length && out.length < count; k++)
    out.push(deps[k]! + offset);
  return out;
}
