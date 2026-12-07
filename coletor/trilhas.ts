/**
 * Stretches just driven by the buses that report a line, one minute at a time.
 *
 * Between two minutes each bus keeps what the matcher needs to go on and the few points around the
 * stop it last passed (`BusTrail`, JSON numbers in D1). Matching and direction come from the engine
 * (`matchOn`, `directionCheck`, `Siblings`), timing and discards from the observation pipeline
 * (`splitRuns`, `crossingsOf`). Left out: the engine's inference, which needs the whole fleet's
 * history and does not fit the CPU limit.
 */
import type { Trajeto, VehicleFix } from '../src/core/types';
import { directionCheck, otherPassNear } from '../src/engine/direction';
import { getGeom } from '../src/engine/geometry';
import { SPEED_MAX_MPS } from '../src/engine/params';
import { matchOn, movementBearing, newState, type VState } from '../src/engine/state';
import type { TrackPoint } from '../scripts/eval/aprendizado/rastro';
import { crossingsOf, splitRuns, zoneOf, type Run } from '../scripts/eval/aprendizado/travessias';
import { barePoint, oldFix, toFix, withCompass } from './posicao';
import type { Position } from './minuto';
import type { Roads } from './rede';

/** A bus silent for longer starts over (the pipeline's block gap). */
const FORGET_S = 600;
/** A bus waiting at a terminal or off its trajeto keeps only its latest points. */
const MAX_POINTS = 15;
const E6 = 1e6;

/** [stretch number, epoch second of the arrival, seconds] */
export type Traversal = [stretch: number, exit: number, seconds: number];

/** [t, lat, lng, metres along the trajeto or -1, age, uncertain] */
type StoredPoint = [number, number, number, number, number, 0 | 1];

export type BusTrail = [
  id: string,
  trajeto: number,
  reported: number,
  /** Last match: metres, time and speed (m/s); -1 metres when none. */
  anchorM: number,
  anchorT: number,
  speed: number,
  misses: number,
  backSteps: number,
  reversing: 0 | 1,
  uncertain: 0 | 1,
  /** Stops of the current run already timed. */
  timed: number,
  points: StoredPoint[],
];

interface Bus {
  s: VState;
  reported: Trajeto;
  timed: number;
  points: TrackPoint[];
}

const tenth = (x: number): number => Math.round(x * 10) / 10;

function restore(row: BusTrail, roads: Roads): Bus {
  const [id, n, r, anchorM, anchorT, speed, misses, backSteps, reversing, uncertain, timed, rows] =
    row;
  const trajeto = roads.network.trajetos[n]!;
  const reported = roads.network.trajetos[r]!;
  const points = rows.map(([t, lat, lng, distM, age, unsure]) => ({
    ...barePoint(oldFix(id, lat / E6, lng / E6, t), age),
    reported,
    trajeto,
    distM: distM < 0 ? null : distM,
    uncertain: unsure === 1,
  }));
  const s = newState(points.at(-1)!.fix);
  s.trajeto = trajeto;
  if (anchorM >= 0) {
    s.anchor = {
      trajetoId: trajeto.id,
      distM: anchorM,
      lat: 0,
      lng: 0,
      bearingDeg: 0,
      offsetM: 0,
      seg: 0,
      restart: false,
    };
    s.anchorT = anchorT * 1000;
  }
  s.speedMps = speed;
  s.misses = misses;
  s.backSteps = backSteps;
  s.reversing = reversing === 1;
  s.uncertain = uncertain === 1;
  if (trajeto !== reported) {
    s.flip = trajeto;
    s.flipFor = reported.id;
  }
  return { s, reported, timed, points };
}

function store({ s, reported, timed, points }: Bus, roads: Roads): BusTrail {
  return [
    s.fix.id,
    roads.trajetoNumber.get(s.trajeto!)!,
    roads.trajetoNumber.get(reported)!,
    s.anchor ? tenth(s.anchor.distM) : -1,
    s.anchorT / 1000,
    tenth(s.speedMps),
    s.misses,
    s.backSteps,
    s.reversing ? 1 : 0,
    s.uncertain ? 1 : 0,
    timed,
    points.map((p) => [
      p.t,
      Math.round(p.fix.lat * E6),
      Math.round(p.fix.lng * E6),
      p.distM === null ? -1 : tenth(p.distM),
      p.ageS,
      p.uncertain ? 1 : 0,
    ]),
  ];
}

/** The engine's `applyFix` for a bus whose trajeto is reported, without inference and display. */
function follow(s: VState, reported: Trajeto, fix: VehicleFix, roads: Roads): void {
  const old = s.trajeto;
  if (s.flip && s.flipFor !== reported.id) s.flip = null;
  let trajeto = s.flip ?? reported;
  let reset = trajeto !== old;
  let m = matchOn(s, trajeto, fix, reset);
  if (m?.restart) reset = true;
  const back = trajeto === old ? directionCheck(false, s, trajeto, fix, m) : null;
  if (back) {
    const sibling = roads.siblings.forward(trajeto, s.fix, fix);
    if (sibling) {
      trajeto = sibling.trajeto;
      m = sibling.match;
      s.flip = trajeto === reported ? null : trajeto;
      s.flipFor = reported.id;
      s.backSteps = 0;
    } else {
      m = back;
      s.reversing = true;
    }
    reset = true;
  }
  if (trajeto !== old) {
    s.backSteps = 0;
    s.reversing = false;
  }
  if (reset) s.anchor = null;
  const fresh = !s.anchor || s.uncertain;
  s.uncertain =
    m !== null &&
    fresh &&
    movementBearing(s.fix, fix) === null &&
    otherPassNear(getGeom(trajeto), fix, m);
  if (m) {
    const dt = (fix.transmittedAt - s.anchorT) / 1000;
    s.speedMps =
      s.anchor && dt > 0
        ? Math.min(SPEED_MAX_MPS, Math.max(0, (m.distM - s.anchor.distM) / dt))
        : 0;
    s.anchor = m;
    s.anchorT = fix.transmittedAt;
  }
  s.trajeto = trajeto;
  s.match = m;
  s.fix = fix;
}

