/**
 * Times road stretches from buses without using their line.
 *
 * Every trajeto that passes by is tried as a path: the bus must stay within PATH_OFFSET_M of it, move
 * forward along it about as far as it moved on the ground, and not head against it. The trajetos
 * that survive say which road the bus drove, not which line it runs. A stretch is emitted only when
 * every surviving path contains it and covers the same distance between the fixes around it: then
 * its two stops are the bus's own whatever its line is, and no path took another street.
 */
import type { Network, Trajeto } from '../../../src/core/types';
import { haversineM } from '../../../src/core/geo';
import { headingAgainst } from '../../../src/engine/direction';
import { getGeom } from '../../../src/engine/geometry';
import { matchCore } from '../../../src/engine/match';
import { MATCH_BACK_TOL_M, STALE_AFTER_S } from '../../../src/engine/params';
import type { TrackPoint } from './rastro';
import {
  MAX_GAP_S,
  MAX_MPS,
  PATH_MIN_FIXES,
  PATH_MIN_TRAVEL_M,
  PATH_OFFSET_M,
  RIVAL_MIN_FIXES,
  RIVAL_MIN_TRAVEL_M,
  STILL_M,
  inGarage,
} from './regras';
import { crossingsOf, type Crossing, type Run } from './travessias';
import { samplePath, type SegmentIndex, type Stretch } from './trechos';

const CELL_DEG = 0.001;
const cellKey = (lat: number, lng: number): string =>
  `${Math.floor(lat / CELL_DEG)},${Math.floor(lng / CELL_DEG)}`;

interface PathAt {
  run: Run;
  d: number;
}

export class RoadMatcher {
  private readonly index: SegmentIndex;
  private readonly cells = new Map<string, Set<Trajeto>>();

  constructor(net: Network, index: SegmentIndex) {
    this.index = index;
    for (const t of net.trajetos) {
      for (const p of samplePath(t, 0, t.lengthM)) {
        for (const y of [-CELL_DEG / 2, CELL_DEG / 2]) {
          for (const x of [-CELL_DEG / 2, CELL_DEG / 2]) {
            const key = cellKey(p.lat + y, p.lng + x);
            const set = this.cells.get(key);
            if (set) set.add(t);
            else this.cells.set(key, new Set([t]));
          }
        }
      }
    }
  }

  /** Stretches driven in `track`, each once, through any of the paths that contain it. */
  crossings(track: TrackPoint[]): Crossing[] {
    const runs = this.pathsOf(track);
    const pathsAt = new Map<TrackPoint, Map<Trajeto, PathAt>>();
    for (const run of runs) {
      for (const { p, d } of run.points) {
        const at = pathsAt.get(p);
        if (at) at.set(run.trajeto, { run, d });
        else pathsAt.set(p, new Map([[run.trajeto, { run, d }]]));
      }
    }
    const found = new Map<Stretch, Crossing[]>();
    for (const run of runs) {
      if (run.points.length < PATH_MIN_FIXES || travelOf(run) < PATH_MIN_TRAVEL_M) continue;
      for (const c of crossingsOf(run, this.index.byTrajeto.get(run.trajeto.id) ?? [])) {
        const stretch = c.segment.stretch!;
        if (c.rule !== null || !everyPathHas(stretch, run, c, pathsAt)) continue;
        const same = found.get(stretch) ?? [];
        if (same.some((o) => o.enter < c.exit && c.enter < o.exit)) continue;
        same.push(c);
        found.set(stretch, same);
      }
    }
    return [...found.values()].flat().sort((a, b) => a.enter - b.enter);
  }

  private pathsOf(track: TrackPoint[]): Run[] {
    const done: Run[] = [];
    let open = new Map<Trajeto, Run>();
    const finish = (run: Run): void => {
      if (run.points.length >= RIVAL_MIN_FIXES && travelOf(run) >= RIVAL_MIN_TRAVEL_M)
        done.push(run);
    };
    let before: TrackPoint | null = null;
    for (const p of track) {
      const usable = p.ageS <= STALE_AFTER_S && !p.held && !inGarage(p.fix.lat, p.fix.lng);
      const next = new Map<Trajeto, Run>();
      if (usable) {
        for (const trajeto of this.cells.get(cellKey(p.fix.lat, p.fix.lng)) ?? []) {
          const run = open.get(trajeto);
          const d = run && before ? advance(run, before, p) : null;
          if (run && d !== null) {
            run.points.push({ p, d });
            run.steps.push({ rules: new Set(), off: [] });
            next.set(trajeto, run);
            continue;
          }
          const m = matchCore(getGeom(trajeto), p.fix, {
            prevDistM: null,
            aheadM: 0,
            expectedDistM: null,
          });
          if (!m || m.offsetM > PATH_OFFSET_M || headingAgainst(p.fix, m.bearingDeg)) continue;
          next.set(trajeto, { trajeto, points: [{ p, d: m.distM }], steps: [] });
        }
      }
      for (const [trajeto, run] of open) if (next.get(trajeto) !== run) finish(run);
      open = next;
      before = p;
    }
    for (const run of open.values()) finish(run);
    return done;
  }
}

const travelOf = (run: Run): number => run.points.at(-1)!.d - run.points[0]!.d;

/** Distance along the run's trajeto at fix `p`, or null when the bus did not follow it there. */
function advance(run: Run, before: TrackPoint, p: TrackPoint): number | null {
  const dt = p.t - before.t;
  const moved = haversineM(before.fix.lat, before.fix.lng, p.fix.lat, p.fix.lng);
  if (moved > MAX_MPS * dt || (dt > MAX_GAP_S && moved > STILL_M)) return null;
  const last = run.points.at(-1)!.d;
  const m = matchCore(getGeom(run.trajeto), p.fix, {
    prevDistM: last,
    aheadM: moved * 1.5 + 50,
    expectedDistM: last + moved,
  });
  if (!m || m.restart || m.offsetM > PATH_OFFSET_M) return null;
  if (headingAgainst(p.fix, m.bearingDeg)) return null;
  if (m.distM - last < moved - MATCH_BACK_TOL_M * 2) return null;
  return Math.max(last, m.distM);
}

/**
 * Every path alive from the fix before the crossing to the fix after it contains the stretch and
 * covers the same distance.
 */
function everyPathHas(
  stretch: Stretch,
  run: Run,
  c: Crossing,
  pathsAt: ReadonlyMap<TrackPoint, ReadonlyMap<Trajeto, PathAt>>,
): boolean {
  const a = run.points.findLast((x) => x.p.t <= c.enter);
  const b = run.points.find((x) => x.p.t >= c.exit);
  if (!a || !b) return false;
  const length = b.d - a.d;
  const after = pathsAt.get(b.p)!;
  for (const [trajeto, from] of pathsAt.get(a.p)!) {
    const to = after.get(trajeto);
    if (to?.run !== from.run) continue;
    if (!stretch.segments.some((s) => s.trajeto === trajeto)) return false;
    if (Math.abs(to.d - from.d - length) > Math.max(MATCH_BACK_TOL_M, length / 10)) return false;
  }
  return true;
}
