/**
 * Decoder for public/data/network.json and schedules.json, written by scripts/network.ts.
 * Keep the two in sync; the format is documented at the top of the builder.
 */
import { haversineM } from '../core/geo.ts';
import type { Line, Network, Sentido, Stop, Trajeto, TrajetoStop } from '../core/types';

export const FORMAT_VERSION = 1;
const QUANT = 1e5;
const SENTIDOS: readonly Sentido[] = ['ida', 'volta', 'unico'];

export interface FeedInfo {
  publisher: string;
  version: string;
  /** Feed validity, YYYYMMDD. */
  start: string;
  end: string;
  /** When the upstream server loaded the feed (ISO). */
  loadedAt: string;
  /** Upstream map bbox [west, south, east, north]; covers every stop and shape. */
  bbox: [number, number, number, number];
}

interface EncodedFeed {
  p: string;
  v: string;
  s: string;
  e: string;
  l: string;
  x: [number, number, number, number];
}

export interface EncodedNetwork {
  v: number;
  b: string;
  f: EncodedFeed;
  s: { i: string[]; n: string[]; c: number[] };
  l: [string, string, string][];
  t: [number, number, number, string, number, number[], number[]][];
  /** Optional, parallel to `t`: median planned trip minutes [util, sabado, domingo], 0 = none. */
  m?: number[][];
  /**
   * Optional, parallel to `t`: where the letreiro (`t[k][3]`) names the origin, the destination:
   * an offset n to row k + n, whose letreiro names it (`destinationFromLetreiro`), or the text.
   * 0 = the letreiro is the destination.
   */
  d?: (number | string)[];
}

/** Network plus build metadata that the contract does not carry. */
export interface DecodedNetwork extends Network {
  feed: FeedInfo;
  /** Scheduled trips per trajeto on the feed's reference day (upstream `trips`). */
  tripsByTrajeto: Map<string, number>;
  /**
   * Median planned trip minutes per trajeto and day type (absent day = no departure). Empty when
   * the file predates the table. Source of the engine's cold-start pace prior.
   */
  tripMinByTrajeto: Map<string, Partial<Record<DayType, number>>>;
  /**
   * The letreiro a bus shows, per trajeto whose `headsign` (its destination) differs from it: the
   * MTU names the origin on some lines ("Saída Jd. Gramado" on a 604 going to the Liceu). The feed
   * names a trajeto by its letreiro (`patternKey`, src/realtime/wire.ts).
   */
  letreiroByTrajeto: Map<string, string>;
}

function feedOf(f: EncodedFeed): FeedInfo {
  return { publisher: f.p, version: f.v, start: f.s, end: f.e, loadedAt: f.l, bbox: f.x };
}

/** Undo pairwise delta encoding and de-quantise into a flat [lng, lat, ...] array. */
function decodeCoords(enc: number[]): number[] {
  const out = new Array<number>(enc.length);
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < enc.length; i += 2) {
    x += enc[i]!;
    y += enc[i + 1]!;
    out[i] = x / QUANT;
    out[i + 1] = y / QUANT;
  }
  return out;
}

// Local equirectangular frame for projections; the network spans < 0.6°, error is negligible.
const DEG = Math.PI / 180;
const M_PER_DEG = 111_195.08;
const KX = Math.cos(-15.6 * DEG) * M_PER_DEG;
const KY = M_PER_DEG;

/** Max candidates per stop kept for the monotone assignment. */
const MAX_CANDIDATES = 8;
/** Candidates farther than best + this are ignored. */
const CANDIDATE_SLACK_M = 150;

interface Candidate {
  along: number;
  off: number;
}

/**
 * Distance along the shape for each stop, never decreasing along the stop list.
 * For each stop, the local minima of stop→segment distance are candidates; a small dynamic
 * programme picks the sequence (non-decreasing in `along`) with the least total offset. This is
 * a forward-only assignment that stays correct where the shape passes the same street twice.
 */
