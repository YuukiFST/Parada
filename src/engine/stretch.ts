import { MODEL_SEGMENT_M, RECENT_PACE_MAX_AGE_MS, RECENT_PACE_PRIOR_N } from './params';

/** Measured pace over one stretch of a trajeto, for the hour and day type of `nowMs`. */
export interface StretchProfile {
  /** Seconds per metre, stops included: the fast tenth, the median and the slow tenth. */
  p10: number;
  p50: number;
  p90: number;
  /** Passages behind the numbers. */
  n: number;
}

/** What buses took over one stretch just now ("ritmo de agora"). */
export interface StretchPace {
  /** Seconds per metre, stops included. */
  pace: number;
  /** Passages behind it. */
  n: number;
  /** Epoch ms of the newest passage, device clock. */
  atMs: number;
}

/**
 * Where learned times enter the engine (`EngineWithModel.setStretchTimes`). Both lookups get a
 * stretch [fromM, toM) of 200 m along the trajeto (the last one may pass its end), are called for
 * every stretch of every prediction (keep them to an array read) and return null where nothing was
 * measured. The caller fetches, validates and expires the data; the engine only asks.
 */
export interface StretchTimes {
  profile?(trajetoId: string, fromM: number, toM: number, nowMs: number): StretchProfile | null;
  recent?(trajetoId: string, fromM: number, toM: number, nowMs: number): StretchPace | null;
}

/**
 * Prior pace (s/m) of segment `k`: the profile's median in place of `fallback` (the trajeto's own
 * pace), moved toward the recent pace by its number of passages.
 */
export function stretchPace(
  times: StretchTimes,
  trajetoId: string,
  k: number,
  nowMs: number,
  fallback: number,
): number {
  const from = k * MODEL_SEGMENT_M;
  const to = from + MODEL_SEGMENT_M;
  const base = times.profile?.(trajetoId, from, to, nowMs)?.p50 ?? fallback;
  const recent = times.recent?.(trajetoId, from, to, nowMs);
  if (!recent || nowMs - recent.atMs > RECENT_PACE_MAX_AGE_MS) return base;
  return (recent.n * recent.pace + RECENT_PACE_PRIOR_N * base) / (recent.n + RECENT_PACE_PRIOR_N);
}
