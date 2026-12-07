export type Sentido = 'ida' | 'volta' | 'unico';

export interface Line {
  id: string; // upstream line id
  numero: string; // public number, e.g. "007"
  nome: string; // description without the number prefix
  trajetoIds: string[];
}

export interface Stop {
  id: string;
  nome: string;
  lat: number;
  lng: number;
  trajetoIds: string[]; // every trajeto serving this stop
}

export interface TrajetoStop {
  stopId: string;
  distM: number; // distance from trajeto start along the shape, metres, non-decreasing
}

export interface Trajeto {
  id: string;
  lineId: string;
  sentido: Sentido;
  headsign: string; // destination text shown to riders
  shape: number[]; // flat [lng0, lat0, lng1, lat1, ...]
  cumM: number[]; // cumulative metres per shape vertex, cumM[0] = 0
  lengthM: number;
  stops: TrajetoStop[]; // in travel order
}

export interface Network {
  builtAt: string; // ISO timestamp
  lines: Line[];
  stops: Stop[];
  trajetos: Trajeto[];
  lineById: Map<string, Line>;
  stopById: Map<string, Stop>;
  trajetoById: Map<string, Trajeto>;
}

/** One raw GPS report, normalised from the upstream payload. */
export interface VehicleFix {
  id: string;
  prefixo: string; // fleet number painted on the bus
  lat: number;
  lng: number;
  headingDeg: number | null; // 0..360, 0 = north
  speedKmh: number | null; // null = not reported (unknown), 0 = stopped
  transmittedAt: number; // ms epoch in the DEVICE clock domain (server time minus estimated offset)
  receivedAt: number; // ms epoch, device clock; same clock as the nowMs passed to the engine
  lineId: string | null;
  lineNumber: string | null;
  trajetoId: string | null;
  sentido: Sentido | null;
  progressPct: number | null; // upstream 0..100 along trajeto
  passengers: number | null;
  empresa?: string | null; // short company code (src/realtime/wire.ts, COMPANIES)
  etaByStopSec: Record<string, number>; // upstream forecast per stopId, seconds from transmittedAt
  ignition: boolean;
  offRoute: boolean;
  offline: boolean;
}

/** Position of a vehicle snapped to its trajeto shape. */
export interface MatchedPosition {
  trajetoId: string;
  distM: number; // metres from trajeto start
  lat: number;
  lng: number;
  bearingDeg: number; // direction of travel along the shape
  offsetM: number; // lateral distance GPS -> shape
}

export type Confidence = 'alta' | 'media' | 'baixa';

/**
 * How far the map can trust where a vehicle is drawn (`VehicleView.displayState`).
 * - `on-route`: snapped to its trajeto and moved along it between fixes.
 * - `uncertain`: snapped to its trajeto at the reported point but not moved: its direction is
 *   not known yet (first fix on a stretch the shape runs both ways), it moves against every
 *   trajeto of its line (left out of arrivals), or its latest fix implied an impossible jump and
 *   is held until the next fix confirms it.
 * - `off-route`: has a trajeto but its last fix is farther than the match limit (60 m) from it:
 *   drawn at the reported position, never moved along the shape, left out of arrivals.
 * - `unassigned`: no trajeto known: drawn at the reported position.
 * - `stale`: last fix older than 180 s: drawn where it was last placed, no longer moved.
 */
export type DisplayState = 'on-route' | 'uncertain' | 'off-route' | 'unassigned' | 'stale';

/** Engine output for rendering at a given instant. */
export interface VehicleView {
  fix: VehicleFix;
  match: MatchedPosition | null; // predicted position at render time; null when unassigned or off route
  lat: number; // predicted position at render time
  lng: number;
  bearingDeg: number | null;
  ageSec: number; // now - transmittedAt
  stale: boolean;
  /**
   * Set when the engine uses a trajeto other than the feed's: inferred from movement (the feed
   * gave none), or the opposite sibling when the bus moves against the feed's direction label
   * (`fix.trajetoId` then still holds the label). `match` refers to it.
   */
  inferredTrajetoId?: string | null;
  /** How far the drawn position can be trusted (see DisplayState); absent from engines that predate it. */
  displayState?: DisplayState;
  /**
   * Lateral distance (m) of the last fix from the vehicle's trajeto shape: small when on route,
   * the size of the detour when off route; null when there is no trajeto, or the shape is more
   * than 2 km away.
   */
  offsetM?: number | null;
}

export interface Arrival {
  vehicleId: string;
  prefixo: string;
  lineId: string;
  lineNumber: string;
  trajetoId: string;
  headsign: string;
  stopId: string;
  etaSec: number;
  distM: number; // remaining distance along the shape
  confidence: Confidence;
  source: 'modelo' | 'operadora' | 'combinado';
  passengers: number | null;
}

export type FeedStatus = 'connecting' | 'live' | 'reconnecting' | 'offline' | 'paused';
