import type { VehicleFix } from '../../core/types';
import { haversineM } from '../../core/geo';
import type { EngineWithModel } from '../engine';
import type { Recording } from './fleet';

export interface EvalOptions {
  /** View sampling period (also the display-monotonicity check), seconds. */
  sampleEveryS: number;
  /** Position errors are collected after this many seconds. */
  positionWarmupS: number;
  /** ETA errors are collected after this many seconds (model warm-up). */
  etaWarmupS: number;
  etaEveryS: number;
  /** A fix matched within this distance of the true distM counts as the correct pass. */
  matchTolM: number;
}

export const DEFAULT_EVAL: EvalOptions = {
  sampleEveryS: 1,
  positionWarmupS: 300,
  etaWarmupS: 3600,
  etaEveryS: 30,
  matchTolM: 50,
};

export interface Pcts {
  n: number;
  p50: number;
  p90: number;
}

export interface EtaBucket {
  label: string;
  engine: Pcts;
  baseline: Pcts;
  operator: Pcts;
}

export interface Report {
  matching: {
    fixes: number;
    correct: number;
    unmatched: number;
    fraction: number;
    backwardJumps: number;
  };
  display: { backwardMoves: number; maxBackwardStepM: number; vehicleHours: number };
  position: { engine: Pcts; baseline: Pcts };
  eta: EtaBucket[];
}

const BUCKETS: { label: string; lo: number; hi: number }[] = [
  { label: '2 min', lo: 90, hi: 150 },
  { label: '5 min', lo: 240, hi: 360 },
  { label: '10 min', lo: 540, hi: 660 },
];

export function percentiles(xs: number[]): Pcts {
  if (xs.length === 0) return { n: 0, p50: NaN, p90: NaN };
  const s = Float64Array.from(xs).sort();
  const at = (q: number): number => s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
  return { n: s.length, p50: at(0.5), p90: at(0.9) };
}

/**
 * Replay a recording through an engine and measure matching, position and ETA error
 * against ground truth, next to the naive baselines ("last raw fix" for position,
 * constant mean speed for ETA, and the operator's own forecast).
 */
export function evaluate(
  rec: Recording,
  makeEngine: (r: Recording) => EngineWithModel,
  partial: Partial<EvalOptions> = {},
): Report {
  const opt: EvalOptions = { ...DEFAULT_EVAL, ...partial };
  const engine = makeEngine(rec);
  const truth = rec.truth;
  const fixes = [...rec.fixes].sort((a, b) => a.receivedAt - b.receivedAt);
  const lastRaw = new Map<string, VehicleFix>();
  const lastMatch = new Map<string, { d: number; trip: number }>();
  const lastShown = new Map<string, { d: number; trip: number }>();

  let mFixes = 0;
  let mCorrect = 0;
  let mUnmatched = 0;
  let mBackward = 0;
  let backwardMoves = 0;
  let maxBackStep = 0;
  let vehicleSamples = 0;
  const posEngine: number[] = [];
  const posBase: number[] = [];
  const etaE = BUCKETS.map(() => [] as number[]);
  const etaB = BUCKETS.map(() => [] as number[]);
  const etaO = BUCKETS.map(() => [] as number[]);

  const stopDistOf = (trajetoId: string, stopId: string, from: number): number | null => {
    const t = rec.network.trajetoById.get(trajetoId);
    if (!t) return null;
    for (const s of t.stops) if (s.stopId === stopId && s.distM >= from - 10) return s.distM;
    return null;
  };

  let fi = 0;
  const step = opt.sampleEveryS * 1000;
  for (let now = rec.startMs; now <= rec.endMs; now += step) {
    while (fi < fixes.length && fixes[fi]!.receivedAt <= now) {
      const f = fixes[fi++]!;
      const prevRaw = lastRaw.get(f.id);
      if (!prevRaw || f.transmittedAt > prevRaw.transmittedAt) lastRaw.set(f.id, f);
      engine.ingest([f]);
      const tr = truth.position(f.id, f.transmittedAt);
      if (!tr || (prevRaw && f.transmittedAt <= prevRaw.transmittedAt)) continue;
      mFixes++;
      const m = engine.fixMatch(f.id);
      const len = rec.network.trajetoById.get(tr.trajetoId)?.lengthM ?? Infinity;
      if (!m) mUnmatched++;
      else if (m.trajetoId === tr.trajetoId) {
        const diff = Math.abs(m.distM - tr.distM);
        // On a closed shape the end and the start are the same physical point.
        const closing =
          Math.min(m.distM, tr.distM) <= opt.matchTolM &&
          Math.max(m.distM, tr.distM) >= len - opt.matchTolM;
        if (diff <= opt.matchTolM || closing) mCorrect++;
      }
      if (m) {
        const lm = lastMatch.get(f.id);
        // A restart from the end zone to the start zone is a new trip (closing point of a loop).
        const restart = lm !== undefined && lm.d >= len - 400 && m.distM <= 400;
        if (lm && lm.trip === tr.trip && m.distM < lm.d - 30 && !restart) mBackward++;
        lastMatch.set(f.id, { d: m.distM, trip: tr.trip });
      }
    }

    const sinceStart = (now - rec.startMs) / 1000;
    const views = engine.views(now);
    for (const v of views) {
      const tr = truth.position(v.fix.id, now);
      if (!tr) continue;
      vehicleSamples++;
      if (v.match) {
        const ls = lastShown.get(v.fix.id);
        const tlen = rec.network.trajetoById.get(v.match.trajetoId)?.lengthM ?? Infinity;
        const restart = ls !== undefined && ls.d >= tlen - 400 && v.match.distM < ls.d - tlen / 2;
        if (ls && ls.trip === tr.trip && v.match.distM < ls.d - 1e-6 && !restart) {
          backwardMoves++;
          maxBackStep = Math.max(maxBackStep, ls.d - v.match.distM);
        }
        lastShown.set(v.fix.id, { d: v.match.distM, trip: tr.trip });
      } else lastShown.delete(v.fix.id);
      if (sinceStart < opt.positionWarmupS) continue;
      posEngine.push(haversineM(v.lat, v.lng, tr.lat, tr.lng));
      const raw = lastRaw.get(v.fix.id)!;
      posBase.push(haversineM(raw.lat, raw.lng, tr.lat, tr.lng));
    }

    if (sinceStart >= opt.etaWarmupS && Math.round(sinceStart) % opt.etaEveryS === 0) {
      for (const stop of rec.network.stops) {
        for (const a of engine.arrivals(stop.id, now)) {
          const arr = truth.arrival(a.vehicleId, stop.id, now);
          if (arr === null) continue;
          const trueSec = (arr - now) / 1000;
          const b = BUCKETS.findIndex((k) => trueSec >= k.lo && trueSec < k.hi);
          if (b < 0) continue;
          etaE[b]!.push(Math.abs(a.etaSec - trueSec));
          const raw = lastRaw.get(a.vehicleId)!;
          const fm = engine.fixMatch(a.vehicleId);
          if (fm) {
            const sd = stopDistOf(a.trajetoId, stop.id, fm.distM);
            if (sd !== null) {
              const age = (now - raw.transmittedAt) / 1000;
              const base = Math.max(0, (sd - fm.distM) / rec.meanSpeedMps - age);
              etaB[b]!.push(Math.abs(base - trueSec));
            }
          }
          const op = raw.etaByStopSec[stop.id];
          if (typeof op === 'number') {
            const age = (now - raw.transmittedAt) / 1000;
            etaO[b]!.push(Math.abs(Math.max(0, op - age) - trueSec));
          }
        }
      }
    }
  }

  return {
    matching: {
      fixes: mFixes,
      correct: mCorrect,
      unmatched: mUnmatched,
      fraction: mFixes ? mCorrect / mFixes : NaN,
      backwardJumps: mBackward,
    },
    display: {
      backwardMoves,
      maxBackwardStepM: maxBackStep,
      vehicleHours: (vehicleSamples * opt.sampleEveryS) / 3600,
    },
    position: { engine: percentiles(posEngine), baseline: percentiles(posBase) },
    eta: BUCKETS.map((k, i) => ({
      label: k.label,
      engine: percentiles(etaE[i]!),
      baseline: percentiles(etaB[i]!),
      operator: percentiles(etaO[i]!),
    })),
  };
}

