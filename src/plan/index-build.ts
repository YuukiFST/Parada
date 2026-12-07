/**
 * The router's precomputed view of the network: stops in a local metric frame with a grid,
 * trajetos as flat stop-position arrays, stop → position lists, walking transfers, and the
 * scratch arrays every query reuses (no allocation proportional to the network per query).
 */
import type { Network, Trajeto } from '../core/types';
import { offPathStops } from '../data/offPath';

const DEG = Math.PI / 180;
const M_PER_DEG = 111_195.08;
/** Local equirectangular frame centred on the metro area (the network spans < 0.6°). */
export const KX = Math.cos(-15.6 * DEG) * M_PER_DEG;
export const KY = M_PER_DEG;

/** Grid cell size; queries look up a square of cells around a point. */
const CELL_M = 250;
/** Rides allowed per trip: 1 + maxTransfers, at most 3 (2 transfers). */
export const MAX_RIDES = 3;

/**
 * Trajetos whose path is not the street the buses take (docs/limitacoes.md): 340 ida, 853 volta,
 * A16 ida, R01 volta and A07 volta. Our own ids, which `scripts/network.ts` keeps across builds.
 * Times on them are flagged `suspectTrajeto`; they are still offered. A trajeto is also suspect
 * when `SUSPECT_MIN_REPAIRED_GAPS` of its stop gaps had to be repaired (stops off the shape).
 */
export const KNOWN_SUSPECT_TRAJETOS: readonly string[] = ['0', '240', '169', '182', '196'];
export const SUSPECT_MIN_REPAIRED_GAPS = 3;

export interface PlanIndexOptions {
  /** Straight-line radius for walking transfers between stops. Default 250 m. */
  transferRadiusM?: number;
  suspectTrajetoIds?: readonly string[];
}

/** Per-query working arrays, sized once at build. Not reentrant: one query at a time. */
export interface PlanScratch {
  /** Generalized cost from each stop to the destination on foot, Infinity when out of reach. */
  egress: Float64Array;
  /** board[r][s]: best cost from standing at s using up to r+1 rides. */
  board: Float64Array[];
  /** Flat stop-position where that ride boards, and the doubled index where it alights. */
  boardPos: Int32Array[];
  boardAlight: Int32Array[];
  /**
   * Per flat stop-position: cost of boarding that trajeto there as the last ride (wait, ride, walk
   * to the destination), and the doubled index where it alights. Infinity when it does not get there.
   */
  finish: Float64Array;
  finishAlight: Int32Array;
  /** xfer[r][y]: best cost after alighting at y, transferring, then up to r+1 rides. */
  xfer: Float64Array[];
  /** The stop boarded after the transfer (y itself for a same-stop transfer). */
  xferTo: Int32Array[];
  /** Cumulative in-vehicle seconds at each flat stop-position, valid when rideStamp matches. */
  rideCum: Float64Array;
  /** Cumulative learned metres (learnedN times metres) at each flat stop-position. */
  learnCum: Float64Array;
  rideStamp: Int32Array;
  /** Per trajeto: 0 padrao, 1 tabela, 2 model available (basis decided per leg). */
  rideSource: Uint8Array;
  stamp: number;
}

export interface PlanIndex {
  network: Network;
  stopIds: string[];
  stopIdx: Map<string, number>;
  /** Local metres (x east, y north). */
  sx: Float64Array;
  sy: Float64Array;
  grid: {
    minX: number;
    minY: number;
    nx: number;
    ny: number;
    start: Int32Array;
    items: Int32Array;
  };
  trajetos: Trajeto[];
  trajIdx: Map<string, number>;
  /** Flat stop-positions: trajeto t owns [trajStart[t], trajStart[t+1]). */
  trajStart: Int32Array;
  /** Dense line number of each trajeto, below `lineCount`. */
  trajLine: Int32Array;
  lineCount: number;
  posStop: Int32Array;
  /**
   * `posStop` where a ride may start or end, -1 at a stop registered off the path
   * (src/data/offPath.ts): its place along the path is a guess, so no departure, ride or arrival
   * time there is true. The first stop stays: its times are the timetable's own.
   */
  rideStop: Int32Array;
  posTraj: Int32Array;
  posDistM: Float64Array;
  /**
   * Metres from the previous position used for in-vehicle time: the along-shape gap, or the
   * straight-line gap times 1.25 when the along gap is shorter than the stops are apart
   * (stops projected out of order; seen on the trajetos with bad shapes).
   */
  posGapM: Float64Array;
  /** 1 when the trajeto is a loop (first stop = last stop): rides may pass its terminal. */
  circular: Uint8Array;
  suspect: Uint8Array;
  /** Segments whose along-shape gap was replaced by the straight-line gap. */
  repairedGaps: number;
  /** Stop → flat positions where a ride may start (a stop can appear twice on a loop trajeto). */
  spStart: Int32Array;
  spPos: Int32Array;
  /** Walking transfers: stop → neighbours within the radius, straight metres. */
  trStart: Int32Array;
  trStop: Int32Array;
  trDistM: Float32Array;
  transferRadiusM: number;
  scratch: PlanScratch;
  buildMs: number;
  /** Bytes held in typed arrays (index and scratch). */
  bytes: number;
}

