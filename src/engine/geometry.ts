import type { Trajeto } from '../core/types';
import { EARTH_RADIUS_M } from '../core/geo';
import { INDEX_CELL_M } from './params';

const DEG = Math.PI / 180;
const KEY_STRIDE = 1 << 20;

/**
 * Per-trajeto geometry: a local equirectangular projection (metres) of the shape, segment
 * bearings and a uniform-grid spatial index over segments. Built lazily, cached per Trajeto.
 */
export interface Geom {
  trajeto: Trajeto;
  /** Number of shape vertices. */
  n: number;
  lat0: number;
  lng0: number;
  /** Metres per degree of longitude / latitude at lat0. */
  kx: number;
  ky: number;
  xs: Float64Array;
  ys: Float64Array;
  /** Bearing of segment i (vertex i → i+1), degrees 0..360. */
  segBearing: Float64Array;
  /** Grid origin in projected metres. */
  ox: number;
  oy: number;
  /** cell key → segment indices touching that cell. */
  cells: Map<number, Int32Array>;
  /** Dedupe scratch for queries. */
  stamp: Int32Array;
  stampId: number;
}

const cache = new WeakMap<Trajeto, Geom>();

export function getGeom(trajeto: Trajeto): Geom {
  let g = cache.get(trajeto);
  if (!g) {
    g = buildGeom(trajeto);
    cache.set(trajeto, g);
  }
  return g;
}

function buildGeom(t: Trajeto): Geom {
  const n = Math.floor(t.shape.length / 2);
  let latSum = 0;
  let lngSum = 0;
  for (let i = 0; i < n; i++) {
    lngSum += t.shape[2 * i]!;
    latSum += t.shape[2 * i + 1]!;
  }
  const lat0 = n > 0 ? latSum / n : 0;
  const lng0 = n > 0 ? lngSum / n : 0;
  const ky = EARTH_RADIUS_M * DEG;
  const kx = ky * Math.cos(lat0 * DEG);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  let minX = Infinity;
  let minY = Infinity;
  for (let i = 0; i < n; i++) {
    const x = (t.shape[2 * i]! - lng0) * kx;
    const y = (t.shape[2 * i + 1]! - lat0) * ky;
    xs[i] = x;
    ys[i] = y;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
  }
  const segs = Math.max(0, n - 1);
  const segBearing = new Float64Array(segs);
  let last = 0;
  for (let i = 0; i < segs; i++) {
    const dx = xs[i + 1]! - xs[i]!;
    const dy = ys[i + 1]! - ys[i]!;
    if (dx !== 0 || dy !== 0) last = (Math.atan2(dx, dy) / DEG + 360) % 360;
    segBearing[i] = last;
  }
  // Leading zero-length segments inherit the first real bearing.
  for (let i = 0; i < segs; i++) {
    if (xs[i + 1] !== xs[i] || ys[i + 1] !== ys[i]) {
      for (let j = 0; j < i; j++) segBearing[j] = segBearing[i]!;
      break;
    }
  }

  const ox = minX - INDEX_CELL_M;
  const oy = minY - INDEX_CELL_M;
  const lists = new Map<number, number[]>();
  for (let i = 0; i < segs; i++) {
    const ax = xs[i]!;
    const ay = ys[i]!;
    const bx = xs[i + 1]!;
    const by = ys[i + 1]!;
    const cx0 = Math.floor((Math.min(ax, bx) - ox) / INDEX_CELL_M);
    const cx1 = Math.floor((Math.max(ax, bx) - ox) / INDEX_CELL_M);
    const cy0 = Math.floor((Math.min(ay, by) - oy) / INDEX_CELL_M);
    const cy1 = Math.floor((Math.max(ay, by) - oy) / INDEX_CELL_M);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = cx * KEY_STRIDE + cy;
        let l = lists.get(key);
        if (!l) {
          l = [];
          lists.set(key, l);
        }
        l.push(i);
      }
    }
  }
  const cells = new Map<number, Int32Array>();
  for (const [k, l] of lists) cells.set(k, Int32Array.from(l));

  return {
    trajeto: t,
    n,
    lat0,
    lng0,
    kx,
    ky,
    xs,
    ys,
    segBearing,
    ox,
    oy,
    cells,
    stamp: new Int32Array(segs),
    stampId: 0,
  };
}

