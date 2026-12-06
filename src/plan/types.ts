/**
 * Types of the "Como chegar" transit router (`src/plan`). Every duration here is an estimate;
 * each carries the basis it rests on so the UI never presents it as official or live.
 */
import type { Confidence, Sentido } from '../core/types';
import type { Schedules } from '../data/codec';

export interface LatLng {
  lat: number;
  lng: number;
}

/** Walking model: straight-line distance times `detourFactor`, at `speedMps`. */
export interface WalkParams {
  /** Street distance over straight-line distance. Default 1.3. */
  detourFactor: number;
  /** Default 1.2 m/s (4.3 km/h, an adult walking in heat with a bag). */
  speedMps: number;
}

/**
 * Learned in-vehicle pace per trajeto. `SpeedModel` in `src/engine/model.ts` satisfies it:
 * seconds to ride from `fromM` to `toM` along the trajeto, and how many learned traversals back
 * that number (0 = only the prior).
 */
export interface RidePaceModel {
  remaining(
    trajetoId: string,
    fromM: number,
    toM: number,
    nowMs: number,
  ): { sec: number; learnedN: number };
}

/** Sources of in-vehicle time, best first. Any may be absent. */
export interface PlanPace {
  model?: RidePaceModel;
  /** Schedule pace prior (s/m per trajeto), from `pacePriorFromSchedules` in `src/engine`. */
  prior?: ReadonlyMap<string, number>;
}

/**
 * Where an in-vehicle time comes from:
 * - `aprendido`: the engine's speed model, learned from buses seen on this stretch.
 * - `tabela`: the trajeto's median planned trip time over its length (timetable pace).
 * - `padrao`: a flat default speed (18 km/h); nothing better was known.
 */
export type RideBasis = 'aprendido' | 'tabela' | 'padrao';

/**
 * Where a waiting time comes from:
 * - `intervalo-tabela`: half the planned interval between buses at that hour.
 * - `proxima-tabela`: few buses that hour; time until the next planned one.
 * - `desconhecido`: no timetable for this trajeto (or none loaded): a fixed penalty.
 */
export type WaitBasis = 'intervalo-tabela' | 'proxima-tabela' | 'desconhecido';

export interface WalkLeg {
  kind: 'walk';
  from: LatLng;
  to: LatLng;
  /** Stop ids at the ends, null for the rider's origin or destination. */
  fromStopId: string | null;
  toStopId: string | null;
  /** Estimated street metres (straight line times the detour factor). */
  distanceM: number;
  durationS: number;
}

export interface RideLeg {
  kind: 'ride';
  lineId: string;
  lineNumber: string;
  lineName: string;
  trajetoId: string;
  sentido: Sentido;
  headsign: string;
  boardStopId: string;
  alightStopId: string;
  /** Ordered stop ids ridden, board and alight included. */
  stopIds: string[];
  /** Stops after boarding up to and including the alighting stop. */
  stopsCount: number;
  distanceM: number;
  /** Estimated in-vehicle seconds. */
  ridingS: number;
  ridingBasis: RideBasis;
  /** Estimated wait at the boarding stop, used for ranking only (see `waitBasis`). */
  waitS: number;
  waitBasis: WaitBasis;
  /** Planned buses per hour at the boarding stop around boarding time, null when unknown. */
  busesPerHour: number | null;
  /** The ride passes the terminal of a circular trajeto (the bus may stand there a while). */
  passesTerminal: boolean;
  /** The trajeto's stop data is known to be inconsistent; times on it are rougher. */
  suspectTrajeto: boolean;
  /** Flat [lng, lat, ...] of the shape between the two stops, for drawing. */
  shape: number[];
  /**
   * True when `shape` is straight segments from stop to stop, because the trajeto's stops sit off
   * its shape on this stretch (see `shapeUnusable`); draw it, but not as the street path.
   */
  shapeEstimated: boolean;
}

export type Leg = WalkLeg | RideLeg;

export interface ItineraryTotals {
  /** Estimated door-to-door seconds: walks, waits, rides and transfer time. */
  durationS: number;
  walkM: number;
  walkS: number;
  waitS: number;
  rideS: number;
  transfers: number;
}

export interface Itinerary {
  legs: Leg[];
  totals: ItineraryTotals;
  /** Ranking cost (seconds, walking and transfers weighted); lower is better. Not a duration. */
  cost: number;
  /** True when this is the walk-only itinerary. */
  walkOnly: boolean;
}

