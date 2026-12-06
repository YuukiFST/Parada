import type { Network, Trajeto, VehicleFix } from '../core/types';
import { EARTH_RADIUS_M } from '../core/geo';
import { getGeom, type Geom } from './geometry';
import { matchCore } from './match';
import {
  INFER_ACCEPT_MARGIN,
  INFER_ACCEPT_STREAK,
  INFER_ACCEPT_TRAVEL_M,
  INFER_CAND_RADIUS_M,
  INFER_DECAY,
  INFER_DIR_MIN_M,
  INFER_DIR_W,
  INFER_DROP_GAP,
  INFER_DROP_MISSES,
  INFER_BAN_FIXES,
  INFER_FEED_PRIOR,
  INFER_FINISHED_FRAC,
  INFER_HEADING_W,
  INFER_HISTORY_N,
  INFER_INDEX_CELL_M,
  INFER_LINE_PRIOR,
  INFER_LINE_PRIOR_FULL_MS,
  INFER_MEMORY_MAX_AGE_MS,
  INFER_MISS,
  INFER_MOVE_MIN_M,
  INFER_NEXT_PRIOR,
  INFER_NONE_COST,
  INFER_OFFSET_SIGMA_M,
  INFER_PROG_SIGMA_M,
  INFER_PROG_TOL_FRAC,
  INFER_PROG_TOL_M,
  INFER_REANCHOR,
  INFER_RECENT_MS,
  INFER_RELEASE_MARGIN,
  INFER_STOP_BONUS,
  INFER_STALE_MS,
  INFER_STOP_TOL_M,
  INFER_TERM_CAP,
  MATCH_AHEAD_SLACK_M,
  MATCH_HEADING_MIN_SPEED_KMH,
  MATCH_MAX_SPEED_MPS,
  MATCH_MIN_AHEAD_M,
} from './params';

const DEG = Math.PI / 180;
const KEY_STRIDE = 1 << 20;

/** Tunable inference thresholds (defaults from params.ts); the replay overrides them to sweep. */
export interface InferParams {
  /** Infer trajetos for buses without one. */
  infer: boolean;
  /** Replace a feed trajeto that does not fit by a sibling that does. */
  repair: boolean;
  acceptMargin: number;
  acceptStreak: number;
  acceptTravelM: number;
  linePrior: number;
  nextPrior: number;
  noneCost: number;
  /**
   * Lines a bus with no feed line may be inferred onto; null = every line near it. Evaluation
   * only (scripts/eval/subset.ts): the app keeps every line as a candidate.
   */
  candidateLines: ReadonlySet<string> | null;
}

export const DEFAULT_INFER_PARAMS: InferParams = {
  infer: true,
  repair: true,
  acceptMargin: INFER_ACCEPT_MARGIN,
  acceptStreak: INFER_ACCEPT_STREAK,
  acceptTravelM: INFER_ACCEPT_TRAVEL_M,
  linePrior: INFER_LINE_PRIOR,
  nextPrior: INFER_NEXT_PRIOR,
  noneCost: INFER_NONE_COST,
  candidateLines: null,
};

/** Fix fields used by the scorer. */
interface Obs {
  lat: number;
  lng: number;
  headingDeg: number | null;
  speedKmh: number | null;
  progressPct: null;
  t: number;
}

interface Cand {
  traj: Trajeto;
  geom: Geom;
  score: number;
  /** Constant bonus from priors (not decayed). */
  prior: number;
  /** Along-shape position of the last matched fix, null before the first match. */
  distM: number | null;
  t: number;
  lat: number;
  lng: number;
  /** Matched point of the last matched fix. */
  mlat: number;
  mlng: number;
  misses: number;
  /** Forward travel since the last (re-)anchor. */
  travelM: number;
  /** Index of the last stop credited with a dwell bonus. */
  stopIdx: number;
  /** The last scored fix matched only outside the forward window (continuity broken). */
  reanchored: boolean;
}