/** Plain-text table of a report. */
export function formatReport(r: Report): string {
  const f = (x: number): string => (Number.isFinite(x) ? x.toFixed(0) : '—');
  const gain = (e: number, b: number): string =>
    Number.isFinite(e) && Number.isFinite(b) && b > 0 ? `${(100 * (1 - e / b)).toFixed(0)}%` : '—';
  const rows: string[] = [];
  rows.push(
    `matching: ${(100 * r.matching.fraction).toFixed(2)}% correct pass (${r.matching.correct}/${r.matching.fixes}), ` +
      `${r.matching.unmatched} unmatched, ${r.matching.backwardJumps} backward jumps`,
  );
  rows.push(
    `display: ${r.display.backwardMoves} backward frames (animated corrections > NOISE_TOL_M) in ${r.display.vehicleHours.toFixed(0)} vehicle-h, ` +
      `max backward step ${r.display.maxBackwardStepM.toFixed(1)} m`,
  );
  rows.push(
    'metric              | engine p50 / p90 | baseline p50 / p90 | operator p50 / p90 | p90 gain',
  );
  rows.push(
    `position (m)        | ${f(r.position.engine.p50).padStart(6)} / ${f(r.position.engine.p90).padEnd(6)} | ` +
      `${f(r.position.baseline.p50).padStart(8)} / ${f(r.position.baseline.p90).padEnd(7)} | ${'—'.padStart(8)} / ${'—'.padEnd(7)} | ` +
      gain(r.position.engine.p90, r.position.baseline.p90),
  );
  for (const b of r.eta) {
    rows.push(
      `ETA ${b.label.padEnd(6)} (s, n=${String(b.engine.n).padEnd(4)})| ${f(b.engine.p50).padStart(6)} / ${f(b.engine.p90).padEnd(6)} | ` +
        `${f(b.baseline.p50).padStart(8)} / ${f(b.baseline.p90).padEnd(7)} | ${f(b.operator.p50).padStart(8)} / ${f(b.operator.p90).padEnd(7)} | ` +
        gain(b.engine.p90, b.baseline.p90),
    );
  }
  return rows.join('\n');
}
