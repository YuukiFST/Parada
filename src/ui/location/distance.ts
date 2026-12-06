/** Stop distances from the rider's position, kept honest about its uncertainty (entry-sized). */
import { formatDistance } from '../../state/format';
import { GOOD_M } from '../../state/location';

const STEPS = [50, 100, 200, 500, 1000];

/**
 * A stop's distance from the rider. From a tight fix as usual ("140 m"); from a loose one, rounded to
 * a step no finer than the uncertainty and marked "~" ("~400 m"), never to the metre.
 */
export function stopDistanceLabel(distM: number, accuracyM: number): string {
  if (accuracyM <= GOOD_M) return formatDistance(distM);
  let step = STEPS[0]!;
  for (const s of STEPS) if (s <= accuracyM) step = s;
  return `~${formatDistance(Math.max(step, Math.round(distM / step) * step))}`;
}