/** Stops of the run the bus has left behind: what comes next cannot change when it reached them. */
function stopsBehind(run: Run): number {
  const { stops } = run.trajeto;
  const d = run.points.at(-1)!.d;
  let n = 0;
  while (n < stops.length && stops[n]!.distM + zoneOf(run.trajeto, n) < d) n++;
  // Nobody drives past the last stop: two fixes at it settle the arrival.
  const end = stops.length - 1;
  const before = run.points.at(-2);
  if (n === end && before && before.d >= stops[end]!.distM - zoneOf(run.trajeto, end)) n++;
  return n;
}

/** Index of the first point still needed to time the departure from `stop`. */
function firstNeeded(run: Run, stop: number): number {
  const at = run.trajeto.stops[stop]!.distM;
  const zone = zoneOf(run.trajeto, stop);
  const before = run.points.findLastIndex((x) => x.d <= at);
  const lastInside = run.points.findLastIndex((x) => Math.abs(x.d - at) <= zone);
  const inside = lastInside < 0 ? before : lastInside - 1;
  return Math.max(0, Math.min(before, inside));
}

/** Times the stretches finished by the newest point and drops the points no longer needed. */
function timeStretches(bus: Bus, roads: Roads, out: Traversal[]): void {
  const { runs } = splitRuns(bus.points, roads.index);
  for (const run of runs) {
    const open = run === runs.at(-1) && run.trajeto === bus.s.trajeto;
    const stops = run.trajeto.stops.length;
    const until = open ? stopsBehind(run) : stops;
    const segments = roads.index.byTrajeto.get(run.trajeto.id)!;
    for (const c of crossingsOf(
      run,
      segments.slice(Math.max(0, bus.timed - 1), Math.max(0, until - 1)),
    )) {
      if (c.rule === null)
        out.push([
          roads.stretchNumber.get(c.segment.stretch!)!,
          Math.round(c.exit),
          Math.round(c.exit - c.enter),
        ]);
    }
    bus.timed = open ? Math.max(bus.timed, until) : 0;
    if (!open) continue;
    const first = run.points[bus.timed > 0 ? firstNeeded(run, Math.min(bus.timed, stops) - 1) : 0]!;
    // The run's distances never go back; keep that once its earlier points are gone.
    for (const x of run.points) x.p.distM = x.d;
    bus.points.splice(0, bus.points.indexOf(first.p));
  }
  if (bus.points.length > MAX_POINTS) bus.points = bus.points.slice(-MAX_POINTS);
}

/** Advances the trails by one minute of new positions. `at` is when they arrived, epoch seconds. */
export function advanceTrails(
  roads: Roads,
  stored: readonly BusTrail[],
  positions: readonly Position[],
  at: number,
): { trails: BusTrail[]; traversals: Traversal[] } {
  const rows = new Map(stored.map((r) => [r[0], r]));
  const traversals: Traversal[] = [];
  const moved: {
    bus: Bus | null;
    reported: Trajeto;
    before: VehicleFix | null;
    fix: VehicleFix;
  }[] = [];
  for (const p of positions) {
    const row = rows.get(p.id);
    rows.delete(p.id);
    const fix = roads.resolve(toFix(p));
    const reported = fix.trajetoId ? roads.network.trajetoById.get(fix.trajetoId) : undefined;
    let bus = row && p.t - row[11].at(-1)![0] <= FORGET_S ? restore(row, roads) : null;
    if (bus && bus.reported !== reported) {
      closeTrail(bus, roads, traversals);
      bus = null;
    }
    if (reported) moved.push({ bus, reported, before: bus?.s.fix ?? null, fix });
  }
  const trails = [...rows.values()].filter((r) => at - r[11].at(-1)![0] <= FORGET_S);
  for (const [k, fix] of withCompass(moved).entries()) {
    const { reported } = moved[k]!;
    const bus = moved[k]!.bus ?? { s: newState(fix), reported, timed: 0, points: [] };
    follow(bus.s, reported, fix, roads);
    bus.points.push({
      ...barePoint(fix, at - fix.transmittedAt / 1000),
      reported,
      trajeto: bus.s.trajeto,
      distM: bus.s.match?.distM ?? null,
      uncertain: bus.s.match !== null && (bus.s.uncertain || bus.s.reversing),
    });
    timeStretches(bus, roads, traversals);
    trails.push(store(bus, roads));
  }
  return { trails, traversals };
}

/** The bus changed line or direction: what its last run still held is final. */
function closeTrail(bus: Bus, roads: Roads, out: Traversal[]): void {
  bus.s.trajeto = null;
  timeStretches(bus, roads, out);
}
