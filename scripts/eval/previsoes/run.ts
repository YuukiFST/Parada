/** Replays recordings, asks every predictor at each sampled instant, and scores the answers. */
import type { RecordedLine } from '../invariants';
import type { DayType } from '../../../src/data/codec';
import type { EngineWithModel } from '../../../src/engine/index';
import {
  STOP_PASSED_TOL_M,
  createEngine,
  createFeedSteps,
  dayTypeAt,
  dayTypeSwitch,
  isInferred,
  localTime,
  pacePriorFor,
  parsePayload,
  predictionTrust,
  world,
} from './app.ts';
import { Duel } from './decide.ts';
import { HORIZONS, Row, horizonOf, rowOf } from './metrics.ts';
import { newSession, serviceDay } from './split.ts';
import { TruthTracker, type Arrival, type Outcome, type Prediction } from './truth.ts';
import type { Estimate, FeedStep, Learner, Predictor, Query, Session } from './types';

const { net, schedules } = world;
const SAMPLE_MS = 60_000;
/** The rider looks halfway between two updates of the feed (about every 16 s). */
const LOOK_MS = 8000;

/**
 * A prediction counts only when the session goes on long enough to see a bus half as late again
 * plus 5 min: otherwise the end of a recording would keep the early buses and drop the late ones.
 */
const dueAt = (q: Query): number => q.now + (1.5 * q.todaySec + 300) * 1000;

const DAY_PARTS = [
  { label: 'madrugada (0–5h)', until: 5 },
  { label: 'pico da manhã (5–9h)', until: 9 },
  { label: 'entrepico (9–16h)', until: 16 },
  { label: 'pico da tarde (16–20h)', until: 20 },
  { label: 'noite (20–24h)', until: 24 },
];
/** Local time and day type are slow to format and constant within a quarter of an hour. */
const QUARTER_MS = 900_000;
const quarters = new Map<number, { part: string; dayType: DayType }>();
const localOf = (ms: number): { part: string; dayType: DayType } =>
  rowOf(quarters, Math.floor(ms / QUARTER_MS), () => ({
    part: DAY_PARTS.find((p) => localTime(ms).secOfDay < p.until * 3600)!.label,
    dayType: dayTypeAt(ms),
  }));
const agePart = (sec: number): string =>
  sec <= 45 ? 'até 45 s' : sec <= 90 ? '45–90 s' : sec <= 180 ? '90–180 s' : '180–600 s';
const STRETCH_M = 2000;

export interface Coverage {
  n: number;
  covered: number;
}
export class Score {
  responses = 0;
  spanMs = 0;
  predictions = 0;
  /** Predictions whose window the end of the session cut: not scored. */
  cut = 0;
  /** Live arrivals on screen whose bus has no truth to compare with at that instant. */
  noTruth = 0;
  readonly outcomes: Record<Outcome, number>[];
  readonly noShowTrips = new Set<string>();
  arrivals = 0;
  readonly gapsMs: number[] = [];
  readonly rows: Map<string, Row>[];
  readonly coverage: Map<string, Coverage[]>[];
  readonly duels = new Map<string, Duel>();
  readonly names: readonly string[];
  /** Compare predictor 1 with predictor 0, per line or per 2 km stretch. */
  readonly duelBy: 'linha' | 'trecho' | null;

  constructor(names: readonly string[], duelBy: 'linha' | 'trecho' | null) {
    this.names = names;
    this.duelBy = duelBy;
    this.rows = names.map(() => new Map<string, Row>());
    this.coverage = names.map(() => new Map<string, Coverage[]>());
    this.outcomes = HORIZONS.map(() => ({
      chegou: 0,
      nao_veio: 0,
      sumiu: 0,
      inconclusiva: 0,
      aberta: 0,
    }));
  }

  arrival(a: Arrival): void {
    this.arrivals++;
    this.gapsMs.push(a.gapMs);
    const keys = ['geral', localOf(a.at).part, `linha ${lineNumber(a.lineId)}`];
    a.covered.forEach((byHorizon, i) => {
      for (const key of keys) {
        const c = rowOf(this.coverage[i]!, key, () => HORIZONS.map(() => ({ n: 0, covered: 0 })));
        byHorizon.forEach((hit, h) => {
          if (hit === null) return;
          c[h]!.n++;
          c[h]!.covered += hit;
        });
      }
    });
  }

