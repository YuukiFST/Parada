import type { Network, Sentido, Trajeto, VehicleFix } from '../core/types';
import type { DayType, DaySchedule, Schedules } from '../data/codec';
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
  INFER_MEM_ASSIGN_M,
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
  INFER_SERVICE_DAY_START_MS,
  INFER_STOP_BONUS,
  INFER_STALE_MS,
  INFER_STOP_TOL_M,
  INFER_TERM_CAP,
  INFER_CONT_TRAVEL_FRAC,
  INFER_MEM_TRAVEL_FRAC,
  INFER_HOLD_MISSES,
  INFER_JUMP_UNDO_MS,
  INFER_JUMP_UNDO_STRETCH,
  INFER_UNIQ_BONUS,
  INFER_DAY_LINE_PRIOR,
  INFER_QUIET_MIN_FIXES,
  INFER_QUIET_SHARE,
  INFER_QUIET_TAU_MS,
  INFER_UNIQ_CAP,
  INFER_UNIQ_OFFSET_M,
  INFER_PATIENT_MARGIN,
  INFER_PATIENT_TRAVEL_M,
  INFER_TT_DEP_BONUS,
  INFER_TT_DEP_EARLY_S,
  INFER_TT_DEP_LATE_S,
  INFER_TT_EARLY_FRAC,
  INFER_TT_EARLY_S,
  INFER_TT_LATE_FRAC,
  INFER_TT_LATE_S,
  INFER_TT_OFF,
  INFER_TT_START_M,
  TIMETABLE_UTC_OFFSET_MS,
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
  /** Patience: a smaller margin suffices after this much travel (0 margin disables). */
  patientMargin: number;
  patientTravelM: number;
  /** Labelled share of recent fixes under which the night rules apply (0: never, 1: always). */
  quietShare: number;
  /** Variants of one public line (same number and direction) do not compete for the margin. */
  variants: boolean;
  /** The line of a trip the inferrer accepted carries over to the next trip (st.recent). */
  carry: boolean;
  /** Unique-stretch evidence per fix and its cap (0 bonus disables). */
  uniqBonus: number;
  uniqCap: number;
  /** Fixes off its shape an accepted inference survives (INFER_HOLD_MISSES). */
  holdMisses: number;
  /** Share of acceptTravelM needed by the trip that follows an attributed one. */
  contTravelFrac: number;
  /** Share of acceptTravelM needed by the line this bus last reported (full line prior). */
  memTravelFrac: number;
  /** Day rules only: travel after which the same-day remembered line is accepted (Infinity: never). */
  memAssignM: number;
  /** Timetable penalty for a trajeto with no planned trip at this point now (0 disables). */
  ttOff: number;
  /** Timetable: how late (s, plus INFER_TT_LATE_FRAC of the planned time) a trip may run. */
  ttLateS: number;
  /** Timetable bonus for leaving the first stop at a planned departure (0 disables). */
  ttDepBonus: number;
  /**
   * Lines a bus with no feed line may be inferred onto; null = every line near it. Evaluation
   * only (scripts/eval/subset.ts): the app keeps every line as a candidate.
   */
  candidateLines: ReadonlySet<string> | null;
  /**
   * Metres a candidate followed since its last re-anchor, on its shape with no miss now, after
   * which the timetable no longer counts against it (0: never spare). The app leaves it off; the
   * collector is meant to turn it on.
   */
  ttSpareFollowedM: number;
  /**
   * By day, a bus with no line at all in the feed keeps hold (`holdMisses`) and carry over like
   * at night. Off in the app (it failed five precision limits: 2026-12-15); the collector may
   * turn it on.
   */
  dayHoldCarry: boolean;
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
  patientMargin: INFER_PATIENT_MARGIN,
  patientTravelM: INFER_PATIENT_TRAVEL_M,
  quietShare: INFER_QUIET_SHARE,
  variants: true,
  carry: true,
  uniqBonus: INFER_UNIQ_BONUS,
  uniqCap: INFER_UNIQ_CAP,
  holdMisses: INFER_HOLD_MISSES,
  contTravelFrac: INFER_CONT_TRAVEL_FRAC,
  memTravelFrac: INFER_MEM_TRAVEL_FRAC,
  memAssignM: INFER_MEM_ASSIGN_M,
  ttOff: INFER_TT_OFF,
  ttLateS: INFER_TT_LATE_S,
  ttDepBonus: INFER_TT_DEP_BONUS,
  ttSpareFollowedM: 0,
  dayHoldCarry: false,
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
  /** `travelM` as of the last fix the feed still labelled this bus (0 after a re-anchor). */
  labelledM: number;
  /** Index of the last stop credited with a dwell bonus. */
  stopIdx: number;
  /** The last scored fix matched only outside the forward window (continuity broken). */
  reanchored: boolean;
  /** `reanchored`, putting the bus back where it was before a recent forward jump along the shape. */
  undidJump: boolean;
  /** Before the last forward jump (progress far beyond the fix's own displacement): position, fix and time. */
  jumpFromM: number;
  jumpLat: number;
  jumpLng: number;
  jumpT: number;
  /** Timetable term of the last matched fix: 0, or −ttOff when no planned trip fits. */
  tt: number;
  /** Timetable verdict of the last matched fix: a planned trip could be here (null: unknown). */
  road: boolean | null;
  /** Departure bonus (fixed once the bus left the first stop). */
  dep: number;
  /** Last fix time seen within INFER_TT_START_M of the start (NaN: not seen, or judged). */
  startAt: number;
  /** Lateral offset of the last matched fix. */
  off: number;
  /**
   * Evidence from fixes on stretches only this candidate's line runs on: kept (not decayed)
   * while the candidate stays continuous, so it carries the line through shared streets.
   */
  uniq: number;
}

