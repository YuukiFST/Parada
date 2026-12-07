/**
 * What a predictor is, for the arrival scoreboard (scripts/eval/previsoes.ts).
 *
 * A challenger module exports `default` (or `predictor`) as a `Predictor`. The harness owns time:
 * it reads one recorded response, hands it over, asks for predictions, and only then reads the
 * next one, so nothing a predictor receives can postdate `query.now`. What it may keep from other
 * days reaches it through `learn` only, and the harness decides which records those are
 * (./split.ts). Objects received are frozen or copies; the ground truth is never passed.
 */
import type { Confidence, VehicleFix } from '../../../src/core/types';
import type { DecodedNetwork, Schedules } from '../../../src/data/codec';

export interface World {
  net: DecodedNetwork;
  schedules: Schedules;
}

/** One feed response as the app hands it to the engine. */
export interface FeedStep {
  readonly T: number;
  /** First response of a session: the whole fleet. Null afterwards. */
  readonly snapshot: readonly Readonly<VehicleFix>[] | null;
  readonly upserts: readonly Readonly<VehicleFix>[];
  readonly removals: readonly string[];
}

/** A live arrival the app shows at `now`: a bus whose line the feed reported, and a stop ahead. */
export interface Query {
  readonly now: number;
  readonly vehicleId: string;
  readonly lineId: string;
  readonly trajetoId: string;
  readonly stopId: string;
  readonly stopDistM: number;
  /** Where the engine places the bus along the trajeto at `now`. */
  readonly posM: number;
  readonly fixAgeSec: number;
  readonly fix: Readonly<VehicleFix>;
  /** 0 for the soonest bus of this trajeto at this stop, 1 for the next one. */
  readonly order: number;
  /** Today's prediction and the trust level the screen gives it. */
  readonly todaySec: number;
  readonly trust: Confidence;
}

export interface Estimate {
  /** Seconds from `query.now`. */
  etaSec: number;
  /** The range to show, and the share of arrivals it claims to contain (0.8 = 8 in 10). */
  range?: { lowSec: number; highSec: number; level: number };
}

/** A live session: from the first response after a pause (or 03:00) to the next pause. */
export interface Session {
  observe?(step: FeedStep): void;
  /** Null: no prediction of its own, the app keeps today's. */
  predict(query: Query): Estimate | null;
}

export interface Learner {
  /** Training records in time order. Never called while a session is being scored. */
  learn(step: FeedStep): void;
}

export interface Predictor<L extends Learner = Learner> {
  name: string;
  createLearner?(world: World): L;
  createSession(world: World, learned: L | null): Session;
}
