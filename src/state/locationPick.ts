/**
 * Which device fix to trust: the best one, not the latest. Pure; the watch in ./locationWatch.ts feeds
 * it every fix the browser reports. Every threshold and the reason for its value: docs/localizacao.md.
 */
import { haversineM } from '../core/geo';
import { GOOD_M } from './location';

export { APPROX_M, GOOD_M, inArea } from './location';
/** Over this radius a fix says nothing useful about which stops are near (an IP-based guess). */
export const MAX_ACCURACY_M = 5000;
/** A fix whose own timestamp is older than this when it arrives is a cached one. */
export const STALE_MS = 15_000;
/** Faster than this between two fixes, beyond both circles, is a jump no bus makes (180 km/h). */
export const MAX_SPEED_MS = 50;
/** How fast an old fix loses trust: a walking rider (1.5 m/s) may be this far from it. */
export const DRIFT_MS = 1.5;
/** A course reported under this speed (m/s) is noise: a standing phone has no direction. */
export const HEADING_MIN_SPEED_MS = 1;
/** Consistent "impossible" fixes needed in a row before the rider is believed to be there. */
export const JUMP_CONFIRM = 3;

export interface Fix {
  lat: number;
  lng: number;
  /** Radius in metres of the circle the device says the rider is in (68 % confidence). */
  acc: number;
  /** When the device computed it, ms since epoch. */
  t: number;
  /** Course over ground in degrees, only when the device reports it and the rider is moving. */
  heading: number | null;
  speed: number | null;
}

export type Verdict =
  | 'primeira'
  | 'mais precisa'
  | 'você se moveu'
  | 'muito mais precisa que a anterior'
  | 'confirmada por várias posições'
  | 'imprecisa demais'
  | 'antiga (cache)'
  | 'salto impossível'
  | 'menos precisa';

export const ACCEPTED: ReadonlySet<Verdict> = new Set<Verdict>([
  'primeira',
  'mais precisa',
  'você se moveu',
  'muito mais precisa que a anterior',
  'confirmada por várias posições',
]);

const dist = (a: Fix, b: Fix) => haversineM(a.lat, a.lng, b.lat, b.lng);

/** Speed in m/s the rider would need to get from `a` to `b`, after giving both circles away. */
function impliedSpeed(a: Fix, b: Fix): number {
  const dt = Math.max(1, Math.abs(b.t - a.t) / 1000);
  return Math.max(0, dist(a, b) - a.acc - b.acc) / dt;
}

/**
 * Judges `fix` against the current best. `suspects` are the recent fixes rejected as impossible
 * jumps; three that agree with each other mean the rider really is there (the phone woke up after a
 * trip, or the old best was the wrong one).
 */
export function judge(best: Fix | null, suspects: readonly Fix[], fix: Fix, now: number): Verdict {
  if (!(fix.acc > 0) || fix.acc > MAX_ACCURACY_M) return 'imprecisa demais';
  if (now - fix.t > STALE_MS) return 'antiga (cache)';
  if (!best) return 'primeira';
  if (impliedSpeed(best, fix) > MAX_SPEED_MS) {
    // The usual case: a coarse network fix first, the GPS fix seconds later, far outside the coarse
    // circle the network claimed. A fix four times tighter wins over the coarse one.
    if (fix.acc * 4 <= best.acc) return 'muito mais precisa que a anterior';
    const run = [...suspects.slice(-(JUMP_CONFIRM - 1)), fix];
    if (run.length >= JUMP_CONFIRM && run.every((s) => impliedSpeed(s, fix) <= MAX_SPEED_MS))
      return 'confirmada por várias posições';
    return 'salto impossível';
  }
  const bestNow = best.acc + (DRIFT_MS * Math.max(0, fix.t - best.t)) / 1000;
  if (fix.acc <= bestNow) return 'mais precisa';
  // A worse fix wins only when the rider has clearly left the old spot: the old position lies
  // outside the new circle.
  if (dist(best, fix) > fix.acc) return 'você se moveu';
  return 'menos precisa';
}

/** The device's course, only when it is trustworthy: moving, a tight fix, a real number. */
export function reliableHeading(f: Fix): number | null {
  if (f.heading === null || !Number.isFinite(f.heading)) return null;
  if ((f.speed ?? 0) < HEADING_MIN_SPEED_MS || f.acc > GOOD_M) return null;
  return f.heading;
}
