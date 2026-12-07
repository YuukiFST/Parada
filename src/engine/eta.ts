import type { Arrival, Confidence } from '../core/types';
import type { SpeedModel } from './model';
import type { VState } from './state';
import {
  BLEND_HALF_N,
  BLEND_MAX_MODEL_WEIGHT,
  BLEND_MIN_MODEL_N,
  MATCH_MAX_OFFSET_M,
  STALE_AFTER_S,
} from './params';

export function confidenceOf(
  ageSec: number,
  offsetM: number,
  learnedN: number,
  model: number,
  op: number | null,
): Confidence {
  let score = 1;
  if (ageSec > 30) score *= Math.max(0.3, 1 - (ageSec - 30) / (STALE_AFTER_S * 1.5));
  score *= 1 - 0.4 * Math.min(1, offsetM / MATCH_MAX_OFFSET_M);
  score *= 0.6 + 0.4 * Math.min(1, learnedN / 2);
  if (op !== null) {
    const disagree = Math.abs(model - op) / Math.max(60, 0.3 * Math.max(model, op));
    score *= disagree <= 1 ? 1 : Math.max(0.5, 1 / disagree);
  }
  if (ageSec > STALE_AFTER_S) score = Math.min(score, 0.3);
  return score >= 0.7 ? 'alta' : score >= 0.45 ? 'media' : 'baixa';
}

/**
 * Never 'alta' from an inferred trajeto, nor from a bus seen at one position only: what was learned
 * in an earlier session says nothing of how this bus is moving now.
 */
export function capConfidence(s: VState, c: Confidence): Confidence {
  return (s.inferred || s.histT.length < 2) && c === 'alta' ? 'media' : c;
}

export interface EtaResult {
  eta: number;
  source: Arrival['source'];
  modelEta: number;
  op: number | null;
  learnedN: number;
}

/** ETA (s from nowMs) of a matched vehicle at predicted distM `pos` to `stopDist`. */
export function etaCore(
  model: SpeedModel,
  s: VState,
  stopId: string,
  pos: number,
  stopDist: number,
  age: number,
  nowMs: number,
): EtaResult {
  const rem = model.remaining(s.trajeto!.id, pos, stopDist, nowMs);
  const modelEta = rem.sec * s.ratio;
  const opRaw = s.fix.etaByStopSec[stopId];
  const op =
    typeof opRaw === 'number' && Number.isFinite(opRaw)
      ? Math.max(0, opRaw - Math.max(0, age))
      : null;
  let eta = modelEta;
  let source: Arrival['source'] = 'modelo';
  if (op !== null) {
    if (rem.learnedN < BLEND_MIN_MODEL_N) {
      eta = op;
      source = 'operadora';
    } else {
      const w = Math.min(BLEND_MAX_MODEL_WEIGHT, rem.learnedN / (rem.learnedN + BLEND_HALF_N));
      eta = w * modelEta + (1 - w) * op;
      source = 'combinado';
    }
  }
  return { eta: Math.max(0, eta), source, modelEta, op, learnedN: rem.learnedN };
}
