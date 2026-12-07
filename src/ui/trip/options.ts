/** The order of the trip list. Pure: scripts/eval/plan-options.ts runs it in Node. */
import type { OptionOrder } from '../../state/plan';

export interface TripOrder extends OptionOrder {
  /** Estimated arrival at the destination, ms epoch (`LiveItinerary.arriveEstMs`). */
  arriveMs: number;
}

/** Metres as a row shows them: to the nearest 10, or 100 from 1 km on (`metres`). */
export const shownM = (m: number): number => {
  const step = m >= 1000 ? 100 : 10;
  return Math.round(m / step) * step;
};

/** Walks in the same 100 m step (300 to 399 m, as shown) count as equal. */
const WALK_STEP_M = 100;
const walkStep = (m: number): number => Math.floor(shownM(m) / WALK_STEP_M);

/**
 * Least walking first, in steps of 100 m, then the soonest arrival (owner, 2026-12-06): 370 m that
 * arrive in 15 min come before 350 m that take 26. The walk-only option is first when it surely
 * arrives before every bus option, last otherwise.
 */
export function orderByWalking<T extends TripOrder>(options: readonly T[]): T[] {
  const buses = options
    .filter((o) => !o.walkOnly)
    .sort((a, b) => walkStep(a.walkM) - walkStep(b.walkM) || a.arriveMs - b.arriveMs);
  const walk = options.find((o) => o.walkOnly);
  if (!walk) return buses;
  return walk.hiS < Math.min(...buses.map((o) => o.loS)) ? [walk, ...buses] : [...buses, walk];
}
