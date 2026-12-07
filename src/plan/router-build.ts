/**
 * Turns label chains from the search into itineraries with legs, recomputing every time along
 * the real sequence (walk, wait at the hour the rider actually gets there, ride, transfer).
 */
import type { Trajeto } from '../core/types';
import { KX, KY } from './index-build';
import { afterAlight, walkSeconds } from './router-search';
import {
  distBetween,
  localPos,
  rideAt,
  rideBasis,
  scanLength,
  waitAt,
  type QueryCtx,
} from './router-time';
import type { Itinerary, LatLng, Leg, RideLeg, WalkLeg } from './types';

/** One ride: trajeto index, boarding stop-position, alighting doubled index (> k). */
export interface RideSpec {
  t: number;
  k: number;
  j: number;
  /** The ride goes on past the last stop, aboard the same bus, to stop-position `j` of `t`. */
  then?: { t: number; j: number };
}

/** Stop index where a ride alights. */
export function alightStop(ctx: QueryCtx, ride: RideSpec): number {
  if (ride.then) return ctx.ix.posStop[ctx.ix.trajStart[ride.then.t]! + ride.then.j]!;
  const n = scanLength(ctx.ix, ride.t).n;
  return ctx.ix.posStop[ctx.ix.trajStart[ride.t]! + localPos(n, ride.j)]!;
}

/** Street metres on foot of a ride chain between two local points, before its legs are built. */
export function chainWalkM(
  ctx: QueryCtx,
  from: { x: number; y: number },
  to: { x: number; y: number },
  chain: readonly RideSpec[],
): number {
  const { sx, sy, posStop, trajStart } = ctx.ix;
  let here = from;
  let m = 0;
  const walkTo = (p: { x: number; y: number }) => (m += Math.hypot(p.x - here.x, p.y - here.y));
  for (const ride of chain) {
    const board = posStop[trajStart[ride.t]! + ride.k]!;
    walkTo({ x: sx[board]!, y: sy[board]! });
    const alight = alightStop(ctx, ride);
    here = { x: sx[alight]!, y: sy[alight]! };
  }
  walkTo(to);
  return m * ctx.walk.detourFactor;
}

/** Follow transfer labels after a first ride allowed `transfers` more rides. */
export function chainAfter(ctx: QueryCtx, first: RideSpec, transfers: number): RideSpec[] {
  const sc = ctx.ix.scratch;
  const out = [first];
  let y = alightStop(ctx, first);
  for (let rem = transfers; rem > 0; rem--) {
    if (sc.egress[y]! <= sc.xfer[rem - 1]![y]!) break;
    const z = sc.xferTo[rem - 1]![y]!;
    const g = sc.boardPos[rem - 1]![z]!;
    const t = ctx.ix.posTraj[g]!;
    const ride = { t, k: g - ctx.ix.trajStart[t]!, j: sc.boardAlight[rem - 1]![z]! };
    out.push(ride);
    y = alightStop(ctx, ride);
  }
  return out;
}

/** Ranking cost of what follows alighting from `ride` with `transfers` more allowed. */
export function costAfter(ctx: QueryCtx, ride: RideSpec, transfers: number): number {
  return afterAlight(ctx, transfers, alightStop(ctx, ride));
}

function stopLL(ctx: QueryCtx, s: number): LatLng {
  const st = ctx.ix.network.stops[s]!;
  return { lat: st.lat, lng: st.lng };
}

function straightM(a: LatLng, b: LatLng): number {
  return Math.hypot((a.lng - b.lng) * KX, (a.lat - b.lat) * KY);
}

function walkLeg(
  ctx: QueryCtx,
  from: LatLng,
  to: LatLng,
  fromStop: number,
  toStop: number,
): WalkLeg {
  const d = straightM(from, to);
  return {
    kind: 'walk',
    from,
    to,
    fromStopId: fromStop >= 0 ? ctx.ix.stopIds[fromStop]! : null,
    toStopId: toStop >= 0 ? ctx.ix.stopIds[toStop]! : null,
    distanceM: Math.round(d * ctx.walk.detourFactor),
    durationS: Math.round(walkSeconds(ctx, d)),
  };
}

