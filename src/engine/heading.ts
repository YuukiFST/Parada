import type { VehicleFix } from '../core/types';
import { bearingDeg, haversineM } from '../core/geo';
import {
  HEADING_CAL_MAX_DT_S,
  HEADING_CAL_MIN_DISP_M,
  HEADING_CAL_MIN_N,
  HEADING_CAL_RATIO,
} from './params';

const DEG = Math.PI / 180;

/** Compass bearing (0 = north, clockwise) from a math angle (0 = east, counter-clockwise). */
const mathToCompass = (h: number): number => (((90 - h) % 360) + 360) % 360;

/**
 * Detects which angle convention the feed's `headingDeg` uses, from the fleet's own movement.
 * `VehicleFix.headingDeg` is specified as a compass bearing, but the live MTU feed reports a
 * math angle (0 = east, counter-clockwise): on the 2026-12-05 recording `90 − bearing` agrees
 * with the displacement between fixes to a median of 9°, the raw value to 98°. Each pair of
 * consecutive fixes that moved far enough scores both conventions by (1 − cos Δ) / 2; the math
 * convention is adopted once it costs less than HEADING_CAL_RATIO of the compass one over at
 * least HEADING_CAL_MIN_N pairs, so a corrected upstream (or the simulator) stays compass.
 */
export class FeedHeading {
  private compassCost = 0;
  private mathCost = 0;
  private n = 0;
  math = false;

  /** Whether enough movement was seen to know the convention (headings are trusted after). */
  get decided(): boolean {
    return this.n >= HEADING_CAL_MIN_N;
  }

  /** Score the raw heading of `fix` against the displacement from `prev` (same vehicle). */
  observe(prev: VehicleFix, fix: VehicleFix): void {
    const h = fix.headingDeg;
    if (h === null) return;
    const dt = (fix.transmittedAt - prev.transmittedAt) / 1000;
    if (dt <= 0 || dt > HEADING_CAL_MAX_DT_S) return;
    if (haversineM(prev.lat, prev.lng, fix.lat, fix.lng) < HEADING_CAL_MIN_DISP_M) return;
    const b = bearingDeg(prev.lat, prev.lng, fix.lat, fix.lng);
    this.compassCost += (1 - Math.cos((h - b) * DEG)) / 2;
    this.mathCost += (1 - Math.cos((mathToCompass(h) - b) * DEG)) / 2;
    this.n++;
    this.math = this.n >= HEADING_CAL_MIN_N && this.mathCost < HEADING_CAL_RATIO * this.compassCost;
  }

  /** The fix with a compass heading (the same object when no conversion applies). */
  normalise(fix: VehicleFix): VehicleFix {
    if (!this.math || fix.headingDeg === null) return fix;
    return { ...fix, headingDeg: mathToCompass(fix.headingDeg) };
  }
}
