import type { Network, TrajetoStop } from '../core/types';

/**
 * Stops upstream registered away from the path of the trajeto that lists them, or out of order
 * along it. Their distance along the path is a guess, so any time computed from it is false: the
 * engine predicts no arrival there and the screens estimate no timetable time.
 *
 * 150 m is about half a minute of bus travel, inside the error of a good prediction; a stop on the
 * other side of a wide avenue or inside a terminal stays under 60 m.
 */
export const OFF_PATH_M = 150;

/** Above this share of stops off the path, the path itself is wrong. */
const BAD_PATH_SHARE = 1 / 3;

const M_PER_DEG = 111_195;
const cache = new WeakMap<Network, ReadonlySet<TrajetoStop>>();

export function offPathStops(net: Network): ReadonlySet<TrajetoStop> {
  let out = cache.get(net);
  if (out) return out;
  const off = new Set<TrajetoStop>();
  for (const t of net.trajetos) {
    let seg = 0; // stops ascend along the path
    let n = 0;
    for (const ts of t.stops) {
      const stop = net.stopById.get(ts.stopId);
      if (!stop) continue;
      while (seg < t.cumM.length - 2 && t.cumM[seg + 1]! < ts.distM) seg++;
      const len = t.cumM[seg + 1]! - t.cumM[seg]!;
      const k = len > 0 ? Math.min(1, Math.max(0, (ts.distM - t.cumM[seg]!) / len)) : 0;
      const lng = t.shape[2 * seg]! + k * (t.shape[2 * seg + 2]! - t.shape[2 * seg]!);
      const lat = t.shape[2 * seg + 1]! + k * (t.shape[2 * seg + 3]! - t.shape[2 * seg + 1]!);
      const dx = (lng - stop.lng) * Math.cos((lat * Math.PI) / 180) * M_PER_DEG;
      const dy = (lat - stop.lat) * M_PER_DEG;
      if (Math.hypot(dx, dy) > OFF_PATH_M) {
        off.add(ts);
        n++;
      }
    }
    // A path that misses this many of its stops is not the line's path (A65, A69, 958): the
    // stops that happen to lie near it are no better. The first stop is the departure itself.
    if (n > t.stops.length * BAD_PATH_SHARE) for (const ts of t.stops.slice(1)) off.add(ts);
  }
  cache.set(net, (out = off));
  return out;
}