  settled(p: Prediction, outcome: Outcome, at: number): void {
    const q = p.query;
    const h = horizonOf(q.todaySec);
    this.outcomes[h]![outcome]++;
    if (outcome === 'nao_veio') this.noShowTrips.add(p.trip);
    if (outcome !== 'chegou') return;
    const real = (at - q.now) / 1000;
    const keys = [
      'geral',
      localOf(q.now).part,
      `linha ${lineNumber(q.lineId)}`,
      `confiança ${q.trust}`,
      `posição ${agePart(q.fixAgeSec)}`,
      ...(q.todaySec < 60 ? ['tela "agora"'] : []),
    ];
    p.estimates.forEach((e, i) => {
      if (!e) return;
      for (const key of keys) rowOf(this.rows[i]!, key, () => new Row()).add(h, e, real, p.trip);
    });
    const [today, other] = p.estimates;
    if (!this.duelBy || !today || !other) return;
    const unit =
      this.duelBy === 'linha'
        ? `linha ${lineNumber(q.lineId)}`
        : `linha ${lineNumber(q.lineId)}, trajeto ${q.trajetoId}, km ${(Math.floor(q.stopDistM / STRETCH_M) * STRETCH_M) / 1000}`;
    const { dayType } = localOf(q.now);
    for (const u of ['todas as linhas', unit])
      rowOf(this.duels, `${dayType} | ${u}`, () => new Duel()).add(
        h,
        today,
        other,
        real,
        p.trip,
        serviceDay(q.now),
      );
  }
}

/** What a rider reads: 3 numbers (409, 706, A07) have two operator line ids. */
const lineNumber = (lineId: string): string => net.lineById.get(lineId)?.numero ?? lineId;

const freeze = (step: FeedStep): FeedStep => {
  for (const f of step.snapshot ?? step.upserts) Object.freeze(Object.freeze(f).etaByStopSec);
  Object.freeze(step.snapshot);
  Object.freeze(step.upserts);
  Object.freeze(step.removals);
  return Object.freeze(step);
};

function checked(name: string, e: Estimate | null): Estimate | null {
  if (!e) return null;
  const r = e.range;
  const ok =
    Number.isFinite(e.etaSec) &&
    e.etaSec >= 0 &&
    (!r || (r.lowSec <= e.etaSec && e.etaSec <= r.highSec && r.level > 0 && r.level < 1));
  if (!ok) throw new Error(`${name}: invalid estimate ${JSON.stringify(e)}`);
  return { etaSec: e.etaSec, ...(r ? { range: { ...r } } : {}) };
}

/** One continuous stretch of recording: a fresh engine, as a phone with no saved model. */
class LiveSession {
  private readonly engine: EngineWithModel;
  private readonly switchDay: (now: number) => unknown;
  private readonly nextStep = createFeedSteps(parsePayload);
  private readonly truth: TruthTracker;
  private readonly sessions: Session[];
  private nextSample = -Infinity;
  /** Settled predictions waiting for their window to close, by minute. */
  private readonly held = new Map<number, (() => void)[]>();
  private flushed = -Infinity;
  private readonly start: number;
  private readonly predictors: readonly Predictor[];
  private readonly score: Score;
  private readonly scored: (now: number) => boolean;
  last: number;

  constructor(
    start: number,
    predictors: readonly Predictor[],
    learned: readonly (Learner | null)[],
    score: Score,
    scored: (now: number) => boolean,
  ) {
    this.start = start;
    this.predictors = predictors;
    this.score = score;
    this.scored = scored;
    this.last = start;
    this.engine = createEngine(net);
    // As src/state/app.ts: the pace prior of the local day type, and the timetable as evidence.
    this.switchDay = dayTypeSwitch((d) =>
      this.engine.setPacePrior(pacePriorFor(net, net.tripMinByTrajeto, d)),
    );
    this.engine.setTimetable(schedules);
    this.truth = new TruthTracker(
      net,
      start,
      predictors.length,
      (p, outcome, at) => {
        const minute = Math.ceil(dueAt(p.query) / 60_000);
        const emit = (): void => score.settled(p, outcome, at);
        if (minute <= this.flushed) emit();
        else rowOf(this.held, minute, (): (() => void)[] => []).push(emit);
      },
      (a) => {
        if (scored(a.at)) score.arrival(a);
      },
    );
    this.sessions = predictors.map((p, i) => p.createSession(world, learned[i] ?? null));
  }

