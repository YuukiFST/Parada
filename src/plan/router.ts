/**
 * `planTrips`: ranked bus itineraries from a point to a point. Labels come from the backward
 * search (router-search.ts); the forward pass tries every trajeto at every stop within walking
 * reach of the origin and keeps, per first trajeto and transfer count, the best way to finish.
 */
import { forEachStopWithin, KX, KY, MAX_RIDES, type PlanIndex } from './index-build';
import { buildItinerary, chainAfter, walkOnlyItinerary, type RideSpec } from './router-build';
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
import type { Itinerary, LatLng, NoRouteReason, PlanQuery, PlanResult } from './types';

export const DEFAULT_MAX_WALK_M = 800;
export const DEFAULT_MAX_TRANSFERS = 1;
export const DEFAULT_LIMIT = 5;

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
  const ctx = makeCtx(ix, from, q.departAtMs, q.walk, q.pace, q.schedules, params);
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

export function planTrips(
  ix: PlanIndex,
  q: PlanQuery,
  params: RouterParams = DEFAULT_ROUTER_PARAMS,
): PlanResult {
  const { ctx, built, access, egress, directM, directWalkM } = candidates(ix, q, params);
  const walkAll = walkOnlyItinerary(ctx, q.from, q.to);
  const itineraries = rankItineraries(ctx, built, walkAll, {
    directWalkM,
    to: q.to,
    limit: q.limit ?? DEFAULT_LIMIT,
  });
  const walkOnly = itineraries.some((i) => i.walkOnly);
  const buses = itineraries.filter((i) => !i.walkOnly).length;
  // Everything running: a connection exists when a useful trip appears, however long its wait.
  const relaxed = () => {
    if (ctx.notRunning === 0) return 0;
    const r = candidates(ix, q, { ...params, noServiceAfterS: Infinity });
    return r.built.filter((it) => isUseful(r.ctx, it, r.directWalkM, q.to)).length;
  };
  return {
    itineraries,
    // Walking is the answer when it is listed (rankItineraries says when).
    noRoute: buses > 0 || walkOnly ? null : noRouteReason(access, egress, buses, relaxed),
    directM: Math.round(directM),
    directWalkM,
    accessStops: access,
    egressStops: egress,
  };
}