function stopDistM(sx: Float64Array, sy: Float64Array, a: number, b: number): number {
  return Math.hypot(sx[a]! - sx[b]!, sy[a]! - sy[b]!);
}

/** Calls `visit(stop, straightMetres)` for each stop within `radiusM` of the local point. */
export function forEachStopWithin(
  ix: Pick<PlanIndex, 'sx' | 'sy' | 'grid'>,
  x: number,
  y: number,
  radiusM: number,
  visit: (stop: number, distM: number) => void,
): void {
  const g = ix.grid;
  const c0 = Math.max(0, Math.floor((x - radiusM - g.minX) / CELL_M));
  const c1 = Math.min(g.nx - 1, Math.floor((x + radiusM - g.minX) / CELL_M));
  const r0 = Math.max(0, Math.floor((y - radiusM - g.minY) / CELL_M));
  const r1 = Math.min(g.ny - 1, Math.floor((y + radiusM - g.minY) / CELL_M));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const cell = r * g.nx + c;
      for (let k = g.start[cell]!; k < g.start[cell + 1]!; k++) {
        const s = g.items[k]!;
        const d = Math.hypot(ix.sx[s]! - x, ix.sy[s]! - y);
        if (d <= radiusM) visit(s, d);
      }
    }
  }
}

function buildGrid(sx: Float64Array, sy: Float64Array): PlanIndex['grid'] {
  const n = sx.length;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, sx[i]!);
    maxX = Math.max(maxX, sx[i]!);
    minY = Math.min(minY, sy[i]!);
    maxY = Math.max(maxY, sy[i]!);
  }
  if (n === 0) minX = minY = maxX = maxY = 0;
  const nx = Math.max(1, Math.floor((maxX - minX) / CELL_M) + 1);
  const ny = Math.max(1, Math.floor((maxY - minY) / CELL_M) + 1);
  const cellOf = new Int32Array(n);
  const start = new Int32Array(nx * ny + 1);
  for (let i = 0; i < n; i++) {
    const c = Math.floor((sx[i]! - minX) / CELL_M) + nx * Math.floor((sy[i]! - minY) / CELL_M);
    cellOf[i] = c;
    start[c + 1]!++;
  }
  for (let c = 0; c < nx * ny; c++) start[c + 1]! += start[c]!;
  const fill = start.slice(0, nx * ny);
  const items = new Int32Array(n);
  for (let i = 0; i < n; i++) items[fill[cellOf[i]!]!++] = i;
  return { minX, minY, nx, ny, start, items };
}

function newScratch(nStops: number, nPos: number, nTraj: number): PlanScratch {
  const f = () => new Float64Array(nStops);
  const i = () => new Int32Array(nStops);
  const rounds = Array.from({ length: MAX_RIDES }, (_, r) => r);
  return {
    egress: f(),
    board: rounds.map(f),
    boardPos: rounds.map(i),
    boardAlight: rounds.map(i),
    finish: new Float64Array(nPos),
    finishAlight: new Int32Array(nPos),
    xfer: rounds.slice(1).map(f),
    xferTo: rounds.slice(1).map(i),
    rideCum: new Float64Array(nPos),
    learnCum: new Float64Array(nPos),
    rideStamp: new Int32Array(nTraj),
    rideSource: new Uint8Array(nTraj),
    stamp: 0,
  };
}

function typedBytes(values: unknown[]): number {
  let total = 0;
  for (const v of values) {
    if (ArrayBuffer.isView(v)) total += v.byteLength;
    else if (Array.isArray(v)) total += typedBytes(v);
  }
  return total;
}

