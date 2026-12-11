/**
 * The minutes a live prediction may claim. A single number only where the engine's measured error
 * allows one; past that, the range that held about 8 in 10 arrivals ("6 a 9 min"). The table comes
 * from recordings (`pnpm eval:faixas`, docs/avaliacao-previsoes.md, "Faixa na tela"). Pure.
 */
import { FAIXAS, type Faixa } from './faixas';
import type { Confidence } from '../core/types';
import type { PredictionTrust } from './vehicles';

export interface EtaRange {
  /** Whole minutes; 0 reads "até N min". */
  lowMin: number;
  highMin: number;
}

const faixaOf = (level: Confidence): Faixa => (level === 'baixa' ? FAIXAS.baixa : FAIXAS.normal);

/** Seconds to take off and add at `sec`: linear between knots, proportional past the last one. */
function marginsAt(knots: Faixa['knots'], sec: number): [early: number, late: number] {
  const i = knots.findIndex((k) => k[0] >= sec);
  const b = knots[i < 0 ? knots.length - 1 : i]!;
  if (i < 0) return [(b[1] * sec) / b[0], (b[2] * sec) / b[0]];
  const a = knots[i - 1];
  if (!a) return [b[1], b[2]];
  const f = (sec - a[0]) / (b[0] - a[0]);
  return [a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
}

/** The range shown for a prediction of `sec`, or null where one number is sound. */
export function rangeIn(faixa: Faixa, sec: number): EtaRange | null {
  if (!(sec >= faixa.fromSec) || !Number.isFinite(sec)) return null;
  const [early, late] = marginsAt(faixa.knots, sec);
  const lowMin = Math.max(0, Math.floor((sec - early) / 60));
  return { lowMin, highMin: Math.max(lowMin + 1, Math.ceil((sec + late) / 60)) };
}

export const etaRange = (sec: number, trust: PredictionTrust): EtaRange | null =>
  rangeIn(faixaOf(trust.level), sec);

/**
 * The soonest the screen says the bus may come: what a stop sorts its buses by.
 */
export function earliestSec(sec: number, trust: PredictionTrust): number {
  const r = etaRange(sec, trust);
  return r ? r.lowMin * 60 : sec;
}

/**
 * Seconds between which the bus is expected, for what rests on catching it ("Como chegar", "Saia
 * em"): the range on screen, or the measured margins where the screen shows one number.
 */
export function etaBounds(sec: number, level: Confidence): { loS: number; hiS: number } {
  const faixa = faixaOf(level);
  const r = rangeIn(faixa, sec);
  if (r) return { loS: r.lowMin * 60, hiS: r.highMin * 60 };
  const [early, late] = marginsAt(faixa.knots, sec);
  return { loS: Math.max(0, sec - early), hiS: sec + late };
}
