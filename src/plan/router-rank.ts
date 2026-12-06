/**
 * Pruning and ranking of candidate itineraries so the list a rider sees is short and useful.
 */
import { KX, KY } from './index-build';
import type { QueryCtx } from './router-time';
import type { Itinerary, LatLng, RideLeg } from './types';

/** Times within this many seconds count as equal when one option walks clearly less. */
export const SAME_TIME_S = 180;
/** "Clearly less walking" for the rule above, street metres. */
export const LESS_WALK_M = 150;
/** An extra transfer must save at least this much time to be shown. */
export const TRANSFER_MUST_SAVE_S = 300;
/** Options slower than the fastest by more than this factor and this margin are dropped. */
export const MAX_SLOWER_FACTOR = 1.5;
export const MAX_SLOWER_S = 900;
/** The walk-only option is listed up to this street distance (spec: "A pé" at 2 km or less). */
export const WALK_OPTION_MAX_M = 2000;
/**
 * Detour of a long walk: p75 of street over straight-line distance on 40 measured pairs
 * (docs/como-chegar-dados.md; the median 1.36 is the estimate shown). A bus trip is "slower than
 * walking" only when it is slower than this walk: a straight line across the river or a highway
 * understates the real walk (Cristo Rei to Coxipó: 4.6 km estimated, 6.3 km routed).
 */
export const LONG_WALK_DETOUR = 1.68;
/** A first ride that ends this much farther from the destination than it starts rides away. */
export const BACKTRACK_M = 300;
/**
 * An itinerary whose first ride rides away is dropped when an itinerary without that detour is
 * at most this much slower; otherwise it stays, with `BACKTRACK_COST_PER_M` added to its cost.
 */
export const BACKTRACK_TOLERANCE_S = 600;
/** Ranking seconds per metre ridden away: riding it twice (away and back) at 18 km/h. */
export const BACKTRACK_COST_PER_M = 2 / 5;

function rides(it: Itinerary): RideLeg[] {
  return it.legs.filter((l): l is RideLeg => l.kind === 'ride');
}

function distM(ctx: QueryCtx, stopId: string, p: LatLng): number {
  const s = ctx.ix.network.stopById.get(stopId);
  if (!s) return Infinity;
  return Math.hypot((s.lng - p.lng) * KX, (s.lat - p.lat) * KY);
}

/**
 * Structural checks before any comparison: walks less than going on foot, no ride back to its
 * own stop, no transfer to the same line, and the last ride ends closer to the destination than
 * it starts.
 */
export function isUseful(ctx: QueryCtx, it: Itinerary, directWalkM: number, to: LatLng): boolean {
  const rs = rides(it);
  if (rs.length === 0) return false;
  if (it.totals.walkM >= directWalkM) return false;
  for (let i = 0; i < rs.length; i++) {
    if (rs[i]!.stopsCount < 1 || rs[i]!.boardStopId === rs[i]!.alightStopId) return false;
    if (i > 0 && rs[i]!.lineId === rs[i - 1]!.lineId) return false;
  }
  const last = rs[rs.length - 1]!;
  return distM(ctx, last.alightStopId, to) < distM(ctx, last.boardStopId, to);
}

/**
 * Metres the first ride carries the rider away from the destination (its alight stop's straight
 * distance to the destination minus its board stop's); 0 or less when it gets closer.
 */
export function firstRideAwayM(ctx: QueryCtx, it: Itinerary, to: LatLng): number {
  const first = rides(it)[0];
  if (!first) return 0;
  return distM(ctx, first.alightStopId, to) - distM(ctx, first.boardStopId, to);
}

/** Does a make b not worth showing? */
function dominates(a: Itinerary, b: Itinerary): boolean {
  const ta = a.totals;
  const tb = b.totals;
  if (ta.transfers > tb.transfers) return false;
  const plain =
    ta.durationS <= tb.durationS &&
    ta.walkM <= tb.walkM &&
    (ta.durationS < tb.durationS || ta.walkM < tb.walkM || ta.transfers < tb.transfers);
  if (plain) return true;
  if (ta.durationS <= tb.durationS + SAME_TIME_S && ta.walkM <= tb.walkM - LESS_WALK_M) return true;
  return (
    ta.transfers < tb.transfers &&
    tb.durationS > ta.durationS - TRANSFER_MUST_SAVE_S &&
    tb.walkM >= ta.walkM - LESS_WALK_M
  );
}

