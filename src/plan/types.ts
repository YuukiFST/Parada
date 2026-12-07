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
export type WaitBasis =
  | 'intervalo-tabela'
  | 'proxima-tabela'
  | 'desconhecido'
  /**
   * The timetable has no departure the rider reaches in the next hours, but a bus on the road on
   * this trajeto reaches the stop after the rider (its live position and the router's pace). See
   * `RideLeg.afterTimetable` for whether its line was reported or inferred.
   */
  | 'onibus-na-rua';

/**
 * A ride that rests on a bus still on the road after the timetable's last departure:
 * - `linha-informada`: the feed reported the bus's line; its departure may be live (`Eta`).
 * - `linha-provavel`: the engine inferred the line from movement; never a live departure, at most
 *   "linha provável" with "~" (AGENTS.md, precision invariants).
 */
export type AfterTimetable = 'linha-informada' | 'linha-provavel';

/**
 * A bus on the road, for trips past the timetable. The caller builds it from the engine's views:
 * only buses drawn `on-route` (not stale, not off their trajeto), so the 60 m and 180 s rules of
 * arrivals hold here too.
 */
export interface LiveBus {
  vehicleId: string;
  /** The trajeto the bus is matched to (the engine's inferred one when it inferred it). */
  trajetoId: string;
  /** Metres along that trajeto at the plan's departure time (`VehicleView.match.distM`). */
  distM: number;
  /** True when the feed reported the line; false when the engine inferred it. */
  lineReported: boolean;
}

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
  /**
   * Set when no planned departure is left that the rider reaches and the ride rests on a bus on
   * the road instead (`waitBasis` is then `onibus-na-rua`); null on the timetable.
   */
  afterTimetable: AfterTimetable | null;
  /** Planned buses per hour at the boarding stop around boarding time, null when unknown. */
  busesPerHour: number | null;
  /**
   * The ride passes the terminal: of a circular trajeto (the bus may stand there a while), or a
   * turn where the timetable has the same bus go straight on as the other direction. `trajetoId`,
   * `sentido` and `headsign` are the boarded direction's.
   */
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
  /**
   * True when a ride rests on a bus whose line the engine inferred (`afterTimetable` is
   * `linha-provavel`): the option is "provável" and must say so; no live departure on it.
   */
  provavel: boolean;
}

/**
 * Set on a result planned for the next service because no bus runs on any connection tonight
 * (and none is on the road). Bus itineraries in it are planned from `departAtMs`; the walk-only
 * one, when listed, leaves now.
 */
export interface NextService {
  /** When the bus itineraries were planned from (just before the first of them leaves), ms. */
  departAtMs: number;
  /** Earliest first boarding among the bus itineraries, ms: "primeira saída amanhã às 05:12". */
  firstDepartureMs: number;
  /** The next service is on the next local day (false between midnight and its start). */
  tomorrow: boolean;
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
  /** Set when the bus itineraries are for the next service (`PlanQuery.nextDay`); else null. */
  nextService: NextService | null;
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
  walk?: Partial<WalkParams>;
  pace?: PlanPace;
  /** Timetables; without them every wait is `desconhecido`. */
  schedules?: Schedules | null;
  /**
   * Buses on the road at `departAtMs`. A trajeto whose timetable is over for the hour stays
   * usable while one of them still reaches the boarding stop after the rider. Without it, past the
   * timetable nothing runs.
   */
  live?: { buses: readonly LiveBus[] };
  /**
   * When no bus runs on any connection now (and none is on the road), plan for the next service
   * instead and set `PlanResult.nextService`. Default false (the result then says
   * `sem-servico-no-horario`).
   */
  nextDay?: boolean;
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
  /** Early end of its measured range: what catching it and "Saia em" go by. */
  earliestS: number;
  confidence: Confidence;
  /** The rider is at the stop, even walking slowly, before the bus may come at the earliest. */
  catchable: boolean;
}

/**
 * A bus on the road whose line the engine inferred, reaching the boarding stop: an approximate
 * time, shown with "~" and "linha provável", never as `Eta`.
 */
export interface ProbableDeparture {
  vehicleId: string;
  prefixo: string;
  /** Approximate seconds from `nowMs` until the bus reaches the stop. */
  approxS: number;
  earliestS: number;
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
  /** Past the timetable, buses with an inferred line only ("linha provável"). */
  | { kind: 'provavel'; items: ProbableDeparture[] }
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
   * timetable, `provavel` when any rests on an inferred-line bus (and none on nothing),
   * `estimado` when any rests on neither.
   */
  basis: 'ao-vivo' | 'programado' | 'provavel' | 'estimado';
  /**
   * Set when the first ride has no bus until a later service (`fora-de-hora`: tonight's timetable
   * is over): the rider waits until `departureMs`, and that wait is not part of the trip.
   * `enrichWithLive` always sets it and `tripS`; both are optional only so values built by hand
   * (the UI's walk-only option) still type-check until they set them too.
   */
  startsLater?: { departureMs: number; leaveAtMs: number; tomorrow: boolean } | null;
  /**
   * The trip's duration range in seconds, from leaving the origin to arriving. With
   * `startsLater` it starts at `leaveAtMs` (the overnight wait is excluded); otherwise at `nowMs`.
   */
  tripS?: { lo: number; hi: number };
}
