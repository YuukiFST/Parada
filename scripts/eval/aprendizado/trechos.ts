/**
 * Stop-to-stop segments of every trajeto and the road stretches they share.
 *
 * - Segment: trajeto + index of its first stop (`"200:14"`). It belongs to one line.
 * - Stretch (`trecho`): the same directed piece of road travelled by one or more segments, id
 *   `"<fromStopId>><toStopId>"`, so observations of several lines can pool. Segments join a stretch
 *   when their ends and their whole path stay within SAME_PATH_M of its reference segment. The
 *   reference is the first segment in a fixed order (stop pair, length, trajeto id), never a chain of
 *   neighbours, so a stretch cannot drift. A second path between the same two stops gets the
 *   suffix `~<length in decametres>`.
 */
import type { Network, Trajeto } from '../../../src/core/types';
import { haversineM } from '../../../src/core/geo';
import { getGeom, pointAt, type PointOnShape } from '../../../src/engine/geometry';
import { MATCH_MAX_OFFSET_M } from '../../../src/engine/params';

/** Two paths are the same road when they never part by more than this (see the docs: the knee). */
export const SAME_PATH_M = 25;
/** Below this length two stops project onto the same point: there is nothing to time. */
export const MIN_SEGMENT_M = 20;
const PATH_STEP_M = 20;

export interface Segment {
  id: string;
  trajeto: Trajeto;
  /** Index of the first stop in `trajeto.stops`. */
  index: number;
  fromStop: string;
  toStop: string;
  fromM: number;
  toM: number;
  lengthM: number;
  /** Null when the registered stops cannot be timed (`defect`). */
  stretch: Stretch | null;
  defect: 'sem-comprimento' | 'ponto-longe' | null;
}

export interface Stretch {
  id: string;
  reference: Segment;
  segments: Segment[];
  /** Public line numbers (variants of one number count once). */
  lines: Set<string>;
}

export interface SegmentIndex {
  segments: Segment[];
  /** Segments of a trajeto, indexed by first stop. */
  byTrajeto: Map<string, Segment[]>;
  stretches: Map<string, Stretch>;
}

type LatLng = Pick<PointOnShape, 'lat' | 'lng'>;

export function pointOn(trajeto: Trajeto, distM: number): PointOnShape {
  const p: PointOnShape = { distM: 0, lat: 0, lng: 0, bearingDeg: 0 };
  pointAt(getGeom(trajeto), distM, p);
  return p;
}

const metres = (a: LatLng, b: LatLng): number => haversineM(a.lat, a.lng, b.lat, b.lng);

/** Points every PATH_STEP_M (at least the two ends) along part of a shape. */
export function samplePath(trajeto: Trajeto, fromM: number, toM: number): PointOnShape[] {
  const n = Math.max(1, Math.ceil((toM - fromM) / PATH_STEP_M));
  return Array.from({ length: n + 1 }, (_, k) => pointOn(trajeto, fromM + ((toM - fromM) * k) / n));
}

