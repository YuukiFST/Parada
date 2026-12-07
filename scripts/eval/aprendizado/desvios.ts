/**
 * Buses that leave their trajeto and come back, and the places where several in a row do it.
 *
 * The stretch a deviation spans runs from the last fix on the trajeto to the first one back on it,
 * so it always contains the real detour; what several buses have in common narrows it down.
 */
import type { Network, Trajeto } from '../../../src/core/types';
import { haversineM } from '../../../src/core/geo';
import { MATCH_MAX_OFFSET_M } from '../../../src/engine/params';
import type { TrackPoint } from './rastro';
import { EVENT_MIN_BUSES, EVENT_PATH_M, EVENT_WINDOW_S, STILL_M, inGarage } from './regras';
import { passageAt, zoneOf, type Crossing, type Run } from './travessias';
import type { SegmentIndex } from './trechos';

export type DeviationReason = 'garagem' | 'gps' | 'rotulo' | 'desconhecido';

export interface Deviation {
  run: Run;
  vehicle: string;
  trajeto: Trajeto;
  leftM: number;
  backM: number;
  leftAt: number;
  backAt: number;
  /** Last fix on the trajeto, the fixes off it, first fix back on it. */
  path: TrackPoint[];
  maxOffsetM: number;
  reason: DeviationReason;
}

/**
 * - `desvio`: the line used its trajeto earlier in the recording and nobody was seen on the skipped
 *   road meanwhile.
 * - `via-aberta`: another bus drove the skipped road meanwhile, so it was not closed.
 * - `desde-o-inicio`: no bus of the line was ever seen on that part of the trajeto before: a detour
 *   older than the recording, or a registered trajeto that does not follow the street.
 */
export type EventReading = 'desvio' | 'via-aberta' | 'desde-o-inicio';

export interface DetourEvent {
  trajeto: Trajeto;
  fromStop: number;
  toStop: number;
  deviations: Deviation[];
  /** Seconds from the stop before to the stop after, per deviation (null when not timed). */
  seconds: (number | null)[];
  normalBefore: number;
  normalAfter: number;
  /** Other lines, and passes of buses without a line, seen on the skipped road meanwhile. */
  otherLines: string[];
  noLinePasses: number;
  reading: EventReading;
}

export function deviationsOf(runs: Run[]): Deviation[] {
  return runs.flatMap((run) =>
    run.steps.flatMap((step, k): Deviation[] => {
      if (step.off.length === 0) return [];
      const a = run.points[k]!;
      const b = run.points[k + 1]!;
      return [
        {
          run,
          vehicle: a.p.fix.prefixo,
          trajeto: run.trajeto,
          leftM: a.d,
          backM: b.d,
          leftAt: a.p.t,
          backAt: b.p.t,
          path: [a.p, ...step.off, b.p],
          maxOffsetM: Math.max(...step.off.map((o) => o.offsetM ?? Infinity)),
          reason: guessReason(run, k),
        },
      ];
    }),
  );
}

function guessReason(run: Run, k: number): DeviationReason {
  const off = run.steps[k]!.off;
  if (off.some((o) => inGarage(o.fix.lat, o.fix.lng))) return 'garagem';
  const a = run.points[k]!.p;
  const b = run.points[k + 1]!.p;
  if (off.length === 1) {
    const marginal = (off[0]!.offsetM ?? Infinity) <= MATCH_MAX_OFFSET_M + 20;
    if (off[0]!.held || marginal || metres(a, b) <= STILL_M) return 'gps';
  }
  const offFixes = run.steps.reduce((n, s) => n + s.off.length, 0);
  return offFixes > run.points.length ? 'rotulo' : 'desconhecido';
}

const metres = (a: TrackPoint, b: TrackPoint): number =>
  haversineM(a.fix.lat, a.fix.lng, b.fix.lat, b.fix.lng);

function distanceToPath(p: TrackPoint, path: TrackPoint[]): number {
  const ky = 111_195;
  const kx = ky * Math.cos((p.fix.lat * Math.PI) / 180);
  let best = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!.fix;
    const b = path[i + 1]!.fix;
    const ax = (a.lng - p.fix.lng) * kx;
    const ay = (a.lat - p.fix.lat) * ky;
    const dx = (b.lng - a.lng) * kx;
    const dy = (b.lat - a.lat) * ky;
    const l2 = dx * dx + dy * dy;
    const f = l2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + f * dx, ay + f * dy));
  }
  return best;
}

/** Both left the same part of the trajeto and drove the same streets. */
function sameDetour(a: Deviation, b: Deviation): boolean {
  if (Math.min(a.backM, b.backM) <= Math.max(a.leftM, b.leftM)) return false;
  const near = (x: Deviation, y: Deviation): boolean =>
    x.path.slice(1, -1).every((p) => distanceToPath(p, y.path) <= EVENT_PATH_M);
  return near(a, b) && near(b, a);
}

