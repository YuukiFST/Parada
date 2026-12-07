import {
  DEFAULT_SPEED_KMH,
  MODEL_ALPHA,
  MODEL_FLEET_HALF_LIFE_MS,
  MODEL_FLEET_MAX,
  MODEL_FLEET_MIN,
  MODEL_FLEET_PRIOR_S,
  MODEL_FLEET_START,
  MODEL_HALF_LIFE_MS,
  MODEL_MAX_DWELL_S,
  MODEL_MAX_OBS_DT_S,
  MODEL_SEGMENT_M,
  MODEL_SEG_PRIOR_N,
  MODEL_TERMINAL_ZONE_M,
  MODEL_TRAJ_EWMA_M,
  MODEL_TRAJ_PRIOR_M,
  PRIOR_SCHEDULE_WEIGHT,
  SPEED_MAX_MPS,
} from './params';
import { stretchPace, type StretchTimes } from './stretch';

const DEFAULT_PACE = 3.6 / DEFAULT_SPEED_KMH; // s per metre
const LN2 = Math.LN2;
const EXPORT_VERSION = 1;

/**
 * Learned travel pace of one trajeto. Each segment accumulates exponentially forgotten
 * time T (s) and distance D (m); pace = T / D. One full traversal of a segment forgets
 * MODEL_ALPHA of the old evidence, and evidence also halves every MODEL_HALF_LIFE_MS.
 */
interface TrajModel {
  lengthM: number;
  T: Float64Array;
  D: Float64Array;
  at: Float64Array; // ms of the last update per segment, 0 = never
  TT: number;
  DT: number;
  atT: number;
}

export interface RemainingTime {
  sec: number;
  /** Distance-weighted learned traversals over the stretch (0 = nothing learned). */
  learnedN: number;
}

function fleetDecay(at: number, nowMs: number): number {
  if (at <= 0 || nowMs <= at) return 1;
  return Math.exp((-LN2 * (nowMs - at)) / MODEL_FLEET_HALF_LIFE_MS);
}

function ageFactor(at: number, nowMs: number): number {
  if (at <= 0) return 0;
  const age = nowMs - at;
  return age <= 0 ? 1 : Math.exp((-LN2 * age) / MODEL_HALF_LIFE_MS);
}

export class SpeedModel {
  private readonly trajs = new Map<string, TrajModel>();
  /** Cold-start pace per trajeto (s/m), e.g. from the schedule; DEFAULT_PACE when absent. */
  private prior: ReadonlyMap<string, number> = new Map();

  /** Fleet-wide observed and prior-expected travel time (s), and the instant they refer to. */
  private fleetT = 0;
  private fleetE = 0;
  private fleetAt = 0;

  /** Learned times per stretch; null (today) leaves every prediction on the trajeto's own pace. */
  private stretches: StretchTimes | null = null;

  setPrior(prior: ReadonlyMap<string, number>): void {
    this.prior = prior;
  }

  setStretchTimes(times: StretchTimes | null): void {
    this.stretches = times;
  }

  /** Prior pace (s/m) of segment `k`: `tp`, the trajeto's pace, unless stretch times know better. */
  private segPrior(id: string, k: number, nowMs: number, tp: number): number {
    return this.stretches ? stretchPace(this.stretches, id, k, nowMs, tp) : tp;
  }

  /**
   * Observed / prior-expected travel time over the whole fleet, shrunk toward MODEL_FLEET_START
   * (toward 1 with no timetable: DEFAULT_PACE is not a timetable pace).
   */
  fleetFactor(nowMs: number): number {
    if (!(MODEL_FLEET_PRIOR_S > 0)) return 1;
    const f = fleetDecay(this.fleetAt, nowMs);
    const start = this.prior.size > 0 ? MODEL_FLEET_START : 1;
    const r =
      (this.fleetT * f + MODEL_FLEET_PRIOR_S * start) / (this.fleetE * f + MODEL_FLEET_PRIOR_S);
    return Math.min(MODEL_FLEET_MAX, Math.max(MODEL_FLEET_MIN, r));
  }

  /** Prior pace of a trajeto (s/m): schedule (or default) scaled by the fleet factor. */
  priorPace(trajetoId: string, nowMs: number): number {
    const sched = this.prior.get(trajetoId);
    const base =
      sched === undefined
        ? DEFAULT_PACE
        : PRIOR_SCHEDULE_WEIGHT * sched + (1 - PRIOR_SCHEDULE_WEIGHT) * DEFAULT_PACE;
    return base * this.fleetFactor(nowMs);
  }

  private observeFleet(trajetoId: string, dt: number, dd: number, nowMs: number): void {
    if (!(MODEL_FLEET_PRIOR_S > 0)) return;
    const f = fleetDecay(this.fleetAt, nowMs);
    this.fleetT = this.fleetT * f + dt;
    this.fleetE = this.fleetE * f + Math.max(0, dd) * (this.prior.get(trajetoId) ?? DEFAULT_PACE);
    this.fleetAt = Math.max(this.fleetAt, nowMs);
  }

