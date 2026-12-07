/**
 * Which candidate itineraries are options for the rider, and in what order.
 */
import { KX, KY } from './index-build';
import type { QueryCtx } from './router-time';
import type { Itinerary, LatLng, RideLeg } from './types';

/**
 * Two ways to ride the same lines are two options only when the one that walks more arrives at
 * least `VARIANT_SOONER_S` earlier and walks at least `VARIANT_WALK_M` more. A smaller walk
 * difference keeps the sooner one, a smaller time difference the one that walks less.
 */
export const VARIANT_WALK_M = 100;
export const VARIANT_SOONER_S = 300;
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
 * at most this much slower.
 */
export const BACKTRACK_TOLERANCE_S = 600;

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

/** By public number, as the rider reads it: two lines numbered 409 would make two equal rows. */
function lineKey(it: Itinerary): string {
  return rides(it)
    .map((r) => r.lineNumber)
    .join('>');
}

/** Walking all the way at `LONG_WALK_DETOUR`: no bus trip this slow is listed. */
export function longWalkSeconds(ctx: QueryCtx, walkAll: Itinerary): number {
  return (walkAll.totals.walkS * LONG_WALK_DETOUR) / ctx.walk.detourFactor;
}

export interface RankOptions {
  directWalkM: number;
  to: LatLng;
  /** Seconds to arrive on the timetable's own departures; absent: the average-wait estimate. */
  timeS?: ReadonlyMap<Itinerary, number>;
  /** Evaluation only (scripts/eval/plan-options.ts): which rule removed an itinerary. */
  onDrop?: (it: Itinerary, rule: string) => void;
}

/** The ways to ride one sequence of lines that a rider would tell apart, least walking first. */
function variants(
  same: Itinerary[],
  time: (it: Itinerary) => number,
  drop: (it: Itinerary) => void,
): Itinerary[] {
  const kept: Itinerary[] = [];
  for (const it of same.sort((a, b) => a.totals.walkM - b.totals.walkM || time(a) - time(b))) {
    const last = kept.at(-1);
    if (last && time(it) > time(last) - VARIANT_SOONER_S) {
      drop(it);
      continue;
    }
    if (last && it.totals.walkM < last.totals.walkM + VARIANT_WALK_M) drop(kept.pop()!);
    kept.push(it);
  }
  return kept;
}

/**
 * The options among candidates with the same number of buses: every distinct one, no cap (owner,
 * 2026-12-06), least walking first, then soonest. Out go invalid trips, those not faster than
 * walking all the way, and a first ride away from the destination when a comparable trip does not
 * ride away. `planTrips` asks for one more bus only when this leaves no bus trip.
 *
 * `walkAll` is the walk-only itinerary, always computed: no bus trip that is slower is listed,
 * whatever the distance. It is offered itself up to `WALK_OPTION_MAX_M`, or when no bus trip is
 * left (walking is then the honest answer), and comes last.
 */
export function rankItineraries(
  ctx: QueryCtx,
  candidates: Itinerary[],
  walkAll: Itinerary,
  opts: RankOptions,
): Itinerary[] {
  const longWalkS = longWalkSeconds(ctx, walkAll);
  const time = (it: Itinerary) => opts.timeS?.get(it) ?? it.totals.durationS;
  const byLines = new Map<string, Itinerary[]>();
  let useful = 0;
  for (const it of candidates) {
    if (!isUseful(ctx, it, opts.directWalkM, opts.to)) continue;
    useful++;
    if (Math.max(time(it), it.totals.durationS) >= longWalkS) {
      opts.onDrop?.(it, 'mais lenta que andar');
      continue;
    }
    const key = lineKey(it);
    const same = byLines.get(key);
    if (same) same.push(it);
    else byLines.set(key, [it]);
  }
  let buses = [...byLines.values()].flat();
  const ridesAway = (it: Itinerary) => firstRideAwayM(ctx, it, opts.to) > BACKTRACK_M;
  const straight = Math.min(...buses.filter((it) => !ridesAway(it)).map(time));
  buses = buses.filter((it) => {
    if (straight > time(it) + BACKTRACK_TOLERANCE_S || !ridesAway(it)) return true;
    opts.onDrop?.(it, 'afasta do destino');
    return false;
  });
  const left = new Set(buses);
  buses = [...byLines.values()].flatMap((same) =>
    variants(
      same.filter((it) => left.has(it)),
      time,
      (it) => opts.onDrop?.(it, 'mesmas linhas, sem ganho'),
    ),
  );
  buses.sort((a, b) => a.totals.walkM - b.totals.walkM || time(a) - time(b));
  // Walking is listed within its 2 km, when it beats the fastest bus trip left, or when every bus
  // trip found was slower than a long walk; never for a destination no bus reaches (27 km on foot
  // is not an answer).
  const walkOnly =
    opts.directWalkM <= WALK_OPTION_MAX_M ||
    (buses.length > 0 && walkAll.totals.durationS < Math.min(...buses.map(time))) ||
    (buses.length === 0 && useful > 0);
  return walkOnly ? [...buses, walkAll] : buses;
}