  record(line: RecordedLine): void {
    const raw = this.nextStep(line);
    if (!raw) return;
    const step = freeze(raw);
    this.last = step.T;
    this.score.responses++;
    this.switchDay(step.T);
    if (raw.snapshot) this.engine.ingestSnapshot(raw.snapshot);
    else {
      if (raw.removals.length) this.engine.remove(raw.removals);
      this.engine.ingest(raw.upserts);
    }
    for (const f of raw.snapshot ?? raw.upserts) this.track(f.id, step.T);
    for (const s of this.sessions) s.observe?.(step);
    this.flush(step.T);
    if (step.T < this.nextSample) return;
    this.nextSample = step.T + SAMPLE_MS - LOOK_MS;
    if (this.scored(step.T + LOOK_MS)) this.ask(step.T + LOOK_MS);
  }

  /** The bus's newest fix becomes truth when its line is reported and it moves along that line. */
  private track(id: string, now: number): void {
    const v = this.engine.view(id, now);
    if (!v || v.fix.transmittedAt <= this.truth.lastFixAt(id)) return;
    const m = this.engine.fixMatch(id);
    const line = m && net.trajetoById.get(m.trajetoId)?.lineId;
    const counts =
      line && v.fix.lineId && lineNumber(line) === lineNumber(v.fix.lineId)
        ? v.displayState !== 'uncertain'
        : false;
    this.truth.fix(v.fix, counts ? m : null);
  }

  /** Every live arrival the stop views show at `now`, put to every predictor. */
  private ask(now: number): void {
    this.truth.sample(now);
    const stops = new Set<string>();
    for (const v of this.engine.views(now)) {
      if (!v.fix.lineId || !v.match) continue;
      for (const s of net.trajetoById.get(v.match.trajetoId)!.stops) stops.add(s.stopId);
    }
    for (const stopId of stops) {
      const order = new Map<string, number>();
      for (const a of this.engine.arrivals(stopId, now)) {
        const v = this.engine.view(a.vehicleId, now)!;
        if (isInferred(v) || !v.fix.lineId || !net.lineById.has(a.lineId)) continue;
        const nth = order.get(a.trajetoId) ?? 0;
        order.set(a.trajetoId, nth + 1);
        this.score.predictions++;
        const trip = this.truth.tripOf(a.vehicleId, a.trajetoId);
        if (!trip) {
          this.score.noTruth++;
          continue;
        }
        const posM = this.engine.predict(a.vehicleId, now)!.distM!;
        const trajStops = net.trajetoById.get(a.trajetoId)!.stops;
        const j = trajStops.findIndex(
          (s) => s.stopId === stopId && s.distM + STOP_PASSED_TOL_M >= posM,
        );
        const query: Query = Object.freeze({
          now,
          vehicleId: a.vehicleId,
          lineId: a.lineId,
          trajetoId: a.trajetoId,
          stopId,
          stopDistM: trajStops[j]!.distM,
          posM,
          fixAgeSec: v.ageSec,
          fix: v.fix,
          order: nth,
          todaySec: a.etaSec,
          trust: predictionTrust(a.confidence, v).level,
        });
        const estimates = this.sessions.map((s, i) =>
          checked(this.predictors[i]!.name, s.predict(query)),
        );
        this.truth.predicted({ query, estimates, trip }, j);
      }
    }
  }

  private flush(now: number): void {
    this.flushed = Math.floor(now / 60_000);
    for (const [minute, emits] of this.held) {
      if (minute > this.flushed) continue;
      this.held.delete(minute);
      for (const emit of emits) emit();
    }
  }

  end(): void {
    this.flush(this.last);
    this.truth.end();
    for (const emits of this.held.values()) this.score.cut += emits.length;
    this.score.spanMs += this.last - this.start;
  }
}

/** Scores the predictions made in [from, to); the rest of `lines` only builds live state. */
export async function replay(
  lines: AsyncIterable<RecordedLine>,
  predictors: readonly Predictor[],
  score: Score,
  learned: readonly (Learner | null)[] = [],
  from = -Infinity,
  to = Infinity,
): Promise<void> {
  const scored = (now: number): boolean => now >= from && now < to;
  let live: LiveSession | null = null;
  for await (const line of lines) {
    if (!live || newSession(live.last, line.fetchedAt)) {
      live?.end();
      live = new LiveSession(line.fetchedAt, predictors, learned, score, scored);
    }
    live.record(line);
  }
  live?.end();
}

/** Feeds a learner, across calls, the records the split gives it. */
export function trainer(learner: Learner): (lines: AsyncIterable<RecordedLine>) => Promise<void> {
  let nextStep = createFeedSteps(parsePayload);
  let last = -Infinity;
  return async (lines) => {
    for await (const line of lines) {
      if (newSession(last, line.fetchedAt)) nextStep = createFeedSteps(parsePayload);
      last = line.fetchedAt;
      const step = nextStep(line);
      if (step) learner.learn(freeze(step));
    }
  };
}
