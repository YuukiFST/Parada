/**
 * `planTrips`: ranked bus itineraries from a point to a point. Labels come from the backward
 * search (router-search.ts); the forward pass tries every trajeto at every stop within walking
 * reach of the origin and keeps, per first trajeto and transfer count, the best way to finish.
 */
import { forEachStopWithin, KX, KY, MAX_RIDES, type PlanIndex } from './index-build';
import { buildItinerary, chainAfter, walkOnlyItinerary, type RideSpec } from './router-build';
import { enrichWithLive } from './router-live';
import { isUseful, rankItineraries } from './router-rank';
import { computeLabels, straightRadius, walkSeconds } from './router-search';
import {
  DEFAULT_ROUTER_PARAMS,
  ensureRide,
  localPos,
  makeCtx,
  rideAt,
  scanLength,
  waitAt,
  type QueryCtx,
  type RouterParams,
} from './router-time';
import type { Itinerary, LatLng, NextService, NoRouteReason, PlanQuery, PlanResult } from './types';

export const DEFAULT_MAX_WALK_M = 800;
export const DEFAULT_MAX_TRANSFERS = 1;
export const DEFAULT_LIMIT = 5;
/** Local hour from which the next service is searched (first departures start about 04:30). */
export const SERVICE_START_H = 4;
/**
 * When the buses only run tomorrow, walking now is offered up to this street distance (about
 * 70 min at 1.2 m/s) whenever it arrives before tomorrow's first bus trip would.
 */
export const NIGHT_WALK_MAX_M = 5000;
/** Searches for the next service, each `noServiceAfterS` later than the last (04:00 to 13:00). */
const NEXT_SERVICE_STEPS = 4;

export function toLocal(p: LatLng): { x: number; y: number } {
  return { x: p.lng * KX, y: p.lat * KY };
}

/** Best first rides per (trajeto, transfers after it), found from the origin's stops. */
export interface FirstRide {
  ride: RideSpec;
  transfers: number;
  accessStop: number;
  cost: number;
}

/**
 * For each stop within walking reach of `origin` and each trajeto at it, scan forward and call
 * `keep` with the cost of finishing through each later stop with 0..maxTransfers transfers.
 */
export function forwardPass(
  ctx: QueryCtx,
  origin: { x: number; y: number },
  maxWalkM: number,
  maxTransfers: number,
  keep: (accessStop: number, ride: RideSpec, transfers: number, cost: number) => void,
): number {
  const ix = ctx.ix;
  const sc = ix.scratch;
  let accessCount = 0;
  forEachStopWithin(ix, origin.x, origin.y, straightRadius(ctx, maxWalkM), (s, d) => {
    accessCount++;
    const walkS = walkSeconds(ctx, d);
    const walkCost = walkS * ctx.p.walkReluctance;
    for (let q = ix.spStart[s]!; q < ix.spStart[s + 1]!; q++) {
      const g = ix.spPos[q]!;
      const t = ix.posTraj[g]!;
      const k = g - ix.trajStart[t]!;
      const { n } = scanLength(ix, t);
      if (k >= n - 1) continue;
      ensureRide(ctx, t);
      const w = waitAt(ctx, t, k, ctx.depLocalS + walkS);
      if (w === Infinity) continue;
      const base = walkCost + w - rideAt(ctx, t, n, k);
      const end = ix.circular[t] ? k + n - 2 : n - 1;
      for (let j = k + 1; j <= end; j++) {
        const y = ix.posStop[ix.trajStart[t]! + localPos(n, j)]!;
        if (y < 0 || y === s) continue;
        const atY = base + rideAt(ctx, t, n, j);
        const e = sc.egress[y]!;
        if (e < Infinity) keep(s, { t, k, j }, 0, atY + e);
        for (let c = 1; c <= maxTransfers; c++) {
          const x = sc.xfer[c - 1]![y]!;
          if (x < Infinity) keep(s, { t, k, j }, c, atY + x);
        }
      }
    }
  });
  return accessCount;
}

