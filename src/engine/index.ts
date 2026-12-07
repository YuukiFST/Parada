import type { CreateEngine } from '../core/contracts';
import type { Network } from '../core/types';
import { createEngineImpl, type EngineOptions, type EngineWithModel } from './engine';

export type { EngineOptions, EngineWithModel } from './engine';
export type { StretchPace, StretchProfile, StretchTimes } from './stretch';
export { pacePriorFromSchedules } from './prior';
export { matchToTrajeto } from './match';
export { DEFAULT_INFER_PARAMS, type InferParams } from './infer';

/**
 * Create the precision engine (map-matching, prediction, ETA) for a network.
 *
 * Allocation contract: `views()` returns the same array on every call and every
 * `VehicleView` (with its `match`) is a per-vehicle object mutated in place by
 * `views()`/`view()`. Copy what you keep across frames.
 *
 * The returned object is an {@link EngineWithModel}: it also exposes `exportModel()` /
 * `importModel(json)` to persist the learned speed model (and the vehicle → line table used by
 * trajeto inference), `fixMatch(id)` and `trajetoOf(id)`.
 */
export const createEngine: (network: Network, options?: EngineOptions) => EngineWithModel =
  createEngineImpl satisfies CreateEngine;
