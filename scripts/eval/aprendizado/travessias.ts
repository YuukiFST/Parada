/**
 * Turns one bus's track into segment crossings, each valid or discarded by exactly one rule.
 *
 * Times: a crossing runs from leaving the first stop to reaching the next one. When two or more
 * fixes fall inside a stop's zone the bus was seen standing there: the zone's first and last fixes
 * separate dwell from running. Otherwise (the usual case with a fix every 30 s) the passage is
 * interpolated on the straight line between the two fixes around the stop, and any short dwell
 * stays inside the running time. Each passage keeps the widest error the fixes allow, with the bus
 * never above MAX_KMH.
 */
import type { Trajeto } from '../../../src/core/types';
import { haversineM } from '../../../src/core/geo';
import {
  MATCH_BACK_TOL_M,
  MATCH_END_ZONE_M,
  MATCH_START_ZONE_M,
  MODEL_TERMINAL_ZONE_M,
  STALE_AFTER_S,
} from '../../../src/engine/params';
import type { TrackPoint } from './rastro';
import {
  MAX_GAP_S,
  MAX_MPS,
  MAX_SILENCE_GAP_S,
  STANDSTILL_S,
  STILL_M,
  STOP_ZONE_M,
  TERMINAL_STANDSTILL_S,
  inGarage,
} from './regras';
import type { Segment, SegmentIndex } from './trechos';

/** Discard rules in order of precedence: a crossing that breaks several counts under the first. */
export const RULES = [
  'linha-trocada',
  'garagem',
  'fora-do-trajeto',
  'contramao',
  'salto',
  'posicao-antiga',
  'lacuna',
  'terminal',
  'parado',
] as const;
export type Rule = (typeof RULES)[number];

export interface Passage {
  arrive: number;
  arriveErr: number;
  depart: number;
  departErr: number;
  /** Steps of the run (index of the fix before) holding the arrival and the departure. */
  arriveStep: number;
  departStep: number;
  /** Seconds between the first and last fix seen at the stop, or null when it was not seen there. */
  dwellS: number | null;
}

export interface Crossing {
  segment: Segment;
  vehicle: string;
  enter: number;
  enterErr: number;
  exit: number;
  exitErr: number;
  /**
   * Dwell seen at the segment's second stop (lower bound). Null when the fixes do not show one, at
   * the trajeto's last stop and from STANDSTILL_S up (layover).
   */
  dwellS: number | null;
  /** Both passages fall between the same two fixes: the split between stops is assumed. */
  sameGap: boolean;
  /** A fix in the middle half of the segment: the bus was seen on this road, not only around it. */
  seenInside: boolean;
  /** The bus was on the sibling of the trajeto the feed reported. */
  corrected: boolean;
  rule: Rule | null;
}

/** Consecutive on-trajeto fixes of one trip. */
export interface Run {
  trajeto: Trajeto;
  points: RunPoint[];
  /** Between points[i] and points[i + 1]. */
  steps: Step[];
}
export interface RunPoint {
  p: TrackPoint;
  /** Metres along the trajeto, never decreasing. */
  d: number;
}
export interface Step {
  rules: Set<Rule>;
  /** Fixes off the trajeto between the two points. */
  off: TrackPoint[];
}

export interface VehicleResult {
  crossings: Crossing[];
  runs: Run[];
  /** Runs whose bus kept the trajeto label after leaving it and never came back to it. */
  leftForGood: number;
}

const metres = (a: TrackPoint, b: TrackPoint): number =>
  haversineM(a.fix.lat, a.fix.lng, b.fix.lat, b.fix.lng);

/** What is wrong with going from fix `a` to fix `b`, whatever the trajeto. */
function pairRules(a: TrackPoint, b: TrackPoint, rules: Set<Rule>): void {
  const dt = b.t - a.t;
  const moved = metres(a, b);
  if (b.held || moved > MAX_MPS * dt) rules.add('salto');
  if (dt > MAX_GAP_S && moved > STILL_M) rules.add('lacuna');
  if (a.ageS > STALE_AFTER_S || b.ageS > STALE_AFTER_S) rules.add('posicao-antiga');
  if (a.foreign || b.foreign) rules.add('linha-trocada');
  const parked = (p: TrackPoint): boolean =>
    (p.distM === null || moved <= STILL_M) && inGarage(p.fix.lat, p.fix.lng);
  if (parked(a) || parked(b)) rules.add('garagem');
}