export function projectStops(
  shape: number[],
  cumM: number[],
  stopsLngLat: number[],
): { distM: number[]; offsetM: number[] } {
  const nv = shape.length / 2;
  const ns = stopsLngLat.length / 2;
  const nseg = nv - 1;
  const xs = new Float64Array(nv);
  const ys = new Float64Array(nv);
  for (let i = 0; i < nv; i++) {
    xs[i] = shape[2 * i]! * KX;
    ys[i] = shape[2 * i + 1]! * KY;
  }
  const segD = new Float64Array(nseg);
  const segT = new Float64Array(nseg);
  const cands: Candidate[][] = [];
  for (let k = 0; k < ns; k++) {
    const px = stopsLngLat[2 * k]! * KX;
    const py = stopsLngLat[2 * k + 1]! * KY;
    let best = Infinity;
    for (let i = 0; i < nseg; i++) {
      const ax = xs[i]!;
      const ay = ys[i]!;
      const dx = xs[i + 1]! - ax;
      const dy = ys[i + 1]! - ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const ex = ax + t * dx - px;
      const ey = ay + t * dy - py;
      const d = Math.sqrt(ex * ex + ey * ey);
      segD[i] = d;
      segT[i] = t;
      if (d < best) best = d;
    }
    const list: Candidate[] = [];
    const limit = best + CANDIDATE_SLACK_M;
    // Local minima of the stop→polyline distance along the polyline: a perpendicular foot strictly
    // inside a segment, or a vertex both neighbouring segments clamp to.
    for (let i = 0; i < nseg; i++) {
      const d = segD[i]!;
      if (d > limit) continue;
      const t = segT[i]!;
      const isMin =
        (t > 0 && t < 1) ||
        (t === 0 && (i === 0 || segT[i - 1]! === 1)) ||
        (t === 1 && i === nseg - 1);
      if (!isMin) continue;
      const along = cumM[i]! + t * (cumM[i + 1]! - cumM[i]!);
      list.push({ along, off: d });
    }
    if (list.length > MAX_CANDIDATES) {
      list.sort((a, b) => a.off - b.off);
      list.length = MAX_CANDIDATES;
      list.sort((a, b) => a.along - b.along);
    }
    cands.push(list);
  }

  // DP over candidates: cost = sum of offsets; order violations cost a large penalty
  // (the candidate is then clamped to the previous position).
  const PENALTY = 1e6;
  const cost: Float64Array[] = [];
  const from: Int32Array[] = [];
  const pos: Float64Array[] = [];
  for (let k = 0; k < ns; k++) {
    const list = cands[k]!;
    const c = new Float64Array(list.length);
    const f = new Int32Array(list.length);
    const p = new Float64Array(list.length);
    for (let j = 0; j < list.length; j++) {
      const cj = list[j]!;
      if (k === 0) {
        c[j] = cj.off;
        f[j] = -1;
        p[j] = cj.along;
        continue;
      }
      let bestC = Infinity;
      let bestI = 0;
      let bestP = cj.along;
      const prevC = cost[k - 1]!;
      const prevP = pos[k - 1]!;
      for (let i = 0; i < prevC.length; i++) {
        const ok = prevP[i]! <= cj.along;
        const cc = prevC[i]! + cj.off + (ok ? 0 : PENALTY);
        if (cc < bestC) {
          bestC = cc;
          bestI = i;
          bestP = ok ? cj.along : prevP[i]!;
        }
      }
      c[j] = bestC;
      f[j] = bestI;
      p[j] = bestP;
    }
    cost.push(c);
    from.push(f);
    pos.push(p);
  }
  const distM = new Array<number>(ns).fill(0);
  const offsetM = new Array<number>(ns).fill(0);
  if (ns > 0) {
    const last = cost[ns - 1]!;
    let j = 0;
    for (let i = 1; i < last.length; i++) if (last[i]! < last[j]!) j = i;
    for (let k = ns - 1; k >= 0; k--) {
      distM[k] = pos[k]![j]!;
      offsetM[k] = cands[k]![j]!.off;
      j = from[k]![j]!;
    }
  }
  const lengthM = cumM[cumM.length - 1] ?? 0;
  for (let k = 0; k < ns; k++) {
    const d = Math.min(Math.round(distM[k]! * 10) / 10, lengthM);
    distM[k] = Math.max(d, k > 0 ? distM[k - 1]! : 0);
  }
  return { distM, offsetM };
}

export function cumulativeM(shape: number[]): number[] {
  const n = shape.length / 2;
  const cum = new Array<number>(n);
  cum[0] = 0;
  for (let i = 1; i < n; i++) {
    cum[i] =
      cum[i - 1]! +
      haversineM(shape[2 * i - 1]!, shape[2 * i - 2]!, shape[2 * i + 1]!, shape[2 * i]!);
  }
  return cum;
}

/** "Saída " opening a letreiro that names where the bus starts ("Saída Jd. Gramado"). */
export const SAIDA_RE = /^sa[ií]da\s+(?:d[aeo]s?\s+)?/i;

/** The place a letreiro names, as a destination: "Saída Jd. Gramado" is "Jd. Gramado". */
export const destinationFromLetreiro = (letreiro: string): string => letreiro.replace(SAIDA_RE, '');

