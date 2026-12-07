/**
 * `planTrips`: every way from a point to a point with the fewest buses, least walking first.
 * Labels come from the backward search (router-search.ts); the forward pass tries every trajeto at
 * every stop within walking reach of the origin and keeps the best direct ride per trajeto (or,
 * for two transfers, the best way to finish); router-pairs.ts has the best way to ride each pair
 * of lines.
 */
import { forEachStopWithin, KX, KY, MAX_RIDES, type PlanIndex } from './index-build';
import {
  buildItinerary,
  chainAfter,
  chainWalkM,
  walkOnlyItinerary,
  type RideSpec,
} from './router-build';
import { enrichWithLive, NOT_RUNNING_H } from './router-live';
import { boardingsNear, linePairs, throughRides } from './router-pairs';
import { isUseful, longWalkSeconds, rankItineraries, WALK_OPTION_MAX_M } from './router-rank';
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
/**
 * Walking weight of the search for the ride that walks least: a metre spared (0.8 s on foot at
 * 1.2 m/s) is worth up to 17 s more on the bus, so a loop line is not ridden all
 * the way round to save a few steps.
 */
const LEAST_WALK_RELUCTANCE = 20;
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
        const y = ix.rideStop[ix.trajStart[t]! + localPos(n, j)]!;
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

/**
 * Ride chains with exactly `transfers` transfers, and the counts behind the no-route reason. Each
 * line (or pair of lines) is searched twice: its cheapest ride, and the one that walks least.
 */