/** What the engine remembers about a vehicle's last feed assignment. */
export interface LineMemory {
  lineId: string;
  trajetoId: string;
  /** ms epoch of the last fix with that assignment. */
  at: number;
  /** Share of the trajeto length reached at that fix (NaN when unmatched). */
  frac: number;
}

/** Per-vehicle inference state. */
export interface InferState {
  hist: Obs[];
  /** Last scored fix (evidence is gathered only after movement). */
  last: Obs | null;
  cands: Map<string, Cand>;
  /** Dropped trajeto id → scored-fix count until which it is not re-added. */
  banned: Map<string, number>;
  /** Scored fixes so far. */
  k: number;
  none: number;
  /** Feed trajeto id the state was built for ('' = free inference), and feed line restriction. */
  modeKey: string;
  leader: Cand | null;
  streak: number;
  accepted: Cand | null;
}

export function newInferState(): InferState {
  return {
    hist: [],
    last: null,
    cands: new Map(),
    banned: new Map(),
    k: 0,
    none: 0,
    modeKey: '\u0000',
    leader: null,
    streak: 0,
    accepted: null,
  };
}

function distM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const ky = EARTH_RADIUS_M * DEG;
  const dx = (bLng - aLng) * ky * Math.cos(aLat * DEG);
  const dy = (bLat - aLat) * ky;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Network-wide uniform grid: cell → indices of trajetos whose shape crosses the cell. Lazy. */
class TrajetoIndex {
  private cells: Map<number, Int32Array> | null = null;
  private lat0 = 0;
  private kx = 1;
  private ky = 1;
  private stamp: Int32Array;
  private stampId = 0;

  private readonly trajetos: Trajeto[];

  constructor(trajetos: Trajeto[]) {
    this.trajetos = trajetos;
    this.stamp = new Int32Array(trajetos.length);
  }

  private build(): Map<number, Int32Array> {
    let latSum = 0;
    let n = 0;
    for (const t of this.trajetos) {
      for (let i = 1; i < t.shape.length; i += 2) {
        latSum += t.shape[i]!;
        n++;
      }
    }
    this.lat0 = n > 0 ? latSum / n : 0;
    this.ky = EARTH_RADIUS_M * DEG;
    this.kx = this.ky * Math.cos(this.lat0 * DEG);
    const lists = new Map<number, number[]>();
    const C = INFER_INDEX_CELL_M;
    this.trajetos.forEach((t, ti) => {
      const sh = t.shape;
      for (let i = 0; i + 3 < sh.length; i += 2) {
        const ax = sh[i]! * this.kx;
        const ay = sh[i + 1]! * this.ky;
        const bx = sh[i + 2]! * this.kx;
        const by = sh[i + 3]! * this.ky;
        const cx0 = Math.floor(Math.min(ax, bx) / C);
        const cx1 = Math.floor(Math.max(ax, bx) / C);
        const cy0 = Math.floor(Math.min(ay, by) / C);
        const cy1 = Math.floor(Math.max(ay, by) / C);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cy = cy0; cy <= cy1; cy++) {
            const key = cx * KEY_STRIDE + cy;
            let l = lists.get(key);
            if (!l) lists.set(key, (l = []));
            if (l[l.length - 1] !== ti) l.push(ti);
          }
        }
      }
    });
    const cells = new Map<number, Int32Array>();
    for (const [k, l] of lists) cells.set(k, Int32Array.from(new Set(l)));
    return cells;
  }

  /** Trajetos with a shape segment in a grid cell within `radius` of the point. */
  near(lat: number, lng: number, radius: number, out: Trajeto[]): void {
    if (!this.cells) this.cells = this.build();
    out.length = 0;
    if (++this.stampId >= 0x7fffffff) {
      this.stamp.fill(0);
      this.stampId = 1;
    }
    const id = this.stampId;
    const x = lng * this.kx;
    const y = lat * this.ky;
    const C = INFER_INDEX_CELL_M;
    const cx0 = Math.floor((x - radius) / C);
    const cx1 = Math.floor((x + radius) / C);
    const cy0 = Math.floor((y - radius) / C);
    const cy1 = Math.floor((y + radius) / C);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const l: Int32Array | undefined = this.cells.get(cx * KEY_STRIDE + cy);
        if (!l) continue;
        for (let k = 0; k < l.length; k++) {
          const ti = l[k]!;
          if (this.stamp[ti] === id) continue;
          this.stamp[ti] = id;
          out.push(this.trajetos[ti]!);
        }
      }
    }
  }
}