/**
 * Why nothing was found. `withoutServiceLimit` reruns the search with every trajeto treated as
 * running: a result there means the connection exists but no planned bus runs on it soon.
 */
export function noRouteReason(
  access: number,
  egress: number,
  found: number,
  withoutServiceLimit: () => number,
): NoRouteReason | null {
  if (found > 0) return null;
  if (access === 0) return 'sem-ponto-na-origem';
  if (egress === 0) return 'sem-ponto-no-destino';
  return withoutServiceLimit() > 0 ? 'sem-servico-no-horario' : 'sem-conexao';
}

/** Candidate itineraries before ranking, and the counts behind the no-route reason. */
function candidates(ix: PlanIndex, q: PlanQuery, params: RouterParams) {
  const maxWalkM = q.maxWalkM ?? DEFAULT_MAX_WALK_M;
  const maxTransfers = Math.min(
    MAX_RIDES - 1,
    Math.max(0, q.maxTransfers ?? DEFAULT_MAX_TRANSFERS),
  );
  const from = toLocal(q.from);
  const to = toLocal(q.to);
  const ctx = makeCtx(ix, from, q.departAtMs, q.walk, q.pace, q.schedules, params, q.live?.buses);
  const directM = Math.hypot(to.x - from.x, to.y - from.y);
  const directWalkM = Math.round(directM * ctx.walk.detourFactor);
  const egress = computeLabels(ctx, to.x, to.y, maxWalkM, maxTransfers + 1);

  const best = new Map<number, FirstRide>();
  const access = forwardPass(ctx, from, maxWalkM, maxTransfers, (s, ride, transfers, cost) => {
    const key = ride.t * MAX_RIDES + transfers;
    const cur = best.get(key);
    if (!cur || cost < cur.cost) best.set(key, { ride, transfers, accessStop: s, cost });
  });

  const built: Itinerary[] = [];
  for (const f of best.values()) {
    const it = buildItinerary(ctx, q.from, q.to, chainAfter(ctx, f.ride, f.transfers));
    if (it) built.push(it);
  }
  return { ctx, built, access, egress, directM, directWalkM };
}

/** Local clock of the first boarding of a bus itinerary planned from `departAtMs`, ms. */
function firstBoardMs(it: Itinerary, departAtMs: number): number {
  let s = 0;
  for (const l of it.legs) {
    if (l.kind === 'walk') s += l.durationS;
    else return departAtMs + (s + l.waitS) * 1000;
  }
  return departAtMs;
}

function firstWalkS(it: Itinerary): number {
  const l = it.legs[0];
  return l?.kind === 'walk' ? l.durationS : 0;
}

/** The next `SERVICE_START_H` local o'clock at or after `ms`. */
function serviceStartAfter(ms: number, utcOffsetMin: number): { at: number; tomorrow: boolean } {
  const day = 86_400_000;
  const local = ms + utcOffsetMin * 60_000;
  const midnight = local - (((local % day) + day) % day);
  const today = midnight + SERVICE_START_H * 3_600_000 - utcOffsetMin * 60_000;
  return ms <= today ? { at: today, tomorrow: false } : { at: today + day, tomorrow: true };
}

/**
 * Bus itineraries for the next service: planned from the service start, then again from just
 * before the earliest one leaves, so no option carries the night's wait in its duration.
 */