/** Point at `m` metres along the shape. */
function pointAt(t: Trajeto, m: number): { i: number; lng: number; lat: number } {
  const cum = t.cumM;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! <= m) lo = mid;
    else hi = mid;
  }
  const span = cum[hi]! - cum[lo]!;
  const f = span > 0 ? Math.min(1, Math.max(0, (m - cum[lo]!) / span)) : 0;
  const s = t.shape;
  return {
    i: lo,
    lng: s[2 * lo]! + f * (s[2 * hi]! - s[2 * lo]!),
    lat: s[2 * lo + 1]! + f * (s[2 * hi + 1]! - s[2 * lo + 1]!),
  };
}

/** Flat [lng, lat, ...] of the shape between two along-distances (fromM <= toM). */
export function sliceShape(t: Trajeto, fromM: number, toM: number): number[] {
  if (t.shape.length < 4) return [];
  const a = pointAt(t, fromM);
  const b = pointAt(t, toM);
  const out = [a.lng, a.lat];
  for (let i = a.i + 1; i <= b.i; i++) out.push(t.shape[2 * i]!, t.shape[2 * i + 1]!);
  out.push(b.lng, b.lat);
  return out;
}

/** Flat [lng, lat, ...] through the ridden stops, in order: the drawing when the shape is unusable. */
function stopPath(ctx: QueryCtx, ride: RideSpec, n: number): number[] {
  const ix = ctx.ix;
  const a = ix.trajStart[ride.t]!;
  const out: number[] = [];
  for (let i = ride.k; i <= ride.j; i++) {
    const st = ix.network.stops[ix.posStop[a + localPos(n, i)]!]!;
    out.push(st.lng, st.lat);
  }
  return out;
}

function flatLengthM(flat: number[]): number {
  let d = 0;
  for (let i = 2; i + 1 < flat.length; i += 2)
    d += Math.hypot((flat[i]! - flat[i - 2]!) * KX, (flat[i + 1]! - flat[i - 1]!) * KY);
  return d;
}

/** A slice end farther than this from its stop means the stop's along-shape distance is wrong. */
export const SHAPE_END_MAX_M = 150;

/**
 * The shape slice between two stops cannot be drawn when the board or alight stop sits off the
 * shape at its own along-shape distance (57 trajetos have such stops, up to 19 km off; trajeto
 * 164 of line 330 has 6 of 34): a slice end lands more than `SHAPE_END_MAX_M` from its stop, the
 * slice is empty, or it runs more than twice the stop-to-stop path plus 300 m.
 */
export function shapeUnusable(ctx: QueryCtx, ride: RideSpec, n: number, sliced: number[]): boolean {
  if (sliced.length < 4) return true;
  const path = stopPath(ctx, ride, n);
  const end = (i: number, j: number) =>
    Math.hypot((sliced[i]! - path[j]!) * KX, (sliced[i + 1]! - path[j + 1]!) * KY);
  if (end(0, 0) > SHAPE_END_MAX_M) return true;
  if (end(sliced.length - 2, path.length - 2) > SHAPE_END_MAX_M) return true;
  return flatLengthM(sliced) > 2 * flatLengthM(path) + 300;
}

/** What one trajeto contributes to a ride: its stops, metres, seconds and drawing. */
function stretchOf(ctx: QueryCtx, ride: RideSpec) {
  const ix = ctx.ix;
  const traj = ix.trajetos[ride.t]!;
  const { n } = scanLength(ix, ride.t);
  const a = ix.trajStart[ride.t]!;
  const stopIds: string[] = [];
  for (let i = ride.k; i <= ride.j; i++) stopIds.push(ix.stopIds[ix.posStop[a + localPos(n, i)]!]!);
  const fromM = ix.posDistM[a + ride.k]!;
  const toM = ix.posDistM[a + localPos(n, ride.j)]!;
  const wraps = ride.j >= n;
  const sliced = wraps
    ? [...sliceShape(traj, fromM, traj.lengthM), ...sliceShape(traj, 0, toM)]
    : sliceShape(traj, fromM, toM);
  const shapeEstimated = shapeUnusable(ctx, ride, n, sliced);
  return {
    stopIds,
    distanceM: distBetween(ix, ride.t, n, ride.k, ride.j),
    ridingS: rideAt(ctx, ride.t, n, ride.j) - rideAt(ctx, ride.t, n, ride.k),
    wraps,
    suspect: ix.suspect[ride.t] === 1,
    shape: shapeEstimated ? stopPath(ctx, ride, n) : sliced,
    shapeEstimated,
  };
}