/** Build once per network (about 20 ms on a desktop); queries reuse it. */
export function buildPlanIndex(network: Network, options: PlanIndexOptions = {}): PlanIndex {
  const t0 = performance.now();
  const transferRadiusM = options.transferRadiusM ?? 250;
  const suspectIds = new Set(options.suspectTrajetoIds ?? KNOWN_SUSPECT_TRAJETOS);
  const nStops = network.stops.length;
  const stopIds = network.stops.map((s) => s.id);
  const stopIdx = new Map(stopIds.map((id, i) => [id, i]));
  const sx = new Float64Array(nStops);
  const sy = new Float64Array(nStops);
  network.stops.forEach((s, i) => {
    sx[i] = s.lng * KX;
    sy[i] = s.lat * KY;
  });
  const grid = buildGrid(sx, sy);

  const trajetos = network.trajetos;
  const nTraj = trajetos.length;
  const trajStart = new Int32Array(nTraj + 1);
  trajetos.forEach((t, k) => (trajStart[k + 1] = trajStart[k]! + t.stops.length));
  const nPos = trajStart[nTraj]!;
  const lineIdx = new Map<string, number>();
  for (const t of trajetos) if (!lineIdx.has(t.lineId)) lineIdx.set(t.lineId, lineIdx.size);
  const trajLine = Int32Array.from(trajetos, (t) => lineIdx.get(t.lineId)!);
  const posStop = new Int32Array(nPos);
  const rideStop = new Int32Array(nPos);
  const offPath = offPathStops(network);
  const posTraj = new Int32Array(nPos);
  const posDistM = new Float64Array(nPos);
  const posGapM = new Float64Array(nPos);
  const circular = new Uint8Array(nTraj);
  const suspect = new Uint8Array(nTraj);
  const spCount = new Int32Array(nStops + 1);
  let repairedGaps = 0;
  trajetos.forEach((t, k) => {
    let repairedHere = 0;
    const base = trajStart[k]!;
    t.stops.forEach((ts, j) => {
      const s = stopIdx.get(ts.stopId) ?? -1;
      posStop[base + j] = s;
      posTraj[base + j] = k;
      posDistM[base + j] = ts.distM;
      const ride = j > 0 && offPath.has(ts) ? -1 : s;
      rideStop[base + j] = ride;
      if (ride >= 0) spCount[ride + 1]!++;
      if (j === 0 || s < 0) return;
      const along = ts.distM - t.stops[j - 1]!.distM;
      const straight = stopDistM(sx, sy, s, posStop[base + j - 1]!);
      const repaired = along < 0.9 * straight - 30;
      if (repaired) repairedHere++;
      posGapM[base + j] = repaired ? straight * 1.25 : along;
    });
    const n = t.stops.length;
    const first = posStop[base]!;
    const last = posStop[base + n - 1]!;
    circular[k] = n >= 4 && (first === last || stopDistM(sx, sy, first, last) < 60) ? 1 : 0;
    repairedGaps += repairedHere;
    suspect[k] = suspectIds.has(t.id) || repairedHere >= SUSPECT_MIN_REPAIRED_GAPS ? 1 : 0;
  });
  for (let s = 0; s < nStops; s++) spCount[s + 1]! += spCount[s]!;
  const spStart = spCount;
  const spFill = spStart.slice(0, nStops);
  const spPos = new Int32Array(nPos);
  for (let p = 0; p < nPos; p++) {
    const s = rideStop[p]!;
    if (s >= 0) spPos[spFill[s]!++] = p;
  }

  const spatial = { sx, sy, grid };
  const trStart = new Int32Array(nStops + 1);
  const nbr: number[] = [];
  const nbrD: number[] = [];
  for (let s = 0; s < nStops; s++) {
    forEachStopWithin(spatial, sx[s]!, sy[s]!, transferRadiusM, (o, d) => {
      if (o === s) return;
      nbr.push(o);
      nbrD.push(d);
    });
    trStart[s + 1] = nbr.length;
  }
  const trStop = Int32Array.from(nbr);
  const trDistM = Float32Array.from(nbrD);
  const scratch = newScratch(nStops, nPos, nTraj);
  const arrays: unknown[] = [sx, sy, grid.start, grid.items, trajStart, posStop, posTraj];
  arrays.push(posDistM, posGapM, circular, suspect, spStart, spPos, trStart, trStop, trDistM);
  arrays.push(rideStop, trajLine, Object.values(scratch));
  return {
    network,
    stopIds,
    stopIdx,
    sx,
    sy,
    grid,
    trajetos,
    trajIdx: new Map(trajetos.map((t, k) => [t.id, k])),
    trajStart,
    trajLine,
    lineCount: lineIdx.size,
    posStop,
    rideStop,
    posTraj,
    posDistM,
    posGapM,
    circular,
    suspect,
    repairedGaps,
    spStart,
    spPos,
    trStart,
    trStop,
    trDistM,
    transferRadiusM,
    scratch,
    buildMs: performance.now() - t0,
    bytes: typedBytes(arrays),
  };
}

let lazy: { network: Network; index: PlanIndex } | null = null;

/** The index for `network`, built on first use and kept while the network object is the same. */
export function planIndexFor(network: Network): PlanIndex {
  if (lazy?.network !== network) lazy = { network, index: buildPlanIndex(network) };
  return lazy.index;
}