/** Ranking value of a candidate: decayed movement evidence plus priors and timetable terms. */
const ev = (c: Cand): number => c.score + c.prior + c.tt + c.dep + c.uniq;

/** What the engine remembers about a vehicle's last feed assignment. */
export interface LineMemory {
  lineId: string;
  trajetoId: string;
  /** ms epoch of the last fix with that assignment. */
  at: number;
  /** Share of the trajeto length reached at that fix (NaN when unmatched). */
  frac: number;
  /**
   * Metres the collector saw the bus travel on that line since the feed stopped reporting it
   * (/api/memoria). Not persisted: it only describes the copy just fetched.
   */
  followedM?: number;
  /** Direction of those metres; unset when the collector could not tell. */
  followedWay?: Sentido | undefined;
}

const serviceDay = (ms: number): number =>
  Math.floor((ms + TIMETABLE_UTC_OFFSET_MS - INFER_SERVICE_DAY_START_MS) / 86_400_000);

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
  /** The last trip the inferrer had accepted (kept through releases and silences). */
  recent: LineMemory | null;
  /** Night rules in force at the last update (priors are recomputed when it flips). */
  night: boolean;
  /** Time of the last fix the feed gave this bus a trajeto or line. */
  labelledT: number;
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
    recent: null,
    night: false,
    labelledT: -Infinity,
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
  c.undidJump = false;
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
  c.off = m.offsetM;
  if (reanchor) {
    c.reanchored = true;
    c.undidJump =
      c.jumpT > 0 &&
      f.t - c.jumpT <= INFER_JUMP_UNDO_MS &&
      m.distM < (c.distM ?? 0) &&
      m.distM >= c.jumpFromM &&
      m.distM - c.jumpFromM <=
        INFER_PROG_TOL_M + INFER_JUMP_UNDO_STRETCH * distM(c.jumpLat, c.jumpLng, f.lat, f.lng);
    c.jumpT = 0;
    c.uniq = 0;
    s -= INFER_REANCHOR;
    c.travelM = 0;
    c.labelledM = 0;
    c.stopIdx = -1;
  } else if (c.distM !== null) {
    const len = c.traj.lengthM;
    const delta = m.restart ? len - c.distM + m.distM : m.distM - c.distM;
    const e = distM(c.lat, c.lng, f.lat, f.lng);
    const tol = INFER_PROG_TOL_M + INFER_PROG_TOL_FRAC * e;
    const r = Math.abs(delta - e) - tol;
    if (r > 0) {
      if (delta > e) {
        c.jumpFromM = c.distM;
        c.jumpLat = c.lat;
        c.jumpLng = c.lng;
        c.jumpT = f.t;
      }
      const zr = r / INFER_PROG_SIGMA_M;
      s -= 0.5 * Math.min(INFER_TERM_CAP, zr * zr);
    }
    c.travelM = m.restart ? Math.max(0, delta) : c.travelM + Math.max(0, delta);
    // `labelledM` is an offset into `travelM`, which just restarted.
    if (m.restart) c.labelledM = 0;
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
  private readonly here = new Set<string>();
  /** vehicle id → last feed assignment. Persisted with the model. */
  readonly memory = new Map<string, LineMemory>();
  params: InferParams = { ...DEFAULT_INFER_PARAMS };
  /** Parameters of the fix being scored: `params` while the feed labels almost nobody, else
   * the day rules (dayParams). */
  private cur: InferParams = this.params;
  private dayCache: { from: InferParams; day: InferParams; unlabelled: InferParams } | null = null;
  /** Fleet labelling: decayed counts of fixes with and without a feed line, and their clock. */
  private fleetLabelled = 0;
  private fleetTotal = 0;
  private fleetT = -Infinity;

  /**
   * Count one fix toward the fleet's labelled share (call for every ingested fix). Each count
   * keeps exp(−Δt / INFER_QUIET_TAU_MS) of its weight.
   */
  observeFleet(fix: VehicleFix): void {
    const t = fix.transmittedAt;
    if (t > this.fleetT) {
      const k = Number.isFinite(this.fleetT)
        ? Math.exp(-(t - this.fleetT) / INFER_QUIET_TAU_MS)
        : 0;
      this.fleetLabelled *= k;
      this.fleetTotal *= k;
      this.fleetT = t;
    }
    this.fleetTotal += 1;
    if (fix.lineId) this.fleetLabelled += 1;
  }

  /**
   * The feed labels almost no bus (late at night it labels none): an unlabelled bus then says
   * nothing about being out of service, so the remembered line and the softer acceptance rules
   * apply. By day about half the fleet is labelled and the unlabelled half is often out of
   * service: the day rules keep the stricter behaviour.
   */
  quiet(): boolean {
    return (
      this.fleetTotal >= INFER_QUIET_MIN_FIXES &&
      this.fleetLabelled < this.params.quietShare * this.fleetTotal
    );
  }

  /**
   * `params` with the day rules (INFER_DAY_*). `unlabelled` (no line at all in the feed) adds hold
   * and carry over when `dayHoldCarry` is on.
   */
  private dayParams(unlabelled: boolean): InferParams {
    if (this.dayCache?.from !== this.params) {
      const day: InferParams = {
        ...this.params,
        linePrior: Math.min(this.params.linePrior, INFER_DAY_LINE_PRIOR),
        holdMisses: 0,
        patientMargin: Infinity,
        uniqBonus: 0,
        variants: false,
        carry: false,
      };
      this.dayCache = {
        from: this.params,
        day,
        unlabelled: this.params.dayHoldCarry
          ? { ...day, holdMisses: this.params.holdMisses, carry: this.params.carry }
          : day,
      };
    }
    return unlabelled ? this.dayCache.unlabelled : this.dayCache.day;
  }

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
        delete m.followedM;
        return;
      }
      m.lineId = trajeto.lineId;
      m.trajetoId = trajeto.id;
      m.at = at;
      m.frac = frac;
      delete m.followedM;
    } else {
      this.memory.set(vehicleId, { lineId: trajeto.lineId, trajetoId: trajeto.id, at, frac });
    }
  }

  private priorOf(
    vehicleId: string,
    t: Trajeto,
    feed: Trajeto | null,
    nowMs: number,
    st: InferState,
  ): number {
    if (feed) return t === feed ? INFER_FEED_PRIOR : 0;
    const r = this.cur.carry ? st.recent : null;
    const fromRecent =
      r && nowMs - r.at <= INFER_RECENT_MS && this.sameLine(r.lineId, t.lineId)
        ? this.cur.linePrior +
          ((r.frac >= INFER_FINISHED_FRAC ? t.id !== r.trajetoId : t.id === r.trajetoId)
            ? this.cur.nextPrior
            : 0)
        : 0;
    return Math.max(fromRecent, this.memoryPrior(vehicleId, t, nowMs));
  }

  /** Same public number and direction (operator variants of one line). */
  private variant(a: Trajeto, b: Trajeto): boolean {
    return a.sentido === b.sentido && this.sameLine(a.lineId, b.lineId);
  }

  /** The trip after the one the inferrer last accepted (same line, recent). */
  private continues(st: InferState, c: Cand): boolean {
    const r = this.cur.carry ? st.recent : null;
    return !!r && c.t - r.at <= INFER_RECENT_MS && this.sameLine(r.lineId, c.traj.lineId);
  }

  private memoryPrior(vehicleId: string, t: Trajeto, nowMs: number): number {
    const mem = this.memory.get(vehicleId);
    if (!mem || !this.sameLine(mem.lineId, t.lineId)) return 0;
    // A line remembered from an earlier day (persisted table) counts half: buses change lines.
    let p =
      nowMs - mem.at <= INFER_LINE_PRIOR_FULL_MS ? this.cur.linePrior : this.cur.linePrior / 2;
    if (nowMs - mem.at <= INFER_RECENT_MS) {
      const finished = mem.frac >= INFER_FINISHED_FRAC;
      if (finished ? t.id !== mem.trajetoId : t.id === mem.trajetoId) p += this.cur.nextPrior;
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
      prior: this.priorOf(vehicleId, t, feed, nowMs, st),
      distM: null,
      t: 0,
      lat: 0,
      lng: 0,
      mlat: 0,
      mlng: 0,
      misses: 0,
      travelM: 0,
      labelledM: 0,
      stopIdx: -1,
      reanchored: false,
      undidJump: false,
      jumpFromM: 0,
      jumpLat: 0,
      jumpLng: 0,
      jumpT: 0,
      tt: 0,
      road: null,
      dep: 0,
      startAt: NaN,
      off: Infinity,
      uniq: 0,
    };
    // Backfill over the recent history so a late candidate is judged on the same window.
    for (const h of st.hist) {
      if (step(c, h, this.cur.noneCost) && !feed) this.timetable(c, h.t);
      if (h.t <= st.labelledT) c.labelledM = c.travelM;
    }
    st.cands.set(t.id, c);
    return c;
  }

  /**
   * Update the inference with a new fix. `feed` is the feed's trajeto (null when absent);
   * `feedMatched` tells whether the engine could match the fix on it.
   */
  update(st: InferState, fix: VehicleFix, feed: Trajeto | null, feedMatched: boolean): InferResult {
    const night = this.quiet();
    this.cur = night ? this.params : this.dayParams(!feed && !fix.lineId);
    if (st.night !== night) {
      st.night = night;
      this.refreshPriors(st, fix.id);
    }
    const p = this.cur;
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
    if (modeKey) st.labelledT = obs.t;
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
      if (step(c, obs, p.noneCost)) {
        if (!feed) this.timetable(c, obs.t);
      } else if (c.misses >= (c === st.accepted && !feed ? p.holdMisses + 1 : INFER_DROP_MISSES))
        st.cands.delete(id);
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
    // Public lines with a shape near this fix (free inference only): one line alone = a stretch
    // only it runs on.
    const free = !feed && !lineOnly && p.uniqBonus > 0;
    const here = this.here;
    here.clear();
    if (free)
      for (const c of st.cands.values())
        if (c.misses === 0 && c.t === obs.t)
          here.add(this.groupOf.get(c.traj.lineId) ?? c.traj.lineId);
    for (const t of pool) {
      if (st.cands.has(t.id)) continue;
      if (only && !only.has(t.lineId)) continue;
      const ban = st.banned.get(t.id);
      if (ban !== undefined && ban <= st.k) st.banned.delete(t.id);
      const banned = ban !== undefined && ban > st.k;
      if (banned && !free) continue;
      // Cheap test on this fix first; only a trajeto that fits it is scored on the history.
      const g = getGeom(t);
      const probe = matchCore(g, obs, { prevDistM: null, aheadM: 0, expectedDistM: null });
      if (!probe || probe.offsetM > INFER_CAND_RADIUS_M) continue;
      if (free) here.add(this.groupOf.get(t.lineId) ?? t.lineId);
      if (banned) continue;
      const c = this.addCand(st, fix.id, t, feed, obs.t);
      if (!step(c, obs, p.noneCost)) st.cands.delete(t.id);
      else if (!feed) this.timetable(c, obs.t);
    }
    this.pushHist(st, obs);
    if (free && here.size === 1) {
      for (const c of st.cands.values())
        if (c.misses === 0 && c.t === obs.t && c.off <= INFER_UNIQ_OFFSET_M)
          c.uniq = Math.min(p.uniqCap, c.uniq + p.uniqBonus);
    }
    if (!feed && !lineOnly) this.forgetFollowed(st, fix.id, obs.t);
    if (!feed && p.ttSpareFollowedM > 0)
      for (const c of st.cands.values())
        if (c.misses === 0 && c.travelM >= p.ttSpareFollowedM) c.tt = 0;

    // Rank. Without a feed trajeto, the runner-up is the best candidate that is not a variant of
    // the leader (same public number and direction, as the two "409" lines): variants say the
    // same to a rider. Repairing a feed trajeto keeps the strict rules (hold and patience too).
    let best: Cand | null = null;
    for (const c of st.cands.values()) if (!best || ev(c) > ev(best)) best = c;
    let second = -Infinity;
    for (const c of st.cands.values())
      if (c !== best && (feed || !p.variants || !this.variant(c.traj, best!.traj)))
        second = Math.max(second, ev(c));
    // An accepted trajeto off its shape for a few fixes (detour) is held: not dropped, not
    // overtaken, never re-accepted while missing.
    const holding =
      !feed &&
      st.accepted !== null &&
      st.cands.has(st.accepted.traj.id) &&
      st.accepted.misses > 0 &&
      st.accepted.misses <= p.holdMisses &&
      !st.accepted.reanchored;
    if (best) {
      const top = ev(best);
      for (const [id, c] of st.cands)
        if (ev(c) < top - INFER_DROP_GAP && !(holding && c === st.accepted)) this.drop(st, id);
    }
    if (
      st.accepted &&
      !holding &&
      (!st.cands.has(st.accepted.traj.id) ||
        st.accepted.misses > 0 ||
        (st.accepted.reanchored && !(!feed && !lineOnly && !night && st.accepted.undidJump)))
    ) {
      this.release(st, fix.id, feed, obs.t); // evidence turned against it
    }
    if (st.accepted && !holding && best !== st.accepted) {
      if (ev(best!) - ev(st.accepted) >= INFER_RELEASE_MARGIN)
        this.release(st, fix.id, feed, obs.t);
    }
    if (holding) {
      st.leader = null;
      st.streak = 0;
      return this.result(st, feed);
    }
    if (!best) {
      st.leader = null;
      st.streak = 0;
      return this.result(st, feed);
    }
    if (!night && !feed && !lineOnly) {
      const mine = this.remembered(st, fix.id, obs.t);
      if (mine) {
        st.accepted = mine;
        st.leader = mine;
        st.streak = p.acceptStreak;
        return this.result(st, feed);
      }
    }
    const top = ev(best);
    const margin = Math.min(top - second, top - st.none);
    // Less travel for the trip after an attributed one, and for the line this bus last reported
    // (full prior: remembered today) when the timetable has a trip of it that could be here.
    const travel =
      p.acceptTravelM *
      (this.continues(st, best)
        ? p.contTravelFrac
        : best.prior >= p.linePrior && best.road === true
          ? p.memTravelFrac
          : 1);
    // A leader that kept a smaller margin over a long run is accepted too (patience).
    const ok =
      best.misses === 0 &&
      ((margin >= p.acceptMargin && best.travelM >= travel) ||
        (!feed && margin >= p.patientMargin && best.travelM >= p.patientTravelM));
    if (ok && st.leader === best) st.streak++;
    else st.streak = ok ? 1 : 0;
    st.leader = best;
    if (!st.accepted && st.streak >= p.acceptStreak) st.accepted = best;
    return this.result(st, feed);
  }

  /**
   * The collector counts metres followed without leaving the line, so a fix off all of its shapes
   * ends that count; kept, it would relabel the bus at its next crossing of the line.
   */
  private forgetFollowed(st: InferState, vehicleId: string, nowMs: number): void {
    const mem = this.memory.get(vehicleId);
    if (mem?.followedM === undefined) return;
    for (const c of st.cands.values())
      if (c.misses === 0 && c.t === nowMs && this.sameLine(mem.lineId, c.traj.lineId)) return;
    delete mem.followedM;
  }

  /**
   * The candidate of the line this bus reported in this service day, once the bus follows it: it
   * replaces no line or another one. Null while the accepted line already is the remembered one.
   */
  private remembered(st: InferState, vehicleId: string, nowMs: number): Cand | null {
    const mem = this.memory.get(vehicleId);
    if (!mem || serviceDay(mem.at) !== serviceDay(nowMs)) return null;
    if (st.accepted && this.sameLine(st.accepted.traj.lineId, mem.lineId)) return null;
    const needM = this.cur.memAssignM;
    const seen = (mem.followedM ?? 0) >= needM;
    let found: Cand | null = null;
    for (const c of st.cands.values()) {
      if (c.misses > 0 || c.reanchored || !this.sameLine(mem.lineId, c.traj.lineId)) continue;
      // A candidate matched on this fix is within MATCH_MAX_OFFSET_M of its shape.
      // The collector's metres vouch for their direction only; another one has to show movement.
      if (
        !(seen && c.traj.sentido === mem.followedWay) &&
        !(c.travelM - c.labelledM >= needM && ev(c) >= st.none)
      )
        continue;
      if (!found || ev(c) > ev(found)) found = c;
    }
    return found;
  }

  /**
   * Release the accepted trajeto. A well-established trip is remembered (`st.recent`): the same
   * line keeps the line prior and the trip that should follow needs less travel to be accepted.
   */
  private release(st: InferState, vehicleId: string, feed: Trajeto | null, nowMs: number): void {
    const a = st.accepted;
    st.accepted = null;
    if (!a || feed || a.distM === null || a.travelM < 2 * this.cur.acceptTravelM) return;
    st.recent = {
      lineId: a.traj.lineId,
      trajetoId: a.traj.id,
      at: nowMs,
      frac: a.distM / Math.max(1, a.traj.lengthM),
    };
    for (const c of st.cands.values()) c.prior = this.priorOf(vehicleId, c.traj, feed, nowMs, st);
  }

  // ── Timetable ─────────────────────────────────────────────────────────────────────────────
  private schedules: Map<string, Record<DayType, DaySchedule>> | null = null;
  /** trajeto id + day type → [shortest, longest] planned trip (s), for the search window. */
  private readonly durRange = new Map<string, [number, number]>();

  /** Planned departures (schedules.json); null removes the timetable evidence. */
  setTimetable(s: Schedules | null): void {
    this.schedules = s ? s.byTrajeto : null;
    this.durRange.clear();
  }

  /**
   * Timetable terms of a candidate after a matched fix at `tMs`: the departure bonus once the
   * bus leaves the first stop, and the penalty when no planned trip could be here now.
   */
  private timetable(c: Cand, tMs: number): void {
    const p = this.cur;
    if (!this.schedules || c.distM === null) return;
    if (c.distM <= INFER_TT_START_M) c.startAt = tMs;
    else if (Number.isFinite(c.startAt)) {
      if (p.ttDepBonus > 0 && this.departed(c.traj, c.startAt)) c.dep = p.ttDepBonus;
      c.startAt = NaN;
    }
    c.road = this.onRoad(c.traj, c.distM, tMs);
    c.tt = c.road === false && p.ttOff > 0 ? -p.ttOff : 0;
  }

  /** Local day index, seconds of the day and the day type, for each of today and yesterday. */
  private days(tMs: number): { sec: number; dt: DayType }[] {
    const local = tMs + TIMETABLE_UTC_OFFSET_MS;
    const idx = Math.floor(local / 86_400_000);
    const sec = (local - idx * 86_400_000) / 1000;
    // 1970-01-01 was a Thursday (4); 0 = Sunday.
    const dt = (i: number): DayType => {
      const wd = (((i + 4) % 7) + 7) % 7;
      return wd === 0 ? 'domingo' : wd === 6 ? 'sabado' : 'util';
    };
    return [
      { sec, dt: dt(idx) },
      { sec: sec + 86_400, dt: dt(idx - 1) }, // yesterday's trips running past midnight
    ];
  }

  private range(id: string, dt: DayType, day: DaySchedule): [number, number] {
    const k = `${id}|${dt}`;
    let r = this.durRange.get(k);
    if (!r) {
      let lo = Infinity;
      let hi = 0;
      for (const m of day.durMin) {
        if (m > 0) {
          lo = Math.min(lo, m * 60);
          hi = Math.max(hi, m * 60);
        }
      }
      r = hi > 0 ? [lo, hi] : [0, 0];
      this.durRange.set(k, r);
    }
    return r;
  }

  /** First index with depSecs[i] >= x. */
  private static lower(a: number[], x: number): number {
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (a[mid]! < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /**
   * Could a planned trip of `t` be at `distM` at `tMs`? null when the trajeto has no timetable
   * (no evidence either way).
   */
  onRoad(t: Trajeto, distM: number, tMs: number): boolean | null {
    const rec = this.schedules?.get(t.id);
    if (!rec) return null;
    const f = Math.min(1, Math.max(0, distM / Math.max(1, t.lengthM)));
    let any = false;
    for (const { sec, dt } of this.days(tMs)) {
      const day = rec[dt];
      if (!day || day.depSecs.length === 0) continue;
      any = true;
      const [dMin, dMax] = this.range(t.id, dt, day);
      const lateS = this.cur.ttLateS;
      const lo = sec - f * dMax * (1 + INFER_TT_LATE_FRAC) - lateS;
      const hi = sec - f * dMin * (1 - INFER_TT_EARLY_FRAC) + INFER_TT_EARLY_S;
      for (let i = Inferrer.lower(day.depSecs, lo); i < day.depSecs.length; i++) {
        const dep = day.depSecs[i]!;
        if (dep > hi) break;
        const planned = f * (day.durMin[i] ?? 0) * 60;
        const late = sec - dep - planned;
        if (
          late >= -(INFER_TT_EARLY_S + INFER_TT_EARLY_FRAC * planned) &&
          late <= lateS + INFER_TT_LATE_FRAC * planned
        )
          return true;
      }
    }
    return any ? false : null;
  }

  /** Did the bus leave the first stop of `t` at `tMs` within the tolerance of a departure? */
  private departed(t: Trajeto, tMs: number): boolean {
    const rec = this.schedules?.get(t.id);
    if (!rec) return false;
    for (const { sec, dt } of this.days(tMs)) {
      const deps = rec[dt]?.depSecs;
      if (!deps) continue;
      const i = Inferrer.lower(deps, sec - INFER_TT_DEP_LATE_S);
      if (i < deps.length && deps[i]! <= sec + INFER_TT_DEP_EARLY_S) return true;
    }
    return false;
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

  /**
   * Merge the proxy's last-reported-line table (`GET /api/memoria`, src/realtime/memoria.ts):
   * `{ t: epoch s, m: { vehicleId: [lineId, trajetoId | null, minutes before t, metres followed?,
   * their sentido?] } }`.
   * Newer entries win; unknown lines and malformed rows are skipped. A row's metres followed also
   * apply to a newer entry of the same line (ours has the exact time, the row's whole minutes).
   */
  importServerMemory(json: string): void {
    let o: { t?: unknown; m?: unknown };
    try {
      o = JSON.parse(json) as { t?: unknown; m?: unknown };
    } catch {
      return;
    }
    if (typeof o.t !== 'number' || typeof o.m !== 'object' || o.m === null) return;
    const rows: Record<string, [string, string, number, null]> = {};
    for (const [id, row] of Object.entries(o.m as Record<string, unknown>)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[2] !== 'number') continue;
      const trajetoId =
        typeof row[1] === 'string' && this.network.trajetoById.get(row[1])?.lineId === row[0]
          ? row[1]
          : '';
      rows[id] = [row[0], trajetoId, (o.t - row[2] * 60) * 1000, null];
    }
    this.importMemory(rows);
    for (const [id, row] of Object.entries(o.m as Record<string, unknown>)) {
      const mem = this.memory.get(id);
      if (!mem || !rows[id] || !this.sameLine(mem.lineId, rows[id][0])) continue;
      const followed = (row as unknown[])[3];
      if (typeof followed === 'number') mem.followedM = followed;
      else delete mem.followedM;
      // Only compared with a trajeto's sentido, so an unknown value matches none.
      mem.followedWay = (row as unknown[])[4] as Sentido | undefined;
    }
  }

  /** Recompute the priors of a vehicle's live candidates (after the memory changed). */
  refreshPriors(st: InferState, vehicleId: string): void {
    if (st.modeKey.startsWith('f:')) return;
    for (const c of st.cands.values()) c.prior = this.priorOf(vehicleId, c.traj, null, c.t, st);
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