/**
 * Visit every segment whose cell lies within `radius` of (x, y). Each segment is visited
 * once per query.
 */
export function forEachNearSegment(
  g: Geom,
  x: number,
  y: number,
  radius: number,
  visit: (seg: number) => void,
): void {
  g.stampId++;
  if (g.stampId >= 0x7fffffff) {
    g.stamp.fill(0);
    g.stampId = 1;
  }
  const id = g.stampId;
  const cx0 = Math.floor((x - radius - g.ox) / INDEX_CELL_M);
  const cx1 = Math.floor((x + radius - g.ox) / INDEX_CELL_M);
  const cy0 = Math.floor((y - radius - g.oy) / INDEX_CELL_M);
  const cy1 = Math.floor((y + radius - g.oy) / INDEX_CELL_M);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cy = cy0; cy <= cy1; cy++) {
      const l = g.cells.get(cx * KEY_STRIDE + cy);
      if (!l) continue;
      for (let k = 0; k < l.length; k++) {
        const s = l[k]!;
        if (g.stamp[s] === id) continue;
        g.stamp[s] = id;
        visit(s);
      }
    }
  }
}

export interface PointOnShape {
  distM: number;
  lat: number;
  lng: number;
  bearingDeg: number;
}

/** Index i of the segment containing distM (cumM[i] <= distM <= cumM[i+1]). */
export function segmentAt(t: Trajeto, distM: number): number {
  const cum = t.cumM;
  const last = cum.length - 2;
  if (last < 0) return 0;
  if (distM <= cum[0]!) return 0;
  if (distM >= cum[last]!) return last;
  let lo = 0;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid]! <= distM) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Write the point at `distM` along the shape into `out` (distM is clamped to the shape). */
export function pointAt(g: Geom, distM: number, out: PointOnShape): void {
  const t = g.trajeto;
  const shape = t.shape;
  if (g.n === 0) {
    out.distM = 0;
    out.lat = 0;
    out.lng = 0;
    out.bearingDeg = 0;
    return;
  }
  if (g.n === 1) {
    out.distM = 0;
    out.lng = shape[0]!;
    out.lat = shape[1]!;
    out.bearingDeg = 0;
    return;
  }
  const d = Math.min(Math.max(distM, 0), t.cumM[g.n - 1]!);
  const i = segmentAt(t, d);
  const c0 = t.cumM[i]!;
  const len = t.cumM[i + 1]! - c0;
  const f = len > 0 ? Math.min(1, Math.max(0, (d - c0) / len)) : 0;
  out.distM = d;
  out.lng = shape[2 * i]! + f * (shape[2 * i + 2]! - shape[2 * i]!);
  out.lat = shape[2 * i + 1]! + f * (shape[2 * i + 3]! - shape[2 * i + 1]!);
  out.bearingDeg = g.segBearing[i]!;
}

/** Distance (m) from a point to the shape, or null when no segment lies within `maxM`. */
export function lateralM(g: Geom, lat: number, lng: number, maxM: number): number | null {
  if (g.n < 2) return null;
  const x = (lng - g.lng0) * g.kx;
  const y = (lat - g.lat0) * g.ky;
  let best = Infinity;
  for (const r of [200, maxM]) {
    forEachNearSegment(g, x, y, r, (s) => {
      const ax = g.xs[s]!;
      const ay = g.ys[s]!;
      const dx = g.xs[s + 1]! - ax;
      const dy = g.ys[s + 1]! - ay;
      const l2 = dx * dx + dy * dy;
      const f = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(ax + f * dx - x, ay + f * dy - y));
    });
    if (best <= r) return best;
  }
  return best <= maxM ? best : null;
}
