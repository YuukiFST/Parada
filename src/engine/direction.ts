import type { Network, Trajeto, VehicleFix } from '../core/types';
import { forEachNearSegment, getGeom, type Geom } from './geometry';
import { matchCore, type MatchResult } from './match';
import type { VState } from './state';
import {
  AMBIG_MIN_SEP_M,
  DIR_AGAINST_HEADING_DEG,
  DIR_BACK_STEPS,
  DIR_BIG_STEP_M,
  DIR_MAX_DT_S,
  DIR_HEADING_MIN_SPEED_KMH,
  DIR_NOISE_M,
  MATCH_END_ZONE_M,
  MATCH_MAX_OFFSET_M,
  MATCH_START_ZONE_M,
} from './params';

const angle = (a: number, b: number): number => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
};

/** True when the fix reports a moving heading pointing against `bearingDeg`. */
export function headingAgainst(fix: VehicleFix, bearingDeg: number): boolean {
  if (fix.headingDeg === null) return false;
  if (fix.speedKmh === null || fix.speedKmh < DIR_HEADING_MIN_SPEED_KMH) return false;
  return angle(fix.headingDeg, bearingDeg) > DIR_AGAINST_HEADING_DEG;
}

/**
 * Opposite-direction siblings of every trajeto: the trajetos of the same line (or of a line with
 * the same public number) whose sentido differs.
 */
export class Siblings {
  private readonly byTrajeto = new Map<string, Trajeto[]>();

  constructor(network: Network) {
    const byNumber = new Map<string, Trajeto[]>();
    for (const t of network.trajetos) {
      const key = network.lineById.get(t.lineId)?.numero ?? t.lineId;
      let l = byNumber.get(key);
      if (!l) byNumber.set(key, (l = []));
      l.push(t);
    }
    for (const group of byNumber.values()) {
      for (const t of group) {
        this.byTrajeto.set(
          t.id,
          group.filter((o) => o !== t && o.sentido !== t.sentido),
        );
      }
    }
  }

  of(trajeto: Trajeto): readonly Trajeto[] {
    return this.byTrajeto.get(trajeto.id) ?? [];
  }

  /**
   * The opposite sibling on which the bus moves forward from `prev` to `fix`, with the match of
   * `fix` on it, or null. A sibling qualifies when both fixes match it, the along-shape progress
   * is at least DIR_NOISE_M and the reported heading does not point against it.
   */
  forward(
    trajeto: Trajeto,
    prev: VehicleFix,
    fix: VehicleFix,
  ): { trajeto: Trajeto; match: MatchResult } | null {
    let best: { trajeto: Trajeto; match: MatchResult } | null = null;
    for (const o of this.byTrajeto.get(trajeto.id) ?? []) {
      const g = getGeom(o);
      const m1 = matchCore(g, fix, { prevDistM: null, aheadM: 0, expectedDistM: null });
      if (!m1 || headingAgainst(fix, m1.bearingDeg)) continue;
      const m0 = matchCore(g, prev, {
        prevDistM: null,
        aheadM: 0,
        expectedDistM: m1.distM,
      });
      if (!m0 || m1.distM - m0.distM < DIR_NOISE_M) continue;
      if (!best || m1.offsetM < best.match.offsetM) best = { trajeto: o, match: m1 };
    }
    return best;
  }
}

/**
 * Whether the shape passes near the fix again in the other direction: a segment within
 * MATCH_MAX_OFFSET_M, at least AMBIG_MIN_SEP_M along the shape from `m` and pointing more than
 * 90° away from it (out-and-back and loop shapes). Without movement or a heading, a first fix
 * there cannot tell which pass the bus is on.
 */
export function otherPassNear(
  g: Geom,
  fix: Pick<VehicleFix, 'lat' | 'lng'>,
  m: MatchResult,
): boolean {
  const t = g.trajeto;
  const x = (fix.lng - g.lng0) * g.kx;
  const y = (fix.lat - g.lat0) * g.ky;
  let found = false;
  forEachNearSegment(g, x, y, MATCH_MAX_OFFSET_M, (s) => {
    if (found) return;
    const ax = g.xs[s]!;
    const ay = g.ys[s]!;
    const dx = g.xs[s + 1]! - ax;
    const dy = g.ys[s + 1]! - ay;
    const l2 = dx * dx + dy * dy;
    const f = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    if (Math.hypot(ax + f * dx - x, ay + f * dy - y) > MATCH_MAX_OFFSET_M) return;
    const along = t.cumM[s]! + f * (t.cumM[s + 1]! - t.cumM[s]!);
    if (Math.abs(along - m.distM) < AMBIG_MIN_SEP_M) return;
    if (angle(g.segBearing[s]!, m.bearingDeg) > 90) found = true;
  });
  return found;
}

/**
 * Direction evidence of `fix` on `trajeto` against the previous fix's match. A step back of more
 * than DIR_NOISE_M (not a new trip, and with the bus reported moving: a standing bus drifts) counts;
 * re-evaluation is due on a step back of more than DIR_BIG_STEP_M, on DIR_BACK_STEPS consecutive
 * steps back, or on a moving heading against the matched segment (once the feed's heading
 * convention is known). Returns the fix's match nearest the previous one when due.
 */
export function directionCheck(
  headingsDecided: boolean,
  s: VState,
  trajeto: Trajeto,
  fix: VehicleFix,
  m: MatchResult | null,
): MatchResult | null {
  const a = s.anchor;
  if (!a || s.fix === fix) return null;
  if (fix.transmittedAt - s.anchorT > DIR_MAX_DT_S * 1000) return null;
  // The matcher found the bus going forward (or starting a new trip): no evidence against.
  if (m && !(m.distM < a.distM - DIR_NOISE_M) && !headingAgainst(fix, m.bearingDeg)) {
    s.backSteps = 0;
    if (m.distM > a.distM + DIR_NOISE_M) s.reversing = false;
    return null;
  }
  if (m?.restart) return null;
  const near = matchCore(getGeom(trajeto), fix, {
    prevDistM: null,
    aheadM: 0,
    expectedDistM: a.distM,
  });
  if (!near) return null;
  const step = near.distM - a.distM;
  const newTrip = a.distM > trajeto.lengthM - MATCH_END_ZONE_M && near.distM < MATCH_START_ZONE_M;
  // GPS drift of a standing bus (reported below DIR_HEADING_MIN_SPEED_KMH) is not a step back.
  const moving = fix.speedKmh === null || fix.speedKmh >= DIR_HEADING_MIN_SPEED_KMH;
  const backStep = step < -DIR_NOISE_M && !newTrip && moving;
  if (backStep) s.backSteps++;
  else if (step > DIR_NOISE_M) {
    s.backSteps = 0;
    s.reversing = false;
  }
  const against =
    headingsDecided && step <= DIR_NOISE_M && m !== null && headingAgainst(fix, m.bearingDeg);
  const due = against || (backStep && (step < -DIR_BIG_STEP_M || s.backSteps >= DIR_BACK_STEPS));
  return due ? near : null;
}