/**
 * Why no bus trip was found:
 * - `sem-ponto-na-origem`: no stop within the walking limit of the origin.
 * - `sem-ponto-no-destino`: no stop within the walking limit of the destination.
 * - `sem-conexao`: stops exist at both ends but no line connects them within the transfer limit.
 * - `sem-servico-no-horario`: a connection exists but no planned bus runs on it in the next hours.
 */
export type NoRouteReason =
  'sem-ponto-na-origem' | 'sem-ponto-no-destino' | 'sem-conexao' | 'sem-servico-no-horario';

export interface PlanResult {
  /** Ranked bus itineraries (and the walk-only one when the destination is within reach on foot). */
  itineraries: Itinerary[];
  /**
   * Set when nothing was found (no bus itinerary and the destination is beyond walking). The UI
   * can offer to raise `maxWalkM` or `maxTransfers`.
   */
  noRoute: NoRouteReason | null;
  /** Straight-line metres origin → destination and the walk-only estimate. */
  directM: number;
  directWalkM: number;
  accessStops: number;
  egressStops: number;
}

export interface PlanQuery {
  from: LatLng;
  to: LatLng;
  departAtMs: number;
  /** Walking limit at each end, street metres. Default 800. */
  maxWalkM?: number;
  /** Default 1; 2 is supported. */
  maxTransfers?: number;
  /** Maximum itineraries returned (walk-only included). Default 5. */
  limit?: number;
  walk?: Partial<WalkParams>;
  pace?: PlanPace;
  /** Timetables; without them every wait is `desconhecido`. */
  schedules?: Schedules | null;
}

export interface ServingOption {
  lineId: string;
  lineNumber: string;
  trajetoId: string;
  headsign: string;
  sentido: Sentido;
  /** Where to get off this line: at the destination end, or at the transfer. */
  alightStopId: string;
  needsTransfer: boolean;
  /** Lines taken after the transfer, in order (empty when direct). */
  thenLineNumbers: string[];
  /** Estimated door-to-door seconds through this option (estimate, see `Itinerary`). */
  durationS: number;
}

export interface ServingStop {
  stopId: string;
  /** Estimated street metres from `near` to the stop. */
  walkM: number;
  /** Lines from this stop that reach the destination, best first; one entry per line. */
  options: ServingOption[];
}

export interface ServingQuery {
  near: LatLng;
  to: LatLng;
  departAtMs: number;
  maxWalkM?: number;
  maxTransfers?: number;
  walk?: Partial<WalkParams>;
  pace?: PlanPace;
  schedules?: Schedules | null;
}

export interface ServingResult {
  stops: ServingStop[];
  noRoute: NoRouteReason | null;
}

/** One upcoming bus at a boarding stop. Live and planned are separate types and never mixed. */
export interface LiveDeparture {
  vehicleId: string;
  prefixo: string;
  /** Seconds from `nowMs` until the bus reaches the stop (engine ETA). */
  etaS: number;
  confidence: Confidence;
  /** Whether the rider reaches the stop before this bus, by the walking estimate. */
  catchable: boolean;
}

export interface PlannedDeparture {
  /** Planned pass at the stop, ms epoch. Only exact at the trajeto's first stop. */
  atMs: number;
  /** True at the first stop (timetable time); false elsewhere (estimate by distance). */
  atFirstStop: boolean;
  catchable: boolean;
}

export type Departures =
  | { kind: 'ao-vivo'; items: LiveDeparture[] }
  | { kind: 'programado'; items: PlannedDeparture[] }
  /** The timetable has no bus here within `NOT_RUNNING_H`; `nextAtMs` is the next planned pass. */
  | { kind: 'fora-de-hora'; nextAtMs: number; tomorrow: boolean }
  | { kind: 'sem-dados' };

export interface TimeRange {
  earliestMs: number;
  latestMs: number;
}

export interface RideLegLive {
  /** Index of the ride leg in `Itinerary.legs`. */
  legIndex: number;
  departures: Departures;
  /** When the rider is expected to board. */
  boardAt: TimeRange;
}

export interface LiveItinerary {
  itinerary: Itinerary;
  rides: RideLegLive[];
  /**
   * Expected arrival at the destination. On the timetable it is anchored on the next planned
   * departure the rider can catch, so its width is only the measured ride-time error.
   */
  arriveAt: TimeRange;
  /** Point estimate of the arrival (every leg at its estimate), shown with "~". */
  arriveEstMs: number;
  /**
   * `ao-vivo` when every ride's boarding rests on a live bus, `programado` when any rests on the
   * timetable, `estimado` when any rests on neither.
   */
  basis: 'ao-vivo' | 'programado' | 'estimado';
}
