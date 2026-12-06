import type { MatchedPosition, Trajeto, VehicleFix, VehicleView } from '../core/types';
import { bearingDeg, haversineM } from '../core/geo';
import { getGeom, type Geom } from './geometry';
import { matchCore, type MatchResult } from './match';
import { newInferState, type InferState } from './infer';
import {
  MATCH_AHEAD_SLACK_M,
  MATCH_MAX_SPEED_MPS,
  MATCH_MIN_AHEAD_M,
  MATCH_RESET_AFTER_MISSES,
  PREDICT_DECAY_S,
  PREDICT_FULL_SPEED_S,
  SPEED_ALONG_WEIGHT,
  SPEED_MAX_MPS,
  SPEED_MIN_SPAN_S,
  BEARING_MOVE_MAX_DT_S,
  BEARING_MOVE_MIN_M,
  DIR_HEADING_MIN_SPEED_KMH,
} from './params';

/** Per-vehicle engine state. */
export interface VState {
  fix: VehicleFix;
  trajeto: Trajeto | null;
  /** True when `trajeto` was inferred rather than taken from the feed. */
  inferred: boolean;
  inf: InferState;
  geom: Geom | null;
  /** Match of the current fix, or null. */
  match: MatchResult | null;
  /** Last successful match and its transmittedAt, kept across unmatched fixes. */
  anchor: MatchResult | null;
  anchorT: number;
  misses: number;
  histT: number[];
  histD: number[];
  speedMps: number;
  /** Recent observed and model-expected travel time (s) of this vehicle on this trip. */
  ratioT: number;
  ratioE: number;
  /** Observed / expected pace of this vehicle, applied to the learned profile. */
  ratio: number;
  /** Along-shape correction (m) decaying to 0 over CONVERGE_MS from corrT0. */
  c0: number;
  corrT0: number;
  /** Last displayed distM: the marker never goes below it while holding; -Infinity when none. */
  shownDist: number;
  /** The marker holds at shownDist until the prediction catches up, at most until this instant. */
  holdUntil: number;
  view: VehicleView;
  viewMatch: MatchedPosition;
  /** Bearing of the displacement from the previous fix when it was large enough, else null. */
  moveBearing: number | null;
  /** Last bearing shown, kept while the bus stands still. */
  lastBearing: number | null;
  /**
   * The match came from a fix with no history on a stretch the shape passes twice in opposite
   * directions, with no heading or movement to choose: drawn snapped, without extrapolation.
   */
  uncertain: boolean;
  /** Consecutive fixes that landed behind the previous one on the trajeto. */
  backSteps: number;
  /** The bus moves against its trajeto with no sibling to explain it: drawn at its fix, not moved. */
  reversing: boolean;
  /** Lateral distance of the last fix from the trajeto shape (VehicleView.offsetM). */
  offsetM: number | null;
  /** A fix implying an impossible jump, held until the next fix confirms or refutes it. */
  pending: VehicleFix | null;
  /** Opposite sibling used instead of the feed trajeto `flipFor`, which the bus drives against. */
  flip: Trajeto | null;
  flipFor: string;
}

/** Seconds of travel at full speed equivalent to a fix age (speed ramps to 0 past the horizon). */
export function travelSeconds(ageSec: number): number {
  if (ageSec <= 0) return 0;
  if (ageSec <= PREDICT_FULL_SPEED_S) return ageSec;
  const x = Math.min(ageSec - PREDICT_FULL_SPEED_S, PREDICT_DECAY_S);
  return PREDICT_FULL_SPEED_S + x - (x * x) / (2 * PREDICT_DECAY_S);
}

/** Whether the fix reports a heading while moving (enough to tell the direction of travel). */
export function headingKnown(fix: VehicleFix): boolean {
  return (
    fix.headingDeg !== null && fix.speedKmh !== null && fix.speedKmh >= DIR_HEADING_MIN_SPEED_KMH
  );
}

/** Bearing of the displacement prev → fix when it is large and recent enough, else null. */
export function movementBearing(prev: VehicleFix, fix: VehicleFix): number | null {
  if (prev === fix || fix.transmittedAt - prev.transmittedAt > BEARING_MOVE_MAX_DT_S * 1000)
    return null;
  if (haversineM(prev.lat, prev.lng, fix.lat, fix.lng) < BEARING_MOVE_MIN_M) return null;
  return bearingDeg(prev.lat, prev.lng, fix.lat, fix.lng);
}

