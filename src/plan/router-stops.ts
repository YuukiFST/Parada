/**
 * `stopsServing`: the stop-first view. The stops near the rider from which some line reaches the
 * destination, each with those lines (one entry per line), where to get off and whether a
 * transfer is needed. Same search as `planTrips`, grouped by boarding stop instead of trip.
 */
import { MAX_RIDES, type PlanIndex } from './index-build';
import {
  DEFAULT_MAX_TRANSFERS,
  DEFAULT_MAX_WALK_M,
  forwardPass,
  noRouteReason,
  toLocal,
} from './router';
import { buildItinerary, chainAfter, walkOnlyItinerary, type RideSpec } from './router-build';
import { isUseful, LONG_WALK_DETOUR } from './router-rank';
import { computeLabels } from './router-search';
import { DEFAULT_ROUTER_PARAMS, makeCtx, type RouterParams } from './router-time';
import type { RideLeg, ServingOption, ServingQuery, ServingResult, ServingStop } from './types';

/** A direct ride is listed over a transfer unless the transfer saves more than this (ranking s). */
const DIRECT_PREFERENCE_S = 300;

export function stopsServing(
  ix: PlanIndex,
  q: ServingQuery,
  params: RouterParams = DEFAULT_ROUTER_PARAMS,
): ServingResult {
  const maxWalkM = q.maxWalkM ?? DEFAULT_MAX_WALK_M;
  const maxTransfers = Math.min(
    MAX_RIDES - 1,
    Math.max(0, q.maxTransfers ?? DEFAULT_MAX_TRANSFERS),
  );
  const near = toLocal(q.near);
  const to = toLocal(q.to);
  const ctx = makeCtx(ix, near, q.departAtMs, q.walk, q.pace, q.schedules, params);
  const egress = computeLabels(ctx, to.x, to.y, maxWalkM, maxTransfers + 1);
  const directWalkM = Math.hypot(to.x - near.x, to.y - near.y) * ctx.walk.detourFactor;
  // No stop is listed for a bus trip slower than a long walk all the way (as in planTrips).
  const walkAllS =
    (walkOnlyItinerary(ctx, q.near, q.to).totals.walkS * LONG_WALK_DETOUR) / ctx.walk.detourFactor;

  type Best = { ride: RideSpec; transfers: number; cost: number };
  /** Per access stop, per trajeto: best option, preferring direct within DIRECT_PREFERENCE_S. */
  const perStop = new Map<number, Map<number, Best>>();
  const access = forwardPass(ctx, near, maxWalkM, maxTransfers, (s, ride, transfers, cost) => {
    let m = perStop.get(s);
    if (!m) perStop.set(s, (m = new Map()));
    const cur = m.get(ride.t);
    const score = cost + (transfers > 0 ? DIRECT_PREFERENCE_S : 0);
    const curScore = cur ? cur.cost + (cur.transfers > 0 ? DIRECT_PREFERENCE_S : 0) : Infinity;
    if (score < curScore) m.set(ride.t, { ride, transfers, cost });
  });

  const stops: ServingStop[] = [];
  for (const [s, byTraj] of perStop) {
    const byLine = new Map<string, { opt: ServingOption; cost: number }>();
    let walkM = 0;
    for (const b of byTraj.values()) {
      const it = buildItinerary(ctx, q.near, q.to, chainAfter(ctx, b.ride, b.transfers));
      if (!it) continue;
      const rides = it.legs.filter((l): l is RideLeg => l.kind === 'ride');
      const first = rides[0]!;
      if (!isUseful(ctx, it, directWalkM, q.to)) continue;
      if (it.totals.durationS >= walkAllS) continue;
      const firstLeg = it.legs[0];
      walkM = firstLeg?.kind === 'walk' ? firstLeg.distanceM : 0;
      const opt = {
        lineId: first.lineId,
        lineNumber: first.lineNumber,
        trajetoId: first.trajetoId,
        headsign: first.headsign,
        sentido: first.sentido,
        alightStopId: first.alightStopId,
        needsTransfer: rides.length > 1,
        thenLineNumbers: rides.slice(1).map((r) => r.lineNumber),
        durationS: it.totals.durationS,
      };
      const cost = it.cost + (rides.length > 1 ? DIRECT_PREFERENCE_S : 0);
      const cur = byLine.get(opt.lineId);
      if (!cur || cost < cur.cost) byLine.set(opt.lineId, { opt, cost });
    }
    if (byLine.size === 0) continue;
    const options = [...byLine.values()].sort((a, b) => a.cost - b.cost);
    stops.push({
      stopId: ix.stopIds[s]!,
      walkM,
      options: options.map((o) => o.opt),
    });
  }
  stops.sort((a, b) => a.options[0]!.durationS - b.options[0]!.durationS);
  const relaxed = () =>
    ctx.notRunning === 0
      ? 0
      : stopsServing(ix, q, { ...params, noServiceAfterS: Infinity }).stops.length;
  return { stops, noRoute: noRouteReason(access, egress, stops.length, relaxed) };
}