/** Largest distance from a point of `a` to the polyline `b`. */
function farthestFrom(a: LatLng[], b: LatLng[]): number {
  const lat0 = b[0]!.lat;
  const ky = 111_195;
  const kx = ky * Math.cos((lat0 * Math.PI) / 180);
  let worst = 0;
  for (const p of a) {
    let best = Infinity;
    for (let i = 0; i + 1 < b.length; i++) {
      const ax = (b[i]!.lng - p.lng) * kx;
      const ay = (b[i]!.lat - p.lat) * ky;
      const dx = (b[i + 1]!.lng - b[i]!.lng) * kx;
      const dy = (b[i + 1]!.lat - b[i]!.lat) * ky;
      const l2 = dx * dx + dy * dy;
      const f = l2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(ax + f * dx, ay + f * dy));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

/** How far two paths part: the larger of their end distances and their Hausdorff distance. */
export function pathGapM(a: LatLng[], b: LatLng[]): number {
  return Math.max(
    metres(a[0]!, b[0]!),
    metres(a.at(-1)!, b.at(-1)!),
    farthestFrom(a, b),
    farthestFrom(b, a),
  );
}

export function buildSegments(net: Network): SegmentIndex {
  const segments: Segment[] = [];
  const byTrajeto = new Map<string, Segment[]>();
  for (const trajeto of net.trajetos) {
    const far = trajeto.stops.map((s) => {
      const stop = net.stopById.get(s.stopId);
      return !stop || metres(stop, pointOn(trajeto, s.distM)) > MATCH_MAX_OFFSET_M;
    });
    const own = trajeto.stops.slice(1).map((to, index): Segment => {
      const from = trajeto.stops[index]!;
      const lengthM = to.distM - from.distM;
      return {
        id: `${trajeto.id}:${index}`,
        trajeto,
        index,
        fromStop: from.stopId,
        toStop: to.stopId,
        fromM: from.distM,
        toM: to.distM,
        lengthM,
        stretch: null,
        defect:
          far[index] || far[index + 1]
            ? 'ponto-longe'
            : lengthM < MIN_SEGMENT_M
              ? 'sem-comprimento'
              : null,
      };
    });
    byTrajeto.set(trajeto.id, own);
    segments.push(...own);
  }
  return { segments, byTrajeto, stretches: groupStretches(net, segments) };
}

function groupStretches(net: Network, segments: Segment[]): Map<string, Stretch> {
  const pair = (s: Segment): string => `${s.fromStop}>${s.toStop}`;
  const order = segments
    .filter((s) => s.defect === null)
    .sort(
      (a, b) =>
        (pair(a) < pair(b) ? -1 : pair(a) > pair(b) ? 1 : 0) ||
        a.lengthM - b.lengthM ||
        Number(a.trajeto.id) - Number(b.trajeto.id) ||
        a.index - b.index,
    );
  const stretches = new Map<string, Stretch>();
  const paths = new Map<Stretch, PointOnShape[]>();
  const grid = new Map<string, Stretch[]>();
  const cell = (p: LatLng): [number, number] => [
    Math.floor(p.lat / 0.0005),
    Math.floor(p.lng / 0.0005),
  ];
  for (const seg of order) {
    const path = samplePath(seg.trajeto, seg.fromM, seg.toM);
    const [cy, cx] = cell(path[0]!);
    let best: Stretch | null = null;
    let bestGap = SAME_PATH_M;
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (const st of grid.get(`${y},${x}`) ?? []) {
          const ref = paths.get(st)!;
          if (metres(ref.at(-1)!, path.at(-1)!) > SAME_PATH_M) continue;
          const gap = pathGapM(path, ref);
          if (gap < bestGap || (gap === bestGap && !best)) {
            best = st;
            bestGap = gap;
          }
        }
      }
    }
    if (!best) {
      let id = pair(seg);
      if (stretches.has(id)) id += `~${Math.round(seg.lengthM / 10)}`;
      while (stretches.has(id)) id += "'";
      best = { id, reference: seg, segments: [], lines: new Set() };
      stretches.set(id, best);
      paths.set(best, path);
      const key = `${cy},${cx}`;
      const list = grid.get(key);
      if (list) list.push(best);
      else grid.set(key, [best]);
    }
    best.segments.push(seg);
    best.lines.add(net.lineById.get(seg.trajeto.lineId)?.numero ?? seg.trajeto.lineId);
    seg.stretch = best;
  }
  return stretches;
}

export interface SegmentStats {
  trajetos: number;
  segments: number;
  noLength: number;
  farStop: number;
  stretches: number;
  sharedStretches: number;
  km: number;
  sharedKm: number;
}

export function segmentStats(net: Network, index: SegmentIndex): SegmentStats {
  const sum = (l: Segment[]): number => l.reduce((a, s) => a + s.lengthM, 0) / 1000;
  const usable = index.segments.filter((s) => s.stretch);
  return {
    trajetos: net.trajetos.length,
    segments: index.segments.length,
    noLength: index.segments.filter((s) => s.defect === 'sem-comprimento').length,
    farStop: index.segments.filter((s) => s.defect === 'ponto-longe').length,
    stretches: index.stretches.size,
    sharedStretches: [...index.stretches.values()].filter((s) => s.lines.size > 1).length,
    km: sum(usable),
    sharedKm: sum(usable.filter((s) => s.stretch!.lines.size > 1)),
  };
}