/** Splits a track into runs, and reports the segments driven backwards. */
export function splitRuns(
  track: TrackPoint[],
  index: SegmentIndex,
): { runs: Run[]; leftForGood: number; backwards: Crossing[] } {
  const runs: Run[] = [];
  const backwards: Crossing[] = [];
  let leftForGood = 0;
  let run: Run | null = null;
  let off: TrackPoint[] = [];
  const close = (): void => {
    if (run && off.length > 1) leftForGood++;
    run = null;
    off = [];
  };
  for (const p of track) {
    if (!p.reported || !p.trajeto) {
      close();
      continue;
    }
    if (run && run.trajeto !== p.trajeto) close();
    if (p.distM === null) {
      if (run) off.push(p);
      continue;
    }
    const last: RunPoint | undefined = run?.points.at(-1);
    if (!run || !last) {
      run = { trajeto: p.trajeto, points: [{ p, d: p.distM }], steps: [] };
      runs.push(run);
      continue;
    }
    if (p.distM < last.d - MATCH_BACK_TOL_M) {
      const newTrip =
        last.d > run.trajeto.lengthM - MATCH_END_ZONE_M && p.distM < MATCH_START_ZONE_M;
      if (!newTrip && p.t - last.p.t <= MAX_GAP_S) {
        for (const segment of index.byTrajeto.get(run.trajeto.id) ?? []) {
          if (segment.stretch && segment.fromM >= p.distM && segment.toM <= last.d)
            backwards.push(discarded(segment, last.p, p, 'contramao'));
        }
      }
      run = { trajeto: p.trajeto, points: [{ p, d: p.distM }], steps: [] };
      runs.push(run);
      off = [];
      continue;
    }
    const rules = new Set<Rule>();
    let before = last.p;
    for (const b of [...off, p]) {
      pairRules(before, b, rules);
      before = b;
    }
    if (off.some((o) => !o.held)) rules.add('fora-do-trajeto');
    if (last.p.uncertain || p.uncertain) rules.add('contramao');
    const d = Math.max(last.d, p.distM);
    if (d - last.d > MAX_MPS * (p.t - last.p.t) + MATCH_BACK_TOL_M) rules.add('salto');
    run.points.push({ p, d });
    run.steps.push({ rules, off });
    off = [];
  }
  close();
  return { runs, leftForGood, backwards };
}

function discarded(segment: Segment, a: TrackPoint, b: TrackPoint, rule: Rule): Crossing {
  return {
    segment,
    vehicle: a.fix.prefixo,
    enter: a.t,
    enterErr: 0,
    exit: b.t,
    exitErr: 0,
    dwellS: null,
    sameGap: true,
    seenInside: false,
    corrected: a.trajeto !== a.reported,
    rule,
  };
}

/** When the run passed `stopM`, or null when the fixes do not surround it. */
export function passageAt(run: Run, stopM: number, zoneM: number): Passage | null {
  const pts = run.points;
  let first = pts.findIndex((x) => x.d >= stopM - zoneM);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < pts.length && pts[last + 1]!.d <= stopM + zoneM) last++;
  const seen = last > first && pts[first]!.d <= stopM + zoneM;
  if (seen) {
    const a = pts[first]!;
    const b = pts[last]!;
    const arrive = first > 0 ? standingBound(pts[first - 1]!, a) : { width: Infinity };
    const depart = last + 1 < pts.length ? standingBound(b, pts[last + 1]!) : { width: Infinity };
    return {
      arrive: a.p.t - arrive.width / 2,
      arriveErr: arrive.width / 2,
      depart: b.p.t + depart.width / 2,
      departErr: depart.width / 2,
      arriveStep: first - 1,
      departStep: last,
      dwellS: b.p.t - a.p.t,
    };
  }
  first = pts.findIndex((x) => x.d > stopM);
  if (first <= 0) return null;
  const a = pts[first - 1]!;
  const b = pts[first]!;
  const dt = b.p.t - a.p.t;
  const at = a.p.t + (dt * (stopM - a.d)) / (b.d - a.d);
  const earliest = Math.min(at, a.p.t + (stopM - a.d) / MAX_MPS);
  const latest = Math.max(at, b.p.t - (b.d - stopM) / MAX_MPS);
  const err = Math.max(at - earliest, latest - at);
  return {
    arrive: at,
    arriveErr: err,
    depart: at,
    departErr: err,
    arriveStep: first - 1,
    departStep: first - 1,
    dwellS: null,
  };
}

