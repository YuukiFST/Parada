import type { Line, Network, Stop, Trajeto, TrajetoStop } from '../../core/types';
import { EARTH_RADIUS_M, haversineM } from '../../core/geo';

const DEG = Math.PI / 180;
const ORIGIN_LAT = -15.6;
const ORIGIN_LNG = -56.1;
const M_PER_DEG_LAT = EARTH_RADIUS_M * DEG;
const M_PER_DEG_LNG = M_PER_DEG_LAT * Math.cos(ORIGIN_LAT * DEG);

/** Local metres (east, north) around Cuiabá → [lng, lat]. */
export function toLngLat(x: number, y: number): [number, number] {
  return [ORIGIN_LNG + x / M_PER_DEG_LNG, ORIGIN_LAT + y / M_PER_DEG_LAT];
}

export function offsetLatLng(
  lat: number,
  lng: number,
  eastM: number,
  northM: number,
): [number, number] {
  return [lat + northM / M_PER_DEG_LAT, lng + eastM / (M_PER_DEG_LAT * Math.cos(lat * DEG))];
}

/** Densify a metre polyline so vertices are at most `step` apart (real shapes are dense). */
function densify(pts: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

export interface SimShapeSpec {
  id: string;
  /** Polyline in local metres. */
  points: [number, number][];
}

/** The five canonical test shapes, each placed in its own area. */
export function canonicalShapes(): SimShapeSpec[] {
  const shift = (pts: [number, number][], dx: number, dy: number): [number, number][] =>
    pts.map(([x, y]) => [x + dx, y + dy]);
  const eight: [number, number][] = [];
  const a = 1400;
  const t0 = 0.4;
  for (let i = 0; i <= 240; i++) {
    const t = t0 + (2 * Math.PI * i) / 240;
    eight.push([a * Math.sin(t), a * Math.sin(t) * Math.cos(t)]);
  }
  return [
    {
      id: 'reta',
      points: shift(
        [
          [0, 0],
          [4000, 0],
        ],
        0,
        0,
      ),
    },
    {
      id: 'L',
      points: shift(
        [
          [0, 0],
          [2500, 0],
          [2500, 2200],
        ],
        0,
        3000,
      ),
    },
    {
      id: 'circular',
      points: shift(
        [
          [0, 0],
          [1600, 0],
          [1600, 1000],
          [0, 1000],
          [0, 0],
        ],
        6000,
        0,
      ),
    },
    {
      id: 'vai-volta',
      points: shift(
        [
          [0, 0],
          [3200, 0],
          [0, 0],
        ],
        0,
        -3000,
      ),
    },
    { id: 'oito', points: shift(eight, 9000, 4000) },
  ];
}

/** Build a Network from metre polylines, with a stop every ~`stopSpacingM`. */
export function buildSimNetwork(specs: SimShapeSpec[], stopSpacingM = 380): Network {
  const lines: Line[] = [];
  const stops: Stop[] = [];
  const trajetos: Trajeto[] = [];
  specs.forEach((spec, idx) => {
    const pts = densify(spec.points, 20);
    const shape: number[] = [];
    const cumM: number[] = [];
    let cum = 0;
    for (let i = 0; i < pts.length; i++) {
      const [lng, lat] = toLngLat(pts[i]![0], pts[i]![1]);
      if (i > 0) cum += haversineM(shape[shape.length - 1]!, shape[shape.length - 2]!, lat, lng);
      shape.push(lng, lat);
      cumM.push(cum);
    }
    const lineId = `line-${spec.id}`;
    const tStops: TrajetoStop[] = [];
    const tmp: Trajeto = {
      id: spec.id,
      lineId,
      sentido: 'unico',
      headsign: `Destino ${spec.id}`,
      shape,
      cumM,
      lengthM: cum,
      stops: tStops,
    };
    let k = 0;
    for (let d = 150; d < cum - 100; d += stopSpacingM) {
      const stopId = `${spec.id}-p${k++}`;
      const [lat, lng] = latLngAt(tmp, d);
      stops.push({ id: stopId, nome: `Ponto ${stopId}`, lat, lng, trajetoIds: [spec.id] });
      tStops.push({ stopId, distM: d });
    }
    trajetos.push(tmp);
    lines.push({
      id: lineId,
      numero: String(100 + idx),
      nome: `Linha ${spec.id}`,
      trajetoIds: [spec.id],
    });
  });
  return {
    builtAt: new Date(0).toISOString(),
    lines,
    stops,
    trajetos,
    lineById: new Map(lines.map((l) => [l.id, l])),
    stopById: new Map(stops.map((s) => [s.id, s])),
    trajetoById: new Map(trajetos.map((t) => [t.id, t])),
  };
}

/** Independent interpolation used as ground truth. Returns [lat, lng, bearing]. */
export function latLngAt(t: Trajeto, distM: number): [number, number, number] {
  const c = t.cumM;
  const n = c.length;
  const d = Math.min(Math.max(distM, 0), c[n - 1]!);
  // Largest i with c[i] <= d (bisection), capped at the last segment.
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (c[mid]! <= d) lo = mid;
    else hi = mid - 1;
  }
  const i = lo;
  // Skip zero-length segments for the bearing.
  let j = i;
  while (j < n - 2 && c[j + 1]! - c[j]! <= 0) j++;
  const len = c[i + 1]! - c[i]!;
  const f = len > 0 ? (d - c[i]!) / len : 0;
  const s = t.shape;
  const lng = s[2 * i]! + f * (s[2 * i + 2]! - s[2 * i]!);
  const lat = s[2 * i + 1]! + f * (s[2 * i + 3]! - s[2 * i + 1]!);
  const dx = (s[2 * j + 2]! - s[2 * j]!) * Math.cos(lat * DEG);
  const dy = s[2 * j + 3]! - s[2 * j + 1]!;
  const brg = (Math.atan2(dx, dy) / DEG + 360) % 360;
  return [lat, lng, brg];
}
