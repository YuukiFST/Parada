/** Error statistics that grow with the number of distinct errors, not of predictions. */
import type { Estimate } from './types';

/** Minutes ahead, in seconds: what today's screen says for errors, the real lead for coverage. */
export const HORIZONS = [
  { label: '0–2 min', lo: 0, hi: 120 },
  { label: '2–5 min', lo: 120, hi: 300 },
  { label: '5–10 min', lo: 300, hi: 600 },
  { label: '10–20 min', lo: 600, hi: 1200 },
  { label: '> 20 min', lo: 1200, hi: Infinity },
] as const;
export const horizonOf = (sec: number): number => HORIZONS.findIndex((h) => sec < h.hi);
/** A bus this much earlier than predicted leaves without a rider who trusted the number. */
export const MISS_SEC = 60;

/** A rider told a time waits this much longer. */
const LATE_SEC = 120;
/** Passed longer ago than the truth can be wrong by (two fixes about 30 s apart). */
const GONE_SEC = 30;

/** Signed error = predicted − real, in seconds: positive when the bus came earlier than predicted. */
export class Cell {
  n = 0;
  early = 0;
  missed = 0;
  late = 0;
  /** Already gone when the number was on screen. */
  gone = 0;
  ranges = 0;
  inside = 0;
  beforeRange = 0;
  widthSum = 0;
  levelSum = 0;
  readonly trips = new Set<string>();
  private readonly hist = new Map<number, number>();

  add(e: Estimate, realSec: number, trip: string): void {
    const err = Math.round(e.etaSec - realSec);
    this.n++;
    this.hist.set(err, (this.hist.get(err) ?? 0) + 1);
    this.trips.add(trip);
    if (err > 0) this.early++;
    if (err >= MISS_SEC) this.missed++;
    if (err <= -LATE_SEC) this.late++;
    if (realSec < -GONE_SEC) this.gone++;
    if (!e.range) return;
    const { lowSec, highSec, level } = e.range;
    this.ranges++;
    if (realSec < lowSec) this.beforeRange++;
    else if (realSec <= highSec) this.inside++;
    this.widthSum += highSec - lowSec;
    this.levelSum += level;
  }

  private quantile(p: number, key: (err: number) => number): number {
    const sorted = [...this.hist].map(([e, n]) => [key(e), n] as const).sort((a, b) => a[0] - b[0]);
    let left = Math.floor(p * this.n);
    for (const [v, n] of sorted) if ((left -= n) < 0) return v;
    return sorted.at(-1)?.[0] ?? NaN;
  }
  abs = (p: number): number => this.quantile(p, Math.abs);
  bias = (): number => this.quantile(0.5, (e) => e);

  summary(): Summary {
    const share = (x: number, n = this.n): number | null => (n ? x / n : null);
    return {
      n: this.n,
      trips: this.trips.size,
      p50: this.n ? this.abs(0.5) : null,
      p90: this.n ? this.abs(0.9) : null,
      bias: this.n ? this.bias() : null,
      early: share(this.early),
      missed: share(this.missed),
      late: share(this.late),
      gone: share(this.gone),
      range: this.ranges
        ? {
            n: this.ranges,
            claimed: this.levelSum / this.ranges,
            inside: this.inside / this.ranges,
            before: this.beforeRange / this.ranges,
            widthSec: this.widthSum / this.ranges,
          }
        : null,
    };
  }
}

export interface Summary {
  n: number;
  trips: number;
  p50: number | null;
  p90: number | null;
  bias: number | null;
  early: number | null;
  missed: number | null;
  late: number | null;
  gone: number | null;
  range: { n: number; claimed: number; inside: number; before: number; widthSec: number } | null;
}

/** One cell per horizon, and one over all of them. */
export class Row {
  readonly all = new Cell();
  readonly byHorizon = HORIZONS.map(() => new Cell());
  add(horizon: number, e: Estimate, realSec: number, trip: string): void {
    this.all.add(e, realSec, trip);
    this.byHorizon[horizon]!.add(e, realSec, trip);
  }
}

export const rowOf = <K, T>(rows: Map<K, T>, key: K, make: () => T): T => {
  const found = rows.get(key);
  if (found !== undefined) return found;
  const made = make();
  rows.set(key, made);
  return made;
};
