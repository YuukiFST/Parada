/**
 * The rule that lets a challenger replace today's prediction, per unit (line, or stretch of a
 * trajeto) and day type. Both sides are scored on the same held-out predictions.
 * Rationale of each number: docs/avaliacao-previsoes.md.
 */
import { HORIZONS, Row, rowOf, type Cell } from './metrics.ts';
import { MIN_TEST_DAYS, type Split } from './split.ts';
import type { Estimate } from './types';

export const MIN_TRIPS = 100;
/** The range may hold this much less, or this much more, than it claims. */
export const RANGE_UNDER = 0.05;
export const RANGE_OVER = 0.1;

export type Verdict = 'vence' | 'empata' | 'perde' | 'poucos dados';

/** One-sided 99 % Student t by degrees of freedom; a df in between uses the stricter one below it. */
const T99: readonly (readonly [number, number])[] = [
  [1, 31.82],
  [2, 6.97],
  [3, 4.55],
  [4, 3.75],
  [5, 3.37],
  [6, 3.15],
  [7, 3.0],
  [8, 2.9],
  [9, 2.83],
  [10, 2.77],
  [15, 2.61],
  [20, 2.53],
  [30, 2.46],
  [60, 2.4],
  [120, 2.36],
];

interface Cluster {
  day: number;
  sum: number;
  n: number;
}

export class Duel {
  readonly today = new Row();
  readonly challenger = new Row();
  private readonly trips = new Map<string, Cluster>();

  add(h: number, today: Estimate, other: Estimate, realSec: number, trip: string, day: number) {
    this.today.add(h, today, realSec, trip);
    this.challenger.add(h, other, realSec, trip);
    const c = rowOf(this.trips, trip, () => ({ day, sum: 0, n: 0 }));
    c.sum += Math.abs(other.etaSec - realSec) - Math.abs(today.etaSec - realSec);
    c.n++;
  }

  days(): number {
    return new Set([...this.trips.values()].map((c) => c.day)).size;
  }

  /** Mean change in absolute error (s, negative = better) and its 99 % upper bound. */
  gain(by: 'dia' | 'viagem'): { mean: number; upper: number } {
    const groups = new Map<string, Cluster>();
    for (const [trip, c] of this.trips) {
      const g = rowOf(groups, by === 'dia' ? String(c.day) : trip, () => ({
        day: 0,
        sum: 0,
        n: 0,
      }));
      g.sum += c.sum;
      g.n += c.n;
    }
    const cs = [...groups.values()];
    const n = cs.reduce((a, c) => a + c.n, 0);
    const mean = cs.reduce((a, c) => a + c.sum, 0) / n;
    const df = cs.length - 1;
    if (df < 1) return { mean, upper: Infinity };
    const ss = cs.reduce((a, c) => a + (c.sum - mean * c.n) ** 2, 0);
    const se = Math.sqrt((ss * cs.length) / df) / n;
    return { mean, upper: mean + T99.findLast(([d]) => d <= df)![1] * se };
  }
}

const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;

/** What the rule forbids in one cell; empty when it passes. */
function violations(where: string, today: Cell, other: Cell): string[] {
  const out: string[] = [];
  if (other.abs(0.9) > today.abs(0.9))
    out.push(`${where}: p90 ${today.abs(0.9)} → ${other.abs(0.9)} s`);
  if (other.early > today.early)
    out.push(`${where}: veio antes ${pct(today.early / today.n)} → ${pct(other.early / other.n)}`);
  if (other.missed > today.missed)
    out.push(
      `${where}: 60 s ou mais antes ${pct(today.missed / today.n)} → ${pct(other.missed / other.n)}`,
    );
  if (other.ranges < other.n) {
    out.push(`${where}: ${other.n - other.ranges} previsões sem faixa`);
    return out;
  }
  const claimed = other.levelSum / other.n;
  const inside = other.inside / other.n;
  const before = other.beforeRange / other.n;
  if (inside < claimed - RANGE_UNDER || inside > claimed + RANGE_OVER)
    out.push(`${where}: faixa promete ${pct(claimed)}, contém ${pct(inside)}`);
  if (before > (1 - claimed) / 2 + RANGE_UNDER)
    out.push(`${where}: antes da faixa ${pct(before)}, promete ${pct((1 - claimed) / 2)}`);
  return out;
}

export interface Decision {
  verdict: Verdict;
  trips: number;
  days: number;
  gain: { mean: number; upper: number };
  reasons: string[];
}

export function decide(duel: Duel, mode: Split['mode']): Decision {
  const trips = duel.today.all.trips.size;
  const days = duel.days();
  const gain = duel.gain(mode === 'dias' ? 'dia' : 'viagem');
  const base = { trips, days, gain };
  if (trips < MIN_TRIPS || (mode === 'dias' && days < MIN_TEST_DAYS))
    return { ...base, verdict: 'poucos dados', reasons: [`${trips} viagens, ${days} dias`] };
  const reasons = violations('total', duel.today.all, duel.challenger.all);
  HORIZONS.forEach(({ label }, h) => {
    const today = duel.today.byHorizon[h]!;
    if (today.trips.size >= MIN_TRIPS)
      reasons.push(...violations(label, today, duel.challenger.byHorizon[h]!));
  });
  if (reasons.length) return { ...base, verdict: 'perde', reasons };
  if (gain.upper >= 0)
    return { ...base, verdict: 'empata', reasons: ['ganho não distinguível do acaso'] };
  return { ...base, verdict: 'vence', reasons: [] };
}