/** Score one fix against a candidate (in place). Returns false when the fix did not match at all. */
function step(c: Cand, f: Obs, noneCost: number): boolean {
  c.score *= INFER_DECAY;
  c.reanchored = false;
  const g = c.geom;
  let m = null;
  let reanchor = false;
  if (c.distM !== null) {
    const dt = Math.max(0, (f.t - c.t) / 1000);
    const aheadM = Math.max(MATCH_MIN_AHEAD_M, dt * MATCH_MAX_SPEED_MPS + MATCH_AHEAD_SLACK_M);
    m = matchCore(g, f, { prevDistM: c.distM, aheadM, expectedDistM: null });
  }
  if (!m) {
    m = matchCore(g, f, { prevDistM: null, aheadM: 0, expectedDistM: null });
    reanchor = c.distM !== null && m !== null;
  }
  if (!m) {
    c.misses++;
    // Before its first match the bus was simply not on this trajeto yet (e.g. the previous
    // trip): that costs what the "no trajeto" hypothesis costs, not a miss.
    c.score -= c.distM === null ? noneCost : INFER_MISS;
    return false;
  }
  c.misses = 0;
  const z = m.offsetM / INFER_OFFSET_SIGMA_M;
  let s = -0.5 * Math.min(INFER_TERM_CAP, z * z);
  if (reanchor) {
    c.reanchored = true;
    s -= INFER_REANCHOR;
    c.travelM = 0;
    c.stopIdx = -1;
  } else if (c.distM !== null) {
    const len = c.traj.lengthM;
    const delta = m.restart ? len - c.distM + m.distM : m.distM - c.distM;
    const e = distM(c.lat, c.lng, f.lat, f.lng);
    const tol = INFER_PROG_TOL_M + INFER_PROG_TOL_FRAC * e;
    const r = Math.abs(delta - e) - tol;
    if (r > 0) {
      const zr = r / INFER_PROG_SIGMA_M;
      s -= 0.5 * Math.min(INFER_TERM_CAP, zr * zr);
    }
    c.travelM = m.restart ? Math.max(0, delta) : c.travelM + Math.max(0, delta);
    // Direction of the displacement versus the shape between the two matched points.
    if (e >= INFER_DIR_MIN_M && !m.restart) {
      const k = Math.cos(f.lat * DEG);
      const dx = (f.lng - c.lng) * k;
      const dy = f.lat - c.lat;
      const sx = (m.lng - c.mlng) * k;
      const sy = m.lat - c.mlat;
      const n = Math.sqrt((dx * dx + dy * dy) * (sx * sx + sy * sy));
      const cos = n > 0 ? (dx * sx + dy * sy) / n : -1;
      s -= (INFER_DIR_W * (1 - cos)) / 2;
    }
  }
  // The reported heading is often wrong upstream (seen 180° off while moving): weak weight.
  if (f.headingDeg !== null && f.speedKmh !== null && f.speedKmh >= MATCH_HEADING_MIN_SPEED_KMH) {
    s -= (INFER_HEADING_W * (1 - Math.cos((f.headingDeg - m.bearingDeg) * DEG))) / 2;
  }
  c.score += s;
  c.distM = m.distM;
  c.t = f.t;
  c.lat = f.lat;
  c.lng = f.lng;
  c.mlat = m.lat;
  c.mlng = m.lng;
  return true;
}

/** Dwell bonus: a stationary bus next to one of the candidate's stops (once per stop). */
function dwell(c: Cand): void {
  if (c.distM === null) return;
  const stops = c.traj.stops;
  let lo = 0;
  let hi = stops.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stops[mid]!.distM < c.distM - INFER_STOP_TOL_M) lo = mid + 1;
    else hi = mid;
  }
  if (lo < stops.length && stops[lo]!.distM <= c.distM + INFER_STOP_TOL_M && lo !== c.stopIdx) {
    c.stopIdx = lo;
    c.score += INFER_STOP_BONUS;
  }
}