export function decodeNetwork(enc: EncodedNetwork): DecodedNetwork {
  if (enc.v !== FORMAT_VERSION)
    throw new Error(`network.json format ${enc.v}, expected ${FORMAT_VERSION}`);
  const coords = decodeCoords(enc.s.c);
  const stops: Stop[] = enc.s.i.map((id, i) => ({
    id,
    nome: enc.s.n[i]!,
    lng: coords[2 * i]!,
    lat: coords[2 * i + 1]!,
    trajetoIds: [],
  }));
  const lines: Line[] = enc.l.map(([id, numero, nome]) => ({ id, numero, nome, trajetoIds: [] }));
  const trajetos: Trajeto[] = [];
  const tripsByTrajeto = new Map<string, number>();
  const letreiroByTrajeto = new Map<string, string>();
  const tripMinByTrajeto = new Map<string, Partial<Record<DayType, number>>>();
  for (const [k, row] of (enc.m ?? []).entries()) {
    const pid = enc.t[k]?.[0];
    if (pid === undefined || !Array.isArray(row)) continue;
    const rec: Partial<Record<DayType, number>> = {};
    DAY_TYPES.forEach((dt, i) => {
      const v = row[i];
      if (typeof v === 'number' && v > 0) rec[dt] = v;
    });
    tripMinByTrajeto.set(String(pid), rec);
  }
  for (const [k, [pid, li, sc, letreiro, trips, stopDeltas, shapeEnc]] of enc.t.entries()) {
    const line = lines[li]!;
    const id = String(pid);
    const d = enc.d?.[k];
    const named = typeof d === 'number' && d !== 0 ? enc.t[k + d]?.[3] : undefined;
    const destination = typeof d === 'string' ? d : named && destinationFromLetreiro(named);
    if (destination) letreiroByTrajeto.set(id, letreiro);
    const headsign = destination || letreiro;
    const shape = decodeCoords(shapeEnc);
    const cumM = cumulativeM(shape);
    const lengthM = cumM[cumM.length - 1]!;
    const stopLL = new Array<number>(stopDeltas.length * 2);
    const idx = new Array<number>(stopDeltas.length);
    let si = 0;
    for (let k = 0; k < stopDeltas.length; k++) {
      si += stopDeltas[k]!;
      idx[k] = si;
      const s = stops[si]!;
      stopLL[2 * k] = s.lng;
      stopLL[2 * k + 1] = s.lat;
    }
    const { distM } = projectStops(shape, cumM, stopLL);
    const tstops: TrajetoStop[] = idx.map((i, k) => ({ stopId: stops[i]!.id, distM: distM[k]! }));
    for (const i of idx) {
      const ids = stops[i]!.trajetoIds;
      if (ids[ids.length - 1] !== id) ids.push(id);
    }
    line.trajetoIds.push(id);
    tripsByTrajeto.set(id, trips);
    trajetos.push({
      id,
      lineId: line.id,
      sentido: SENTIDOS[sc] ?? 'unico',
      headsign,
      shape,
      cumM,
      lengthM,
      stops: tstops,
    });
  }
  // A loop pattern can visit a stop twice; trajetoIds must still be unique.
  for (const s of stops) if (s.trajetoIds.length > 1) s.trajetoIds = [...new Set(s.trajetoIds)];
  return {
    builtAt: enc.b,
    feed: feedOf(enc.f),
    lines,
    stops,
    trajetos,
    lineById: new Map(lines.map((l) => [l.id, l])),
    stopById: new Map(stops.map((s) => [s.id, s])),
    trajetoById: new Map(trajetos.map((t) => [t.id, t])),
    tripsByTrajeto,
    tripMinByTrajeto,
    letreiroByTrajeto,
  };
}

// --- schedules --------------------------------------------------------------------------------

export const DAY_TYPES = ['util', 'sabado', 'domingo'] as const;
export type DayType = (typeof DAY_TYPES)[number];

export interface DaySchedule {
  /** Planned departures from the first stop, seconds after local midnight, ascending. */
  depSecs: number[];
  /** Planned trip duration in minutes, parallel to depSecs. */
  durMin: number[];
}

export interface Schedules {
  builtAt: string;
  feed: FeedInfo;
  /** The sample date (YYYYMMDD) each day type was taken from. Holidays are not modelled. */
  dates: Record<DayType, string>;
  /** Keyed by Trajeto.id. Trajetos with no departure on any sampled day are absent. */
  byTrajeto: Map<string, Record<DayType, DaySchedule>>;
}

export interface EncodedSchedules {
  v: number;
  b: string;
  f: EncodedFeed;
  d: Record<DayType, string>;
  t: Record<string, number[][]>;
}

export function decodeSchedules(enc: EncodedSchedules): Schedules {
  if (enc.v !== FORMAT_VERSION)
    throw new Error(`schedules.json format ${enc.v}, expected ${FORMAT_VERSION}`);
  const byTrajeto = new Map<string, Record<DayType, DaySchedule>>();
  for (const [id, row] of Object.entries(enc.t)) {
    const rec = {} as Record<DayType, DaySchedule>;
    DAY_TYPES.forEach((dt, i) => {
      const deltas = row[2 * i] ?? [];
      const depSecs = new Array<number>(deltas.length);
      let acc = 0;
      for (let k = 0; k < deltas.length; k++) depSecs[k] = acc += deltas[k]!;
      rec[dt] = { depSecs, durMin: row[2 * i + 1] ?? [] };
    });
    byTrajeto.set(id, rec);
  }
  const d = enc.d;
  return {
    builtAt: enc.b,
    feed: feedOf(enc.f),
    dates: {
      util: d.util.replace(/-/g, ''),
      sabado: d.sabado.replace(/-/g, ''),
      domingo: d.domingo.replace(/-/g, ''),
    },
    byTrajeto,
  };
}

/** Day type for a calendar date by weekday only (holidays are not in the data). */
export function dayTypeOf(date: Date, timeZone = 'America/Cuiaba'): DayType {
  const wd = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(date);
  return wd === 'Sun' ? 'domingo' : wd === 'Sat' ? 'sabado' : 'util';
}
