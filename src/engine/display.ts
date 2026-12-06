import type { VehicleView } from '../core/types';
import { EARTH_RADIUS_M, bearingDeg } from '../core/geo';
import { pointAt, type Geom } from './geometry';
import type { SpeedModel } from './model';
import { easeOut, travelSeconds, type VState } from './state';
import {
  CONVERGE_MS,
  NOISE_TOL_M,
  PREDICT_DEAD_RECKON_S,
  PREDICT_NULL_HOLD_S,
  PREDICT_OWN_SPEED_S,
  PREDICT_STOPPED_HOLD_S,
  SPEED_MAX_MPS,
  STALE_AFTER_S,
  BEARING_AHEAD_M,
  BEARING_BACK_M,
  PREDICT_MAX_AHEAD_M,
} from './params';

/** Where and how a vehicle is drawn: prediction along the shape, hold, bearing, display state. */
export function createDisplay(model: SpeedModel): {
  predDist(s: VState, atMs: number): number;
  displayDist(s: VState, nowMs: number): number;
  rawPosition(s: VState, nowMs: number, out: { lat: number; lng: number }): void;
  fillView(s: VState, nowMs: number): VehicleView;
} {
  /**
   * Predicted distM at nowMs. The vehicle's own speed drives the first PREDICT_OWN_SPEED_S
   * seconds, then the learned pace profile of the trajeto takes over (it knows where buses
   * slow down and dwell). A bus reporting speed 0 waits PREDICT_STOPPED_HOLD_S before
   * resuming at the profile; ignition off stays put. Fix age beyond the horizon ramps the
   * travel time to a stop (travelSeconds). The result is at most PREDICT_MAX_AHEAD_M past the
   * last fix's match and never past the trajeto end.
   */
  function predDist(s: VState, atMs: number): number {
    const d0 = s.match!.distM;
    return Math.min(predAlong(s, atMs), d0 + PREDICT_MAX_AHEAD_M);
  }

  function predAlong(s: VState, atMs: number): number {
    const m = s.match!;
    if (s.uncertain || s.reversing) return m.distM;
    // While a suspect fix is held, the bus is not drawn further than when it arrived.
    const nowMs = s.pending ? Math.min(atMs, s.pending.receivedAt) : atMs;
    const traj = s.trajeto!;
    if (!s.fix.ignition) return m.distM;
    const tau = travelSeconds((nowMs - s.fix.transmittedAt) / 1000);
    const r = s.ratio;
    if (Number.isNaN(s.speedMps)) {
      const t = tau - PREDICT_NULL_HOLD_S;
      return t > 0 ? model.advance(traj.id, m.distM, t / r, traj.lengthM, nowMs) : m.distM;
    }
    if (s.speedMps <= 0) {
      const t = tau - PREDICT_STOPPED_HOLD_S;
      return t > 0 ? model.advance(traj.id, m.distM, t / r, traj.lengthM, nowMs) : m.distM;
    }
    const own = Math.min(tau, PREDICT_OWN_SPEED_S);
    const d1 = Math.min(m.distM + s.speedMps * own, traj.lengthM);
    return tau > own ? model.advance(traj.id, d1, (tau - own) / r, traj.lengthM, nowMs) : d1;
  }

  /** Raw fix, dead-reckoned along its heading when enabled (unmatched vehicles). */
  function rawPosition(s: VState, nowMs: number, out: { lat: number; lng: number }): void {
    const f = s.fix;
    out.lat = f.lat;
    out.lng = f.lng;
    if (!(PREDICT_DEAD_RECKON_S > 0) || !f.ignition || f.headingDeg === null) return;
    if (!(f.speedKmh !== null && f.speedKmh > 0)) return;
    const t = Math.min(Math.max(0, (nowMs - f.transmittedAt) / 1000), PREDICT_DEAD_RECKON_S);
    const d = (Math.min(f.speedKmh / 3.6, SPEED_MAX_MPS) * t) / EARTH_RADIUS_M;
    const h = (f.headingDeg * Math.PI) / 180;
    out.lat = f.lat + (d * Math.cos(h) * 180) / Math.PI;
    out.lng = f.lng + (d * Math.sin(h) * 180) / Math.PI / Math.cos((f.lat * Math.PI) / 180);
  }

  function displayDist(s: VState, nowMs: number): number {
    let d = predDist(s, nowMs);
    if (s.c0 !== 0) {
      const frac = (nowMs - s.corrT0) / CONVERGE_MS;
      if (frac >= 1) s.c0 = 0;
      else if (frac > 0) d += s.c0 * easeOut(1 - frac);
      else d += s.c0;
    }
    if (d < s.shownDist && (nowMs < s.holdUntil || s.shownDist - d <= NOISE_TOL_M)) d = s.shownDist;
    return d;
  }

  const bA = { distM: 0, lat: 0, lng: 0, bearingDeg: 0 };
  const bB = { distM: 0, lat: 0, lng: 0, bearingDeg: 0 };
  /**
   * Direction of travel at distM: the shape chord from BEARING_BACK_M behind to BEARING_AHEAD_M
   * ahead, so short zig-zags of the digitised shape and corners do not swing the marker.
   */
  function shapeBearing(g: Geom, d: number): number {
    pointAt(g, d - BEARING_BACK_M, bA);
    pointAt(g, d + BEARING_AHEAD_M, bB);
    if (bA.distM === bB.distM) return bA.bearingDeg;
    return bearingDeg(bA.lat, bA.lng, bB.lat, bB.lng);
  }

  /**
   * Bearing of a bus shown off any shape: the reported heading, else (standing or unknown speed
   * with no displacement) the last bearing shown, so a standing bus never turns around. The
   * displacement between fixes was measured worse than the heading here (the bus is drawn at a
   * fix 30-90 s old, and short displacements are mostly GPS noise).
   */
  function offShapeBearing(s: VState): number | null {
    const f = s.fix;
    if (f.headingDeg !== null) return f.headingDeg;
    const standing = f.speedKmh === 0 || (f.speedKmh === null && s.moveBearing === null);
    return standing ? s.lastBearing : null;
  }

  function fillView(s: VState, nowMs: number): VehicleView {
    const v = s.view;
    const age = (nowMs - s.fix.transmittedAt) / 1000;
    v.ageSec = age;
    v.stale = age > STALE_AFTER_S;
    if (s.match && s.geom && s.trajeto) {
      const d = displayDist(s, nowMs);
      s.shownDist = d;
      const vm = s.viewMatch;
      pointAt(s.geom, d, vm);
      vm.trajetoId = s.trajeto.id;
      vm.offsetM = s.match.offsetM;
      v.match = vm;
      v.inferredTrajetoId = s.inferred ? s.trajeto.id : null;
      v.lat = vm.lat;
      v.lng = vm.lng;
      v.bearingDeg = s.reversing
        ? (s.moveBearing ?? s.fix.headingDeg)
        : s.uncertain
          ? (s.fix.headingDeg ?? shapeBearing(s.geom, d))
          : shapeBearing(s.geom, d);
    } else {
      v.match = null;
      v.inferredTrajetoId = null;
      rawPosition(s, nowMs, v);
      v.bearingDeg = offShapeBearing(s);
    }
    if (v.bearingDeg !== null) s.lastBearing = v.bearingDeg;
    v.offsetM = s.offsetM;
    v.displayState = v.stale
      ? 'stale'
      : s.pending || (s.match && (s.uncertain || s.reversing))
        ? 'uncertain'
        : s.match
          ? 'on-route'
          : s.trajeto
            ? 'off-route'
            : 'unassigned';
    return v;
  }

  return { predDist, displayDist, rawPosition, fillView };
}