function lineKey(it: Itinerary): string {
  return rides(it)
    .map((r) => r.lineId)
    .join('>');
}

/**
 * Drop invalid itineraries and bus trips not faster than walking all the way, drop a first ride
 * that rides away from the destination when a comparable itinerary does not, keep one per
 * sequence of lines, filter dominated ones, keep the best direct option and the walk-only one
 * when it is offered, sort by ranking cost and cut to `limit`.
 *
 * `walkAll` is the walk-only itinerary, always computed: no bus trip that is slower is listed,
 * whatever the distance. It is offered itself up to `WALK_OPTION_MAX_M`, or when no bus trip is
 * left (walking is then the honest answer).
 */
export function rankItineraries(
  ctx: QueryCtx,
  candidates: Itinerary[],
  walkAll: Itinerary,
  opts: { directWalkM: number; to: LatLng; limit: number },
): Itinerary[] {
  const longWalkS = (walkAll.totals.walkS * LONG_WALK_DETOUR) / ctx.walk.detourFactor;
  const byLines = new Map<string, Itinerary>();
  let useful = 0;
  for (const it of candidates) {
    if (!isUseful(ctx, it, opts.directWalkM, opts.to)) continue;
    useful++;
    if (it.totals.durationS >= longWalkS) continue;
    const key = lineKey(it);
    const cur = byLines.get(key);
    if (!cur || it.cost < cur.cost) byLines.set(key, it);
  }
  let buses = [...byLines.values()];
  const away = new Map(buses.map((it) => [it, firstRideAwayM(ctx, it, opts.to)]));
  const straight = buses.filter((it) => away.get(it)! <= BACKTRACK_M);
  buses = buses.filter((b) => {
    const m = away.get(b)!;
    if (m <= BACKTRACK_M) return true;
    if (straight.some((a) => a.totals.durationS <= b.totals.durationS + BACKTRACK_TOLERANCE_S))
      return false;
    b.cost = Math.round(b.cost + m * BACKTRACK_COST_PER_M);
    return true;
  });
  // Walking is listed within its 2 km, when it beats the fastest bus trip left, or when every bus
  // trip found was slower than a long walk; never for a destination no bus reaches (27 km on foot
  // is not an answer).
  const fastestBus = Math.min(...buses.map((b) => b.totals.durationS));
  const walkOnly =
    opts.directWalkM <= WALK_OPTION_MAX_M ||
    (buses.length > 0 && walkAll.totals.durationS < fastestBus) ||
    (buses.length === 0 && useful > 0)
      ? walkAll
      : null;
  const pool = walkOnly ? [...buses, walkOnly] : buses;
  if (pool.length === 0) return [];
  const bestDirect = pool
    .filter((i) => !i.walkOnly && i.totals.transfers === 0)
    .reduce<Itinerary | null>((m, i) => (m && m.cost <= i.cost ? m : i), null);
  const fastest = Math.min(...pool.map((i) => i.totals.durationS));
  const limitS = Math.max(fastest * MAX_SLOWER_FACTOR, fastest + MAX_SLOWER_S);
  const kept = pool.filter(
    (b) =>
      b === bestDirect ||
      b === walkOnly ||
      (b.totals.durationS <= limitS && !pool.some((a) => a !== b && dominates(a, b))),
  );
  kept.sort((a, b) => a.cost - b.cost);
  const out = [bestDirect, walkOnly].filter((i): i is Itinerary => i !== null);
  const limit = Math.max(opts.limit, out.length);
  for (const it of kept) if (out.length < limit && !out.includes(it)) out.push(it);
  return out.sort((a, b) => a.cost - b.cost);
}