export interface InferResult {
  trajeto: Trajeto | null;
  /** True when `trajeto` comes from inference (not the feed). */
  inferred: boolean;
}

/**
 * Infers the trajeto of buses the feed reports without one, and repairs a feed trajeto that does
 * not fit the bus while a sibling of the same line does. Candidates are scored over successive
 * fixes (lateral offset, forward progress consistent with the displacement, heading, dwell at
 * stops) plus priors (the line and trajeto the feed last gave this bus). A candidate is accepted
 * only after leading the runner-up and the "no trajeto" hypothesis by a margin on several
 * consecutive fixes, and released when another candidate overtakes it.
 */
export class Inferrer {
  private readonly index: TrajetoIndex;
  /**
   * line id → trajetos of every line with the same public number (operator variants such as
   * the two "A07" lines count as one line: siblings, priors).
   */
  private readonly lineTrajetos = new Map<string, Trajeto[]>();
  private readonly groupOf = new Map<string, string>();
  private readonly near: Trajeto[] = [];
  /** vehicle id → last feed assignment. Persisted with the model. */
  readonly memory = new Map<string, LineMemory>();
  params: InferParams = { ...DEFAULT_INFER_PARAMS };

  private readonly network: Network;

  constructor(network: Network) {
    this.network = network;
    this.index = new TrajetoIndex(network.trajetos);
    for (const t of network.trajetos) {
      const line = network.lineById.get(t.lineId);
      const group = line ? `n:${line.numero}` : `l:${t.lineId}`;
      this.groupOf.set(t.lineId, group);
      let l = this.lineTrajetos.get(group);
      if (!l) this.lineTrajetos.set(group, (l = []));
      l.push(t);
    }
  }

  /** Same public line (same line id, or lines sharing the public number). */
  sameLine(a: string, b: string): boolean {
    return a === b || (this.groupOf.get(a) ?? a) === (this.groupOf.get(b) ?? b);
  }

  /** Record the feed assignment of a fix (call after matching, with the matched distM or NaN). */
  remember(vehicleId: string, trajeto: Trajeto, at: number, distM: number): void {
    const m = this.memory.get(vehicleId);
    const frac = Number.isFinite(distM) ? distM / Math.max(1, trajeto.lengthM) : NaN;
    if (m) {
      if (m.trajetoId === trajeto.id && !Number.isFinite(frac)) {
        m.at = at;
        return;
      }
      m.lineId = trajeto.lineId;
      m.trajetoId = trajeto.id;
      m.at = at;
      m.frac = frac;
    } else {
      this.memory.set(vehicleId, { lineId: trajeto.lineId, trajetoId: trajeto.id, at, frac });
    }
  }

  private priorOf(vehicleId: string, t: Trajeto, feed: Trajeto | null, nowMs: number): number {
    if (feed) return t === feed ? INFER_FEED_PRIOR : 0;
    const mem = this.memory.get(vehicleId);
    if (!mem || !this.sameLine(mem.lineId, t.lineId)) return 0;
    // A line remembered from an earlier day (persisted table) counts half: buses change lines.
    let p =
      nowMs - mem.at <= INFER_LINE_PRIOR_FULL_MS
        ? this.params.linePrior
        : this.params.linePrior / 2;
    if (nowMs - mem.at <= INFER_RECENT_MS) {
      const finished = mem.frac >= INFER_FINISHED_FRAC;
      if (finished ? t.id !== mem.trajetoId : t.id === mem.trajetoId) p += this.params.nextPrior;
    }
    return p;
  }