function rideLeg(ctx: QueryCtx, ride: RideSpec, atLocalS: number): RideLeg | null {
  const ix = ctx.ix;
  const traj = ix.trajetos[ride.t]!;
  const line = ix.network.lineById.get(traj.lineId);
  const { n } = scanLength(ix, ride.t);
  const waitS = waitAt(ctx, ride.t, ride.k, atLocalS);
  if (waitS === Infinity) return null;
  const a = stretchOf(ctx, ride);
  const b = ride.then && stretchOf(ctx, { t: ride.then.t, k: 0, j: ride.then.j });
  const stopIds = b ? [...a.stopIds, ...b.stopIds.slice(1)] : a.stopIds;
  return {
    kind: 'ride',
    lineId: traj.lineId,
    lineNumber: line?.numero ?? '',
    lineName: line?.nome ?? '',
    trajetoId: traj.id,
    sentido: traj.sentido,
    headsign: traj.headsign,
    boardStopId: stopIds[0]!,
    alightStopId: stopIds[stopIds.length - 1]!,
    stopIds,
    stopsCount: stopIds.length - 1,
    distanceM: Math.round(a.distanceM + (b?.distanceM ?? 0)),
    ridingS: Math.round(a.ridingS + (b?.ridingS ?? 0)),
    ridingBasis: rideBasis(ctx, ride.t, n, ride.k, ride.j),
    waitS: Math.round(waitS),
    waitBasis: ctx.waitBasis,
    afterTimetable: ctx.afterTimetable,
    busesPerHour: Number.isFinite(ctx.perHour) ? Math.round(ctx.perHour * 10) / 10 : null,
    passesTerminal: a.wraps || !!b,
    suspectTrajeto: a.suspect || !!b?.suspect,
    shape: b ? [...a.shape, ...b.shape] : a.shape,
    shapeEstimated: a.shapeEstimated || !!b?.shapeEstimated,
  };
}

/** Ranking cost of an itinerary from its real legs. */
export function rankCost(ctx: QueryCtx, it: Itinerary['totals']): number {
  return (
    it.durationS + (ctx.p.walkReluctance - 1) * it.walkS + ctx.p.transferPenaltyS * it.transfers
  );
}

function finish(ctx: QueryCtx, legs: Leg[], walkOnly: boolean): Itinerary {
  const totals = { durationS: 0, walkM: 0, walkS: 0, waitS: 0, rideS: 0, transfers: 0 };
  let rides = 0;
  let provavel = false;
  for (const l of legs) {
    if (l.kind === 'walk') {
      totals.walkM += l.distanceM;
      totals.walkS += l.durationS;
    } else {
      rides++;
      if (l.afterTimetable === 'linha-provavel') provavel = true;
      totals.waitS += l.waitS;
      totals.rideS += l.ridingS;
    }
  }
  totals.transfers = Math.max(0, rides - 1);
  totals.durationS =
    totals.walkS + totals.waitS + totals.rideS + totals.transfers * ctx.p.minTransferS;
  return { legs, totals, cost: Math.round(rankCost(ctx, totals)), walkOnly, provavel };
}

export function walkOnlyItinerary(ctx: QueryCtx, from: LatLng, to: LatLng): Itinerary {
  return finish(ctx, [walkLeg(ctx, from, to, -1, -1)], true);
}

/** Itinerary for a ride chain, or null when a ride has no planned service at the real hour. */
export function buildItinerary(
  ctx: QueryCtx,
  from: LatLng,
  to: LatLng,
  rides: RideSpec[],
): Itinerary | null {
  const ix = ctx.ix;
  const legs: Leg[] = [];
  let here: LatLng = from;
  let hereStop = -1;
  let elapsed = 0;
  for (const ride of rides) {
    const board = ix.posStop[ix.trajStart[ride.t]! + ride.k]!;
    if (board !== hereStop) {
      const w = walkLeg(ctx, here, stopLL(ctx, board), hereStop, board);
      legs.push(w);
      elapsed += w.durationS;
    }
    if (hereStop >= 0) elapsed += ctx.p.minTransferS;
    const leg = rideLeg(ctx, ride, ctx.depLocalS + elapsed);
    if (!leg) return null;
    legs.push(leg);
    elapsed += leg.waitS + leg.ridingS;
    hereStop = alightStop(ctx, ride);
    here = stopLL(ctx, hereStop);
  }
  legs.push(walkLeg(ctx, here, to, hereStop, -1));
  return finish(ctx, legs, false);
}
