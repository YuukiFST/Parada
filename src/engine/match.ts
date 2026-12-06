import type { MatchedPosition, Trajeto, VehicleFix } from '../core/types';
import type { MatchToTrajeto } from '../core/contracts';
import { forEachNearSegment, getGeom, type Geom } from './geometry';
import {
  MATCH_BACK_TOL_M,
  MATCH_DEFAULT_AHEAD_M,
  MATCH_END_ZONE_M,
  MATCH_EXPECTED_WEIGHT,
  MATCH_HEADING_MIN_SPEED_KMH,
  MATCH_HEADING_PENALTY_M,
  MATCH_HEADING_UNKNOWN_SPEED,
  MATCH_MAX_OFFSET_M,
  MATCH_PROGRESS_PENALTY_M,
  MATCH_PROGRESS_TOL_FRAC,
  MATCH_RESTART_MARGIN_M,
  MATCH_START_ZONE_M,
} from './params';

const DEG = Math.PI / 180;

export interface MatchOptions {
  /** distM of the previous match on the same trajeto, or null for a fresh match. */
  prevDistM: number | null;
  /** Forward window from prevDistM. */
  aheadM: number;
  /** Where the vehicle is expected to be (soft preference), or null. */
  expectedDistM: number | null;
}

export interface MatchResult extends MatchedPosition {
  /** Segment index of the match. */
  seg: number;
  /** True when the match restarted near the beginning after a previous match near the end. */
  restart: boolean;
}

type FixLike = Pick<VehicleFix, 'lat' | 'lng' | 'headingDeg' | 'speedKmh' | 'progressPct'>;

/**
 * Core matcher. Candidates are segments within MATCH_MAX_OFFSET_M (via the spatial index);
 * the winner minimises lateral offset + heading penalty + (fresh only) progress penalty +
 * distance from the expected position, restricted to the allowed window when a previous
 * match exists.
 */
export function matchCore(g: Geom, fix: FixLike, opts: MatchOptions): MatchResult | null {
  const t = g.trajeto;
  if (g.n < 2) return null;
  const x = (fix.lng - g.lng0) * g.kx;
  const y = (fix.lat - g.lat0) * g.ky;
  const length = t.cumM[g.n - 1]!;
  const prev = opts.prevDistM;
  const useHeading =
    fix.headingDeg !== null &&
    Number.isFinite(fix.headingDeg) &&
    (fix.speedKmh === null
      ? MATCH_HEADING_UNKNOWN_SPEED
      : fix.speedKmh >= MATCH_HEADING_MIN_SPEED_KMH);
  const progressDist =
    prev === null && fix.progressPct !== null && Number.isFinite(fix.progressPct)
      ? (Math.min(100, Math.max(0, fix.progressPct)) / 100) * length
      : null;
  const progressTol = Math.max(1, MATCH_PROGRESS_TOL_FRAC * length);
  const restartAllowed = prev !== null && prev >= length - MATCH_END_ZONE_M;

  let bestCost = Infinity;
  let bestSeg = -1;
  let bestT = 0;
  let bestOffset = 0;
  let bestAlong = 0;

  forEachNearSegment(g, x, y, MATCH_MAX_OFFSET_M, (s) => {
    const ax = g.xs[s]!;
    const ay = g.ys[s]!;
    const dx = g.xs[s + 1]! - ax;
    const dy = g.ys[s + 1]! - ay;
    const l2 = dx * dx + dy * dy;
    let f = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
    if (f < 0) f = 0;
    else if (f > 1) f = 1;
    const px = ax + f * dx - x;
    const py = ay + f * dy - y;
    const offset = Math.sqrt(px * px + py * py);
    if (offset > MATCH_MAX_OFFSET_M) return;
    const c0 = t.cumM[s]!;
    const along = c0 + f * (t.cumM[s + 1]! - c0);
    let cost = offset;
    let inWindow = true;
    if (prev !== null) {
      inWindow = along >= prev - MATCH_BACK_TOL_M && along <= prev + opts.aheadM;
      if (!inWindow) {
        if (!(restartAllowed && along <= MATCH_START_ZONE_M)) return;
        cost += MATCH_RESTART_MARGIN_M;
      }
    }
    if (useHeading) {
      const diff = (fix.headingDeg! - g.segBearing[s]!) * DEG;
      cost += (MATCH_HEADING_PENALTY_M * (1 - Math.cos(diff))) / 2;
    }
    if (progressDist !== null) {
      cost += MATCH_PROGRESS_PENALTY_M * Math.min(1, Math.abs(along - progressDist) / progressTol);
    }
    if (inWindow && opts.expectedDistM !== null) {
      cost += MATCH_EXPECTED_WEIGHT * Math.abs(along - opts.expectedDistM);
    }
    if (cost < bestCost) {
      bestCost = cost;
      bestSeg = s;
      bestT = f;
      bestOffset = offset;
      bestAlong = along;
    }
  });

  if (bestSeg < 0) return null;
  const sh = t.shape;
  const i = bestSeg;
  return {
    trajetoId: t.id,
    distM: bestAlong,
    lng: sh[2 * i]! + bestT * (sh[2 * i + 2]! - sh[2 * i]!),
    lat: sh[2 * i + 1]! + bestT * (sh[2 * i + 3]! - sh[2 * i + 1]!),
    bearingDeg: g.segBearing[i]!,
    offsetM: bestOffset,
    seg: i,
    restart: prev !== null && bestAlong < prev - MATCH_BACK_TOL_M,
  };
}

/**
 * Snap a fix onto a trajeto shape. With `previous` on the same trajeto the search is limited
 * to [previous.distM − MATCH_BACK_TOL_M, previous.distM + MATCH_DEFAULT_AHEAD_M] (plus the
 * start zone when previous is near the end, i.e. a new trip), which keeps progress monotonic
 * and the match on the right pass of a self-overlapping shape. Returns null when the fix is
 * further than MATCH_MAX_OFFSET_M from every allowed candidate.
 */
export const matchToTrajeto: MatchToTrajeto = (
  trajeto: Trajeto,
  fix: VehicleFix,
  previous: MatchedPosition | null,
) => {
  const prevDistM = previous && previous.trajetoId === trajeto.id ? previous.distM : null;
  const r = matchCore(getGeom(trajeto), fix, {
    prevDistM,
    aheadM: MATCH_DEFAULT_AHEAD_M,
    expectedDistM: null,
  });
  if (!r) return null;
  return {
    trajetoId: r.trajetoId,
    distM: r.distM,
    lat: r.lat,
    lng: r.lng,
    bearingDeg: r.bearingDeg,
    offsetM: r.offsetM,
  };
};