  private get(trajetoId: string, lengthM: number): TrajModel {
    let m = this.trajs.get(trajetoId);
    const segs = Math.max(1, Math.ceil(lengthM / MODEL_SEGMENT_M));
    if (!m) {
      m = {
        lengthM,
        T: new Float64Array(segs),
        D: new Float64Array(segs),
        at: new Float64Array(segs),
        TT: 0,
        DT: 0,
        atT: 0,
      };
      this.trajs.set(trajetoId, m);
    } else if (m.T.length !== segs) {
      m = resize(m, segs, lengthM);
      this.trajs.set(trajetoId, m);
    }
    return m;
  }

  /**
   * Learn from two consecutive matched fixes of one vehicle on one trip:
   * at t0Ms it was at d0, at t1Ms at d1. Time is spread over the covered segments in
   * proportion to distance; stationary time goes to the segment where it stood.
   */
  observe(
    trajetoId: string,
    lengthM: number,
    d0: number,
    t0Ms: number,
    d1: number,
    t1Ms: number,
  ): void {
    const dt = (t1Ms - t0Ms) / 1000;
    if (!(dt > 0) || dt > MODEL_MAX_OBS_DT_S) return;
    const dd = d1 - d0;
    if (dd < -1 || dd / dt > SPEED_MAX_MPS * 1.3) return;
    const m = this.get(trajetoId, lengthM);
    const segs = m.T.length;
    if (dd < 1) {
      if (dt > MODEL_MAX_DWELL_S) return;
      if (d0 < MODEL_TERMINAL_ZONE_M || d0 > lengthM - MODEL_TERMINAL_ZONE_M) return;
      const k = Math.min(segs - 1, Math.max(0, Math.floor(d0 / MODEL_SEGMENT_M)));
      this.refresh(m, k, t1Ms);
      m.T[k]! += dt;
      this.refreshTraj(m, t1Ms);
      m.TT += dt;
      this.observeFleet(trajetoId, dt, 0, t1Ms);
      return;
    }
    const pace = dt / dd;
    const k0 = Math.max(0, Math.floor(d0 / MODEL_SEGMENT_M));
    const k1 = Math.min(segs - 1, Math.floor(d1 / MODEL_SEGMENT_M));
    for (let k = k0; k <= k1; k++) {
      const lo = Math.max(d0, k * MODEL_SEGMENT_M);
      const hi = Math.min(d1, (k + 1) * MODEL_SEGMENT_M);
      const cover = hi - lo;
      if (cover <= 0) continue;
      this.refresh(m, k, t1Ms);
      const keep = Math.pow(1 - MODEL_ALPHA, cover / MODEL_SEGMENT_M);
      m.T[k] = m.T[k]! * keep + cover * pace;
      m.D[k] = m.D[k]! * keep + cover;
    }
    this.refreshTraj(m, t1Ms);
    const keepT = Math.pow(1 - MODEL_ALPHA, dd / MODEL_TRAJ_EWMA_M);
    m.TT = m.TT * keepT + dt;
    m.DT = m.DT * keepT + dd;
    this.observeFleet(trajetoId, dt, dd, t1Ms);
  }

  private refresh(m: TrajModel, k: number, nowMs: number): void {
    const f = ageFactor(m.at[k]!, nowMs);
    m.T[k] = m.T[k]! * f;
    m.D[k] = m.D[k]! * f;
    m.at[k] = Math.max(m.at[k]!, nowMs);
  }

  private refreshTraj(m: TrajModel, nowMs: number): void {
    const f = ageFactor(m.atT, nowMs);
    m.TT *= f;
    m.DT *= f;
    m.atT = Math.max(m.atT, nowMs);
  }

  /** Trajeto-wide pace (s/m), shrunk toward the default speed when little is known. */
  trajPace(trajetoId: string, nowMs: number): number {
    const m = this.trajs.get(trajetoId);
    const p0 = this.priorPace(trajetoId, nowMs);
    if (!m) return p0;
    const f = ageFactor(m.atT, nowMs);
    return (m.TT * f + MODEL_TRAJ_PRIOR_M * p0) / (m.DT * f + MODEL_TRAJ_PRIOR_M);
  }

  /** Expected travel time from `fromM` to `toM` along the trajeto (integral of segment pace). */
  remaining(trajetoId: string, fromM: number, toM: number, nowMs: number): RemainingTime {
    const dist = toM - fromM;
    if (!(dist > 0)) return { sec: 0, learnedN: 0 };
    const m = this.trajs.get(trajetoId);
    const tp = this.trajPace(trajetoId, nowMs);
    if (!m && !this.stretches) return { sec: dist * tp, learnedN: 0 };
    const segs = m ? m.T.length : 0;
    const prior = MODEL_SEG_PRIOR_N * MODEL_SEGMENT_M;
    let sec = 0;
    let nSum = 0;
    const k0 = Math.max(0, Math.floor(fromM / MODEL_SEGMENT_M));
    const k1 = Math.floor(toM / MODEL_SEGMENT_M);
    for (let k = k0; k <= k1; k++) {
      const lo = Math.max(fromM, k * MODEL_SEGMENT_M);
      const hi = Math.min(toM, (k + 1) * MODEL_SEGMENT_M);
      const cover = hi - lo;
      if (cover <= 0) continue;
      const p = this.segPrior(trajetoId, k, nowMs, tp);
      if (!m || k >= segs) {
        sec += cover * p;
        continue;
      }
      const f = ageFactor(m.at[k]!, nowMs);
      const T = m.T[k]! * f;
      const D = m.D[k]! * f;
      sec += (cover * (T + prior * p)) / (D + prior);
      nSum += cover * (D / MODEL_SEGMENT_M);
    }
    return { sec, learnedN: nSum / dist };
  }

