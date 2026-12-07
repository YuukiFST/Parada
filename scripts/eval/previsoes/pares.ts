/** Every settled arrival with each predictor's answer, kept row by row for paired statistics. */
import { Score, replay } from './run.ts';
import { listRecordings, records } from './stream.ts';
import type { Query, Predictor } from './types';

export interface Pair {
  trip: string;
  trust: Query['trust'];
  /** Seconds from the prediction until the bus passed. */
  real: number;
  /** What each predictor said, in their order. */
  said: (number | null)[];
}

class Pairs extends Score {
  readonly pairs: Pair[] = [];
  override settled(...[p, outcome, at]: Parameters<Score['settled']>): void {
    if (outcome !== 'chegou') return;
    this.pairs.push({
      trip: p.trip,
      trust: p.query.trust,
      real: (at - p.query.now) / 1000,
      said: p.estimates.map((e) => e?.etaSec ?? null),
    });
  }
}

export async function pairsOf(
  paths: readonly string[],
  predictors: readonly Predictor[],
): Promise<Pair[]> {
  const score = new Pairs(
    predictors.map((p) => p.name),
    null,
  );
  await replay(records(await listRecordings(paths)), predictors, score);
  return score.pairs;
}

export const share = <T>(list: readonly T[], test: (x: T) => boolean): number =>
  list.length ? list.filter(test).length / list.length : NaN;

export function quantile(values: readonly number[], p: number): number {
  const s = Float64Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN;
}