export function candidates(ix: PlanIndex, q: PlanQuery, params: RouterParams, transfers: number) {
  const maxWalkM = q.maxWalkM ?? DEFAULT_MAX_WALK_M;
  const from = toLocal(q.from);
  const to = toLocal(q.to);
  const ctx = makeCtx(ix, from, q.departAtMs, q.walk, q.pace, q.schedules, params, q.live?.buses);
  const directM = Math.hypot(to.x - from.x, to.y - from.y);
  const directWalkM = Math.round(directM * ctx.walk.detourFactor);
  const chains = new Map<string, RideSpec[]>();
  let access = 0;
  let egress = 0;
  for (const walkReluctance of [params.walkReluctance, LEAST_WALK_RELUCTANCE]) {
    const c: QueryCtx = { ...ctx, p: { ...params, walkReluctance } };
    egress = computeLabels(c, to.x, to.y, maxWalkM, transfers === 2 ? 3 : 1);
    const best = new Map<number, FirstRide>();
    // One transfer is `linePairs`' work; the labels answer direct rides and two transfers.
    access = forwardPass(c, from, maxWalkM, transfers === 2 ? 2 : 0, (s, ride, n, cost) => {
      const cur = best.get(ride.t);
      if (n === transfers && (!cur || cost < cur.cost))
        best.set(ride.t, { ride, transfers, accessStop: s, cost });
    });
    const found = [...best.values()].map((f) => chainAfter(c, f.ride, f.transfers));
    if (transfers === 0)
      found.push(...throughRides(c, boardingsNear(c, from, maxWalkM)).map((ride) => [ride]));
    if (transfers === 1) found.push(...linePairs(c, boardingsNear(c, from, maxWalkM)));
    for (const chain of found)
      // Walking as much as going on foot: `isUseful` would drop it, so it is not built.
      if (chain.length === transfers + 1 && chainWalkM(c, from, to, chain) < directWalkM + 2)
        chains.set(chain.map((r) => `${r.t},${r.k},${r.j},${r.then?.j}`).join('>'), chain);
    ctx.notRunning += c.notRunning;
  }
  const build = (chain: RideSpec[]) => buildItinerary(ctx, q.from, q.to, chain);
  return { ctx, chains: [...chains.values()], build, access, egress, directM, directWalkM };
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

/**
 * Door-to-door seconds of each candidate on the departures the rider will be shown (the first
 * planned bus they surely reach at each stop), not on average waits: 711 + 530 from Distrito to
 * Tijucal averages 35 min and at 10:00 takes 162. Candidates with a ride whose next planned bus is
 * hours away are left out of `running`. A ride on a bus past the timetable keeps its own estimate,
 * and a candidate `worthTiming` refuses is not timed (ranking drops it anyway).
 */
export function timeByTimetable(
  ix: PlanIndex,
  q: PlanQuery,
  built: Itinerary[],
  worthTiming: (it: Itinerary) => boolean,
) {
  const timeS = new Map<Itinerary, number>();
  const { schedules } = q;
  if (!schedules) return { running: built, timeS };
  const running = built.filter((it) => {
    if (!worthTiming(it)) return true;
    if (it.legs.some((l) => l.kind === 'ride' && l.afterTimetable !== null)) return true;
    const planned = enrichWithLive(ix, it, () => [], schedules, q.departAtMs);
    if (planned.rides.some((r) => r.departures.kind === 'fora-de-hora')) return false;
    // Moved to a service hours away (tomorrow's first connection): not a trip for now either.
    const startsMs = planned.startsLater?.departureMs ?? q.departAtMs;
    if (startsMs - q.departAtMs > NOT_RUNNING_H * 3_600_000) return false;
    timeS.set(it, (planned.arriveEstMs - q.departAtMs) / 1000);
    return true;
  });
  return { running, timeS };
}

export function planTrips(
  ix: PlanIndex,
  q: PlanQuery,
  params: RouterParams = DEFAULT_ROUTER_PARAMS,
): PlanResult {
  const maxTransfers = Math.min(
    MAX_RIDES - 1,
    Math.max(0, q.maxTransfers ?? DEFAULT_MAX_TRANSFERS),
  );
  // The fewest buses that make the trip, and only those options (owner, 2026-12-06): one more bus
  // is searched only when no trip was left with fewer.
  let itineraries: Itinerary[] = [];
  let endedTonight = false;
  let runsNow = false;
  let notRunning = 0;
  let found = candidates(ix, q, params, 0);
  const { access, egress, directM, directWalkM } = found;
  const walkAll = walkOnlyItinerary(found.ctx, q.from, q.to);
  for (let transfers = 0; ;) {
    const { ctx, chains, build } = found;
    const built = chains.map(build).filter((it): it is Itinerary => it !== null);
    const { running, timeS } = timeByTimetable(
      ix,
      q,
      built,
      (it) =>
        it.totals.durationS < longWalkSeconds(ctx, walkAll) && isUseful(ctx, it, directWalkM, q.to),
    );
    // Near the end of service the search may count the evening's last bus as caught while the
    // anchored departure (the bus the rider surely reaches) is tomorrow's: with `nextDay`, such a
    // timetable option is tonight's no longer, and the next service is planned instead.
    const tonight = q.nextDay ? running : built;
    if (tonight.length < built.length) endedTonight = true;
    notRunning += ctx.notRunning;
    runsNow ||= running.some((it) => isUseful(ctx, it, directWalkM, q.to));
    const ranked = rankItineraries(ctx, tonight, walkAll, { directWalkM, to: q.to, timeS });
    // A walk offered because every direct bus is slower stays offered when two buses are too.
    if (ranked.length > 0) itineraries = ranked;
    if (ranked.some((i) => !i.walkOnly) || ++transfers > maxTransfers) break;
    found = candidates(ix, q, params, transfers);
  }
  const walkOnly = itineraries.some((i) => i.walkOnly);
  const buses = itineraries.filter((i) => !i.walkOnly).length;
  // Everything running: a connection exists when a useful trip appears, however long its wait.
  let connections: number | null = null;
  const relaxed = () => (connections ??= notRunning > 0 && connectionExists() ? 1 : 0);
  const connectionExists = () => {
    for (let n = 0; n <= maxTransfers; n++) {
      const r = candidates(ix, q, { ...params, noServiceAfterS: Infinity }, n);
      for (const chain of r.chains) {
        const it = r.build(chain);
        if (it && isUseful(r.ctx, it, r.directWalkM, q.to)) return true;
      }
    }
    return false;
  };
  // Walking is the answer when it is listed (rankItineraries says when).
  const noRoute = buses > 0 || walkOnly ? null : noRouteReason(access, egress, buses, relaxed);
  // A short walk that beats the buses running now needs no plan for tomorrow.
  const walkWins = runsNow && directWalkM <= WALK_OPTION_MAX_M;
  const overTonight =
    q.nextDay &&
    !walkWins &&
    buses === 0 &&
    (noRoute === 'sem-servico-no-horario' || endedTonight || relaxed() > 0);
  if (overTonight && access > 0 && egress > 0) {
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
    // Every bus of the next service is slower than walking too: the walk is the answer.
    if (itineraries.length === 0 && walkAll.totals.walkM <= NIGHT_WALK_MAX_M)
      return {
        itineraries: [walkAll],
        noRoute: null,
        nextService: null,
        directM: Math.round(directM),
        directWalkM,
        accessStops: access,
        egressStops: egress,
      };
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