function planNextService(
  ix: PlanIndex,
  q: PlanQuery,
  params: RouterParams,
): { result: PlanResult; next: NextService } | null {
  const start = serviceStartAfter(q.departAtMs, params.utcOffsetMin);
  // Tomorrow's buses are not today's: no live buses, timetable only.
  const base: PlanQuery = { ...q, nextDay: false };
  delete base.live;
  const buses = (r: PlanResult) => r.itineraries.filter((i) => !i.walkOnly);
  // Lines start later on Sundays: step through the morning by the service horizon.
  let first = planTrips(ix, { ...base, departAtMs: start.at }, params);
  for (let k = 1; k < NEXT_SERVICE_STEPS && buses(first).length === 0; k++) {
    start.at += params.noServiceAfterS * 1000;
    first = planTrips(ix, { ...base, departAtMs: start.at }, params);
  }
  if (buses(first).length === 0) return null;
  const leave = Math.min(
    ...buses(first).map((i) => firstBoardMs(i, start.at) - firstWalkS(i) * 1000),
  );
  const again = planTrips(ix, { ...base, departAtMs: Math.max(start.at, leave) }, params);
  const result = buses(again).length > 0 ? again : first;
  const at = result === again ? Math.max(start.at, leave) : start.at;
  const firstDepartureMs = Math.min(...buses(result).map((i) => firstBoardMs(i, at)));
  return { result, next: { departAtMs: at, firstDepartureMs, tomorrow: start.tomorrow } };
}

export function planTrips(
  ix: PlanIndex,
  q: PlanQuery,
  params: RouterParams = DEFAULT_ROUTER_PARAMS,
): PlanResult {
  const { ctx, built, access, egress, directM, directWalkM } = candidates(ix, q, params);
  const walkAll = walkOnlyItinerary(ctx, q.from, q.to);
  const ranked = rankItineraries(ctx, built, walkAll, {
    directWalkM,
    to: q.to,
    limit: q.limit ?? DEFAULT_LIMIT,
  });
  // Near the end of service the search may count the evening's last bus as caught while the
  // anchored departure (the bus the rider surely reaches) is tomorrow's: with `nextDay`, such a
  // timetable option is tonight's no longer, and the next service is planned instead.
  const gone = (it: Itinerary) =>
    !it.walkOnly &&
    !!q.schedules &&
    it.legs.every((l) => l.kind === 'walk' || l.afterTimetable === null) &&
    enrichWithLive(ix, it, () => [], q.schedules, q.departAtMs).rides.some(
      (r) => r.departures.kind === 'fora-de-hora',
    );
  const itineraries = q.nextDay ? ranked.filter((it) => !gone(it)) : ranked;
  const endedTonight = itineraries.length < ranked.length;
  const walkOnly = itineraries.some((i) => i.walkOnly);
  const buses = itineraries.filter((i) => !i.walkOnly).length;
  // Everything running: a connection exists when a useful trip appears, however long its wait.
  const relaxed = () => {
    if (ctx.notRunning === 0) return 0;
    const r = candidates(ix, q, { ...params, noServiceAfterS: Infinity });
    return r.built.filter((it) => isUseful(r.ctx, it, r.directWalkM, q.to)).length;
  };
  // Walking is the answer when it is listed (rankItineraries says when).
  const noRoute = buses > 0 || walkOnly ? null : noRouteReason(access, egress, buses, relaxed);
  const overTonight =
    buses === 0 && (noRoute === 'sem-servico-no-horario' || endedTonight || relaxed() > 0);
  if (q.nextDay && overTonight && access > 0 && egress > 0) {
    const later = planNextService(ix, q, params);
    if (later) {
      const busIts = later.result.itineraries.filter((i) => !i.walkOnly);
      // Walking now stays offered when it arrives before tomorrow's fastest bus trip would.
      const busArrive = Math.min(
        ...busIts.map((i) => later.next.departAtMs + i.totals.durationS * 1000),
      );
      const walkNow =
        walkAll.totals.walkM <= NIGHT_WALK_MAX_M &&
        q.departAtMs + walkAll.totals.durationS * 1000 < busArrive;
      return {
        ...later.result,
        itineraries: walkNow ? [...busIts, walkAll] : busIts,
        nextService: later.next,
        directM: Math.round(directM),
        directWalkM,
        accessStops: access,
        egressStops: egress,
      };
    }
  }
  return {
    itineraries,
    noRoute,
    nextService: null,
    directM: Math.round(directM),
    directWalkM,
    accessStops: access,
    egressStops: egress,
  };
}