/** The bus stood at one of the two fixes: how long of the interval it may have stood or driven. */
function standingBound(a: RunPoint, b: RunPoint): { width: number } {
  return { width: Math.max(0, b.p.t - a.p.t - (b.d - a.d) / MAX_MPS) };
}

/** Longest standstill strictly between the two passages, outside both stop zones. */
function standstillRule(
  run: Run,
  segment: Segment,
  fromStep: number,
  toStep: number,
  zones: readonly [number, number],
): Rule | null {
  const inside = run.points
    .slice(fromStep + 1, toStep + 1)
    .filter((x) => x.d > segment.fromM + zones[0] && x.d < segment.toM - zones[1]);
  let start = 0;
  for (let i = 1; i < inside.length; i++) {
    if (metres(inside[start]!.p, inside[i]!.p) > STILL_M) {
      start = i;
      continue;
    }
    const stood = inside[i]!.p.t - inside[start]!.p.t;
    const d = inside[i]!.d;
    const nearEnd = Math.min(d, run.trajeto.lengthM - d) <= MODEL_TERMINAL_ZONE_M;
    if (nearEnd && stood >= TERMINAL_STANDSTILL_S) return 'terminal';
    if (stood >= STANDSTILL_S) return 'parado';
  }
  return null;
}

/** Half the distance to the neighbouring stops at most, so two stops never share a fix. */
export function zoneOf(trajeto: Trajeto, stop: number): number {
  const at = trajeto.stops[stop]!.distM;
  const before = stop > 0 ? at - trajeto.stops[stop - 1]!.distM : Infinity;
  const after = stop + 1 < trajeto.stops.length ? trajeto.stops[stop + 1]!.distM - at : Infinity;
  return Math.min(STOP_ZONE_M, before / 2.01, after / 2.01);
}

export function crossingsOf(run: Run, segments: Segment[]): Crossing[] {
  const out: Crossing[] = [];
  // Only the stops of `segments` are timed: the collector asks for the few a bus just passed.
  const passages = new Map<number, Passage | null>();
  const passage = (stop: number): Passage | null => {
    let p = passages.get(stop);
    if (p === undefined) {
      p = passageAt(run, run.trajeto.stops[stop]!.distM, zoneOf(run.trajeto, stop));
      passages.set(stop, p);
    }
    return p;
  };
  for (const segment of segments) {
    if (!segment.stretch) continue;
    const from = passage(segment.index);
    const to = passage(segment.index + 1);
    if (!from || !to || from.departStep >= run.steps.length || to.arriveStep < 0) continue;
    const rules = new Set<Rule>();
    for (let k = from.departStep; k <= to.arriveStep; k++)
      for (const r of run.steps[k]!.rules) rules.add(r);
    // A standing bus may stay silent for long, but a passage cannot be timed inside that silence.
    for (const k of [from.departStep, to.arriveStep]) {
      const a = run.points[k]!.p;
      const b = run.points[k + 1]!.p;
      const longest = a.silences === b.silences ? MAX_GAP_S : MAX_SILENCE_GAP_S;
      if (b.t - a.t > longest && !run.steps[k]!.off.length) rules.add('lacuna');
    }
    const zones = [
      zoneOf(run.trajeto, segment.index),
      zoneOf(run.trajeto, segment.index + 1),
    ] as const;
    const standstill = standstillRule(run, segment, from.departStep, to.arriveStep, zones);
    if (standstill) rules.add(standstill);
    const lastStop = segment.index + 2 === run.trajeto.stops.length;
    const pause = lastStop || (to.dwellS ?? 0) >= STANDSTILL_S;
    const start = run.points[from.departStep]!.p;
    out.push({
      segment,
      vehicle: start.fix.prefixo,
      enter: from.depart,
      enterErr: from.departErr,
      exit: to.arrive,
      exitErr: to.arriveErr,
      dwellS: pause ? null : to.dwellS,
      sameGap: from.departStep === to.arriveStep,
      seenInside: run.points.some(
        (x) => Math.abs(x.d - (segment.fromM + segment.toM) / 2) < segment.lengthM / 4,
      ),
      corrected: start.trajeto !== start.reported,
      rule: RULES.find((r) => rules.has(r)) ?? null,
    });
  }
  return out;
}

export function analyseTrack(track: TrackPoint[], index: SegmentIndex): VehicleResult {
  const { runs, leftForGood, backwards } = splitRuns(track, index);
  return {
    crossings: [
      ...runs.flatMap((r) => crossingsOf(r, index.byTrajeto.get(r.trajeto.id) ?? [])),
      ...backwards,
    ],
    runs,
    leftForGood,
  };
}