  /** Pace (s/m) of the segment containing distM, shrunk toward the trajeto average. */
  paceAt(trajetoId: string, distM: number, nowMs: number, trajPace?: number): number {
    const tp = trajPace ?? this.trajPace(trajetoId, nowMs);
    const m = this.trajs.get(trajetoId);
    const k = Math.floor(distM / MODEL_SEGMENT_M);
    if (k < 0) return tp;
    const p = this.segPrior(trajetoId, k, nowMs, tp);
    if (!m || k >= m.T.length) return p;
    const f = ageFactor(m.at[k]!, nowMs);
    const prior = MODEL_SEG_PRIOR_N * MODEL_SEGMENT_M;
    return (m.T[k]! * f + prior * p) / (m.D[k]! * f + prior);
  }

  /**
   * Distance expected to be covered from fromM in `seconds` following the learned pace
   * profile (inverse of remaining()). Stops at maxM.
   */
  advance(trajetoId: string, fromM: number, seconds: number, maxM: number, nowMs: number): number {
    let d = fromM;
    let budget = seconds;
    const tp = this.trajPace(trajetoId, nowMs);
    for (let guard = 0; budget > 0 && d < maxM && guard < 64; guard++) {
      const segEnd = Math.min(maxM, (Math.floor(d / MODEL_SEGMENT_M) + 1) * MODEL_SEGMENT_M);
      const pace = this.paceAt(trajetoId, d, nowMs, tp);
      const need = (segEnd - d) * pace;
      if (need >= budget) return d + budget / pace;
      budget -= need;
      d = segEnd;
    }
    return Math.min(d, maxM);
  }

  /**
   * JSON snapshot: per trajeto [lengthM, TT, DT, atT, segments as [T, D, at]...], plus `extra`
   * top-level keys (e.g. the engine's vehicle → line table under `ids`).
   */
  export(extra: Record<string, unknown> = {}): string {
    const out: Record<string, unknown> = {};
    for (const [id, m] of this.trajs) {
      const segs: number[] = [];
      for (let k = 0; k < m.T.length; k++)
        segs.push(r3(m.T[k]!), r3(m.D[k]!), Math.round(m.at[k]!));
      out[id] = { l: m.lengthM, tt: r3(m.TT), dt: r3(m.DT), at: Math.round(m.atT), s: segs };
    }
    return JSON.stringify({ ...extra, v: EXPORT_VERSION, segM: MODEL_SEGMENT_M, t: out });
  }

  /**
   * Merge a snapshot from `export()`. Per segment the newer entry wins. Malformed input is
   * ignored. Old entries carry their timestamp and so already count less (half-life decay).
   * Returns the parsed top-level object (for extra keys), or null when malformed.
   */
  import(json: string): Record<string, unknown> | null {
    let data: unknown;
    try {
      data = JSON.parse(json);
    } catch {
      return null;
    }
    if (!isRecord(data) || data.v !== EXPORT_VERSION) return null;
    if (data.segM !== MODEL_SEGMENT_M || !isRecord(data.t)) return data;
    for (const [id, raw] of Object.entries(data.t)) {
      if (!isRecord(raw)) continue;
      const l = num(raw.l);
      const s = raw.s;
      if (l === null || !(l > 0) || !Array.isArray(s)) continue;
      const m = this.get(id, this.trajs.get(id)?.lengthM ?? l);
      const at = num(raw.at) ?? 0;
      if (at > m.atT) {
        m.TT = Math.max(0, num(raw.tt) ?? 0);
        m.DT = Math.max(0, num(raw.dt) ?? 0);
        m.atT = at;
      }
      const n = Math.min(m.T.length, Math.floor(s.length / 3));
      for (let k = 0; k < n; k++) {
        const T = num(s[3 * k]);
        const D = num(s[3 * k + 1]);
        const a = num(s[3 * k + 2]);
        if (T === null || D === null || a === null || T < 0 || D < 0) continue;
        if (a > m.at[k]!) {
          m.T[k] = T;
          m.D[k] = D;
          m.at[k] = a;
        }
      }
    }
    return data;
  }
}

function resize(m: TrajModel, segs: number, lengthM: number): TrajModel {
  const T = new Float64Array(segs);
  const D = new Float64Array(segs);
  const at = new Float64Array(segs);
  const n = Math.min(segs, m.T.length);
  T.set(m.T.subarray(0, n));
  D.set(m.D.subarray(0, n));
  at.set(m.at.subarray(0, n));
  return { lengthM, T, D, at, TT: m.TT, DT: m.DT, atT: m.atT };
}

function r3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