  private addCand(
    st: InferState,
    vehicleId: string,
    t: Trajeto,
    feed: Trajeto | null,
    nowMs: number,
  ): Cand {
    const c: Cand = {
      traj: t,
      geom: getGeom(t),
      score: 0,
      prior: this.priorOf(vehicleId, t, feed, nowMs),
      distM: null,
      t: 0,
      lat: 0,
      lng: 0,
      mlat: 0,
      mlng: 0,
      misses: 0,
      travelM: 0,
      stopIdx: -1,
      reanchored: false,
    };
    // Backfill over the recent history so a late candidate is judged on the same window.
    for (const h of st.hist) step(c, h, this.params.noneCost);
    st.cands.set(t.id, c);
    return c;
  }

  /**
   * Update the inference with a new fix. `feed` is the feed's trajeto (null when absent);
   * `feedMatched` tells whether the engine could match the fix on it.
   */
  update(st: InferState, fix: VehicleFix, feed: Trajeto | null, feedMatched: boolean): InferResult {
    const p = this.params;
    if (feed ? !p.repair : !p.infer) return { trajeto: feed, inferred: false };
    const lineOnly =
      !feed && fix.lineId && this.groupOf.has(fix.lineId) ? this.groupOf.get(fix.lineId)! : null;
    const modeKey = feed ? `f:${feed.id}` : lineOnly ? `l:${lineOnly}` : '';
    if (modeKey !== st.modeKey) {
      st.modeKey = modeKey;
      st.cands.clear();
      st.banned.clear();
      // "No trajeto" judged on the same history window as the backfilled candidates.
      st.none = 0;
      for (let i = 0; i < st.hist.length; i++) st.none = st.none * INFER_DECAY - p.noneCost;
      st.leader = null;
      st.streak = 0;
      st.accepted = null;
    }
    const obs: Obs = {
      lat: fix.lat,
      lng: fix.lng,
      headingDeg: fix.headingDeg,
      speedKmh: fix.speedKmh,
      progressPct: null,
      t: fix.transmittedAt,
    };
    if (st.last && obs.t - st.last.t > INFER_STALE_MS) {
      // Long silence: the old evidence says nothing about the current trip.
      st.hist.length = 0;
      st.last = null;
      st.cands.clear();
      st.banned.clear();
      st.none = 0;
      st.leader = null;
      st.streak = 0;
      st.accepted = null;
    }
    const moved = !st.last || distM(st.last.lat, st.last.lng, obs.lat, obs.lng) >= INFER_MOVE_MIN_M;

    // Feed-assigned bus: siblings are scored only while the feed trajeto fails to match.
    if (feed && feedMatched && !st.accepted && st.cands.size === 0) {
      if (moved) this.pushHist(st, obs);
      return { trajeto: feed, inferred: false };
    }

    if (!moved) {
      if (st.last && (fix.speedKmh === null || fix.speedKmh === 0)) {
        for (const c of st.cands.values()) dwell(c);
      }
      return this.result(st, feed);
    }

    // Evidence from this fix for every live candidate.
    st.k++;
    st.none = st.none * INFER_DECAY - p.noneCost;
    for (const [id, c] of st.cands) {
      if (!step(c, obs, p.noneCost) && c.misses >= INFER_DROP_MISSES) st.cands.delete(id);
    }
    // New candidates near the fix, judged on the stored history plus this fix.
    let pool: readonly Trajeto[];
    if (feed) pool = this.lineTrajetos.get(this.groupOf.get(feed.lineId) ?? '') ?? [feed];
    else if (lineOnly) pool = this.lineTrajetos.get(lineOnly)!;
    else {
      this.index.near(obs.lat, obs.lng, INFER_CAND_RADIUS_M, this.near);
      pool = this.near;
    }
    const only = !feed && !lineOnly ? p.candidateLines : null;
    for (const t of pool) {
      if (st.cands.has(t.id)) continue;
      if (only && !only.has(t.lineId)) continue;
      const ban = st.banned.get(t.id);
      if (ban !== undefined) {
        if (ban > st.k) continue;
        st.banned.delete(t.id);
      }
      // Cheap test on this fix first; only a trajeto that fits it is scored on the history.
      const g = getGeom(t);
      const probe = matchCore(g, obs, { prevDistM: null, aheadM: 0, expectedDistM: null });
      if (!probe || probe.offsetM > INFER_CAND_RADIUS_M) continue;
      const c = this.addCand(st, fix.id, t, feed, obs.t);
      if (!step(c, obs, p.noneCost)) st.cands.delete(t.id);
    }
    this.pushHist(st, obs);

    // Rank.
    let best: Cand | null = null;
    let second = -Infinity;
    for (const c of st.cands.values()) {
      const e = c.score + c.prior;
      if (!best || e > best.score + best.prior) {
        if (best) second = Math.max(second, best.score + best.prior);
        best = c;
      } else if (e > second) second = e;
    }
    if (best) {
      const top = best.score + best.prior;
      for (const [id, c] of st.cands)
        if (c.score + c.prior < top - INFER_DROP_GAP) this.drop(st, id);
    }
    if (
      st.accepted &&
      (!st.cands.has(st.accepted.traj.id) || st.accepted.misses > 0 || st.accepted.reanchored)
    ) {
      st.accepted = null; // evidence turned against it
    }
    if (st.accepted && best !== st.accepted) {
      const acc = st.accepted.score + st.accepted.prior;
      if (best!.score + best!.prior - acc >= INFER_RELEASE_MARGIN) st.accepted = null;
    }
    if (!best) {
      st.leader = null;
      st.streak = 0;
      return this.result(st, feed);
    }
    const top = best.score + best.prior;
    const margin = Math.min(top - second, top - st.none);
    const ok = best.misses === 0 && margin >= p.acceptMargin && best.travelM >= p.acceptTravelM;
    if (ok && st.leader === best) st.streak++;
    else st.streak = ok ? 1 : 0;
    st.leader = best;
    if (!st.accepted && st.streak >= p.acceptStreak) st.accepted = best;
    return this.result(st, feed);
  }

