/**
 * Pure maths behind the phone sheet's drag (src/ui/Panel.tsx): release velocity, flick projection,
 * snap choice, rubber band past the ends, and the release spring. Units: px and ms; offsets grow
 * downward (a positive velocity moves the sheet down).
 */

/** A release this long after the last move carries no velocity: the finger had stopped. */
export const VELOCITY_STALE_MS = 100;
/** Apple's scroll deceleration rate; projection = v · d / (1 − d) with v in px/ms. */
export const DECELERATION = 0.998;
/** Rubber-band constant from UIScrollView. */
export const RUBBER = 0.55;
/** Release spring: duration 0.5 s, bounce 0.2 (damping ratio 0.8). */
export const SPRING = { periodMs: 500, damping: 0.8 } as const;

/** Velocity of one move sample, px/ms. */
export function sampleVelocity(y: number, lastY: number, t: number, lastT: number): number {
  return (y - lastY) / Math.max(1, t - lastT);
}

/** Velocity to release with: the last sample's, or 0 when the finger rested before lifting. */
export function releaseVelocity(lastSampleV: number, msSinceLastSample: number): number {
  return msSinceLastSample > VELOCITY_STALE_MS ? 0 : lastSampleV;
}

/** Where a flick at `v` px/ms from `pos` would come to rest. */
export function project(pos: number, v: number): number {
  return pos + (v * DECELERATION) / (1 - DECELERATION);
}

/** The candidate closest to `target`; ties keep the earlier candidate. */
export function nearest<T>(target: number, candidates: readonly { key: T; at: number }[]): T {
  let best = candidates[0]!;
  for (const c of candidates) if (Math.abs(c.at - target) < Math.abs(best.at - target)) best = c;
  return best.key;
}

/** Distance actually travelled when pulled `over` px past an end of a `dim` px track. */
export function rubberBand(over: number, dim: number): number {
  if (over <= 0) return 0;
  return (over * dim * RUBBER) / (dim + RUBBER * over);
}

/** `raw` kept inside [min, max], with resistance instead of a hard stop beyond either end. */
export function clampRubber(raw: number, min: number, max: number, dim: number): number {
  if (raw < min) return min - rubberBand(min - raw, dim);
  if (raw > max) return max + rubberBand(raw - max, dim);
  return raw;
}

export interface SpringState {
  /** Displacement from the target, px. */
  x: number;
  /** Velocity, px/ms. */
  v: number;
}

const OMEGA = (2 * Math.PI) / SPRING.periodMs;
const SUBSTEP_MS = 8;

/** Advances the spring by `dtMs` (semi-implicit Euler in ≤ 8 ms steps, stable at any frame rate). */
export function springStep(s: SpringState, dtMs: number): SpringState {
  let { x, v } = s;
  let left = Math.min(Math.max(0, dtMs), 64);
  while (left > 0) {
    const dt = Math.min(SUBSTEP_MS, left);
    v += (-OMEGA * OMEGA * x - 2 * SPRING.damping * OMEGA * v) * dt;
    x += v * dt;
    left -= dt;
  }
  return { x, v };
}

/** At rest: within half a pixel and barely moving. */
export const springSettled = (s: SpringState): boolean =>
  Math.abs(s.x) < 0.5 && Math.abs(s.v) < 0.01;