/**
 * Times a bus was certainly on the trajeto between leftM and backM: a fix in the middle half of it.
 * A bus that crossed it between two fixes proves nothing either way.
 */
function normalPasses(runs: Run[], leftM: number, backM: number): number[] {
  const margin = (backM - leftM) / 4;
  return runs.flatMap((run) => {
    const inside = run.points.find((x) => x.d > leftM + margin && x.d < backM - margin);
    return inside ? [inside.p.t] : [];
  });
}

function groupDeviations(list: Deviation[], runs: Run[]): Deviation[][] {
  const open: Deviation[][] = [];
  const groups: Deviation[][] = [];
  for (const dev of [...list].sort((a, b) => a.leftAt - b.leftAt)) {
    const group = open.find((g) => {
      const last = g.at(-1)!;
      if (dev.leftAt - last.backAt > EVENT_WINDOW_S || !g.every((x) => sameDetour(x, dev)))
        return false;
      const leftM = Math.max(...g.map((x) => x.leftM), dev.leftM);
      const backM = Math.min(...g.map((x) => x.backM), dev.backM);
      if (backM <= leftM) return false;
      return !normalPasses(runs, leftM, backM).some((t) => t > last.backAt && t < dev.leftAt);
    });
    if (group) group.push(dev);
    else {
      const started = [dev];
      open.push(started);
      groups.push(started);
    }
  }
  return groups;
}

export function detourEvents(
  net: Network,
  index: SegmentIndex,
  runs: Run[],
  crossings: Crossing[],
  noLine: Crossing[],
): DetourEvent[] {
  const numberOf = (t: Trajeto): string => net.lineById.get(t.lineId)?.numero ?? t.lineId;
  const runsBy = Map.groupBy(runs, (r) => r.trajeto);
  const events: DetourEvent[] = [];
  for (const [trajeto, own] of runsBy) {
    const usable = deviationsOf(own).filter((d) => d.reason !== 'garagem' && d.backM > d.leftM);
    for (const group of groupDeviations(usable, own)) {
      if (new Set(group.map((d) => d.vehicle)).size < EVENT_MIN_BUSES) continue;
      const leftM = Math.max(...group.map((d) => d.leftM));
      const backM = Math.min(...group.map((d) => d.backM));
      const fromStop = Math.max(
        0,
        trajeto.stops.findLastIndex((s) => s.distM <= leftM),
      );
      const after = trajeto.stops.findIndex((s) => s.distM >= backM);
      const toStop = after < 0 ? trajeto.stops.length - 1 : after;
      const first = group[0]!.leftAt;
      const last = group.at(-1)!.backAt;
      const normal = normalPasses(own, leftM, backM);
      const skipped = new Set(
        (index.byTrajeto.get(trajeto.id) ?? [])
          .slice(fromStop, toStop)
          .flatMap((s) => (s.stretch ? [s.stretch] : [])),
      );
      const others = crossings.filter(
        (c) =>
          c.rule === null &&
          c.seenInside &&
          skipped.has(c.segment.stretch!) &&
          numberOf(c.segment.trajeto) !== numberOf(trajeto) &&
          c.exit >= first &&
          c.enter <= last,
      );
      const unlabelled = noLine.filter(
        (c) =>
          c.seenInside && skipped.has(c.segment.stretch!) && c.exit >= first && c.enter <= last,
      );
      const normalBefore = normal.filter((t) => t < first).length;
      events.push({
        trajeto,
        fromStop,
        toStop,
        deviations: group,
        seconds: group.map((d) => secondsBetween(d.run, fromStop, toStop)),
        normalBefore,
        normalAfter: normal.filter((t) => t > last).length,
        otherLines: [...new Set(others.map((c) => numberOf(c.segment.trajeto)))].sort(),
        noLinePasses: unlabelled.length,
        reading:
          others.length + unlabelled.length > 0
            ? 'via-aberta'
            : normalBefore
              ? 'desvio'
              : 'desde-o-inicio',
      });
    }
  }
  return events.sort((a, b) => a.deviations[0]!.leftAt - b.deviations[0]!.leftAt);
}

function secondsBetween(run: Run, fromStop: number, toStop: number): number | null {
  const at = (i: number) => passageAt(run, run.trajeto.stops[i]!.distM, zoneOf(run.trajeto, i));
  const from = at(fromStop);
  const to = at(toStop);
  if (!from || !to || !Number.isFinite(from.depart) || !Number.isFinite(to.arrive)) return null;
  return to.arrive - from.depart;
}