  /**
   * Drop a candidate that fell far behind; it may come back only after INFER_BAN_FIXES scored
   * fixes, since an overlapping shape would otherwise be re-scored on the history every fix.
   */
  private drop(st: InferState, id: string): void {
    st.cands.delete(id);
    if (st.modeKey !== `f:${id}`) st.banned.set(id, st.k + INFER_BAN_FIXES);
  }

  private pushHist(st: InferState, obs: Obs): void {
    st.hist.push(obs);
    if (st.hist.length > INFER_HISTORY_N) st.hist.shift();
    st.last = obs;
  }

  private result(st: InferState, feed: Trajeto | null): InferResult {
    const a = st.accepted;
    if (a && a.traj !== feed) return { trajeto: a.traj, inferred: true };
    return { trajeto: feed, inferred: false };
  }

  /** JSON-friendly id → [lineId, trajetoId, at, frac] table. */
  exportMemory(nowMs: number): Record<string, [string, string, number, number | null]> {
    const out: Record<string, [string, string, number, number | null]> = {};
    for (const [id, m] of this.memory) {
      if (nowMs - m.at > INFER_MEMORY_MAX_AGE_MS) continue;
      out[id] = [
        m.lineId,
        m.trajetoId,
        Math.round(m.at),
        Number.isFinite(m.frac) ? Math.round(m.frac * 1000) / 1000 : null,
      ];
    }
    return out;
  }

  /** Merge a table from exportMemory(); newer entries win, unknown lines and malformed rows are skipped. */
  importMemory(raw: unknown): void {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return;
    for (const [id, row] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(row) || row.length < 3) continue;
      const [lineId, trajetoId, at, frac] = row as unknown[];
      if (typeof lineId !== 'string' || typeof trajetoId !== 'string') continue;
      if (typeof at !== 'number' || !Number.isFinite(at)) continue;
      if (!this.network.lineById.has(lineId)) continue;
      const cur = this.memory.get(id);
      if (cur && cur.at >= at) continue;
      this.memory.set(id, {
        lineId,
        trajetoId,
        at,
        frac: typeof frac === 'number' && Number.isFinite(frac) ? frac : NaN,
      });
    }
  }
}