export function easeOut(remainingFrac: number): number {
  // remainingFrac 1 → 0; smoothstep keeps velocity continuous at both ends.
  const x = 1 - remainingFrac;
  return 1 - x * x * (3 - 2 * x);
}

/**
 * Speed along the shape (m/s) after a fix: 0 when reported stopped or ignition off, NaN when
 * unknown (no reported speed and no usable fix history), in which case the learned profile
 * drives the whole prediction.
 */
export function estimateSpeed(s: VState, fix: VehicleFix): number {
  if (!fix.ignition || fix.speedKmh === 0) return 0;
  const vInst = fix.speedKmh === null ? NaN : Math.max(0, fix.speedKmh / 3.6);
  const n = s.histT.length;
  let vAlong = NaN;
  if (n >= 2) {
    const span = (s.histT[n - 1]! - s.histT[0]!) / 1000;
    if (span >= SPEED_MIN_SPAN_S) vAlong = Math.max(0, (s.histD[n - 1]! - s.histD[0]!) / span);
  }
  let v: number;
  if (Number.isNaN(vInst)) v = vAlong;
  else if (Number.isNaN(vAlong)) v = vInst;
  else v = SPEED_ALONG_WEIGHT * vAlong + (1 - SPEED_ALONG_WEIGHT) * vInst;
  return Number.isNaN(v) ? NaN : Math.min(v, SPEED_MAX_MPS);
}

/** Match a fix on `trajeto`, continuing from the vehicle's anchor unless `reset`. */
export function matchOn(
  s: VState,
  trajeto: Trajeto,
  fix: VehicleFix,
  reset: boolean,
): MatchResult | null {
  if (fix.offRoute) return null;
  const geom = getGeom(trajeto);
  const a = !reset && !s.uncertain ? s.anchor : null;
  if (!a) {
    s.misses = 0;
    // After an ambiguous first fix the pass is chosen by the movement since it.
    const mb = s.uncertain ? movementBearing(s.fix, fix) : null;
    const probe =
      mb === null ? fix : { ...fix, headingDeg: mb, speedKmh: Math.max(fix.speedKmh ?? 0, 20) };
    const m = matchCore(geom, probe, { prevDistM: null, aheadM: 0, expectedDistM: null });
    if (m) m.restart = false;
    return m;
  }
  const dt = Math.max(0, (fix.transmittedAt - s.anchorT) / 1000);
  const aheadM = Math.max(MATCH_MIN_AHEAD_M, dt * MATCH_MAX_SPEED_MPS + MATCH_AHEAD_SLACK_M);
  const v = Number.isNaN(s.speedMps) ? 0 : s.speedMps;
  const expectedDistM = a.distM + v * dt;
  const m = matchCore(geom, fix, { prevDistM: a.distM, aheadM, expectedDistM });
  if (m) {
    s.misses = 0;
    return m;
  }
  s.misses++;
  const fresh = matchCore(geom, fix, { prevDistM: null, aheadM: 0, expectedDistM: null });
  if (fresh && (fresh.distM >= a.distM || s.misses >= MATCH_RESET_AFTER_MISSES)) {
    s.misses = 0;
    // A backward fresh match is a reset: flag it like a new trip.
    return fresh.distM < a.distM ? { ...fresh, restart: true } : fresh;
  }
  return null;
}

export function newState(fix: VehicleFix): VState {
  const view: VehicleView = {
    fix,
    match: null,
    lat: fix.lat,
    lng: fix.lng,
    bearingDeg: fix.headingDeg,
    ageSec: 0,
    stale: false,
    inferredTrajetoId: null,
    displayState: 'unassigned',
    offsetM: null,
  };
  return {
    fix,
    trajeto: null,
    inferred: false,
    inf: newInferState(),
    geom: null,
    match: null,
    anchor: null,
    anchorT: 0,
    misses: 0,
    histT: [],
    histD: [],
    speedMps: 0,
    ratioT: 0,
    ratioE: 0,
    ratio: 1,
    c0: 0,
    corrT0: 0,
    shownDist: -Infinity,
    holdUntil: 0,
    view,
    viewMatch: { trajetoId: '', distM: 0, lat: 0, lng: 0, bearingDeg: 0, offsetM: 0 },
    moveBearing: null,
    lastBearing: null,
    flip: null,
    flipFor: '',
    pending: null,
    uncertain: false,
    offsetM: null,
    backSteps: 0,
    reversing: false,
  };
}
