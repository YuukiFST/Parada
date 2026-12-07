/**
 * Every threshold of the observation pipeline. The measurement behind each one is in
 * docs/aprendizado-observacoes.md; limits that already exist in the engine are imported from it.
 */
import { haversineM } from '../../../src/core/geo';

/** Straight-line or along-shape speed between two fixes above this is a GPS or matching jump. */
export const MAX_KMH = 80;
export const MAX_MPS = MAX_KMH / 3.6;
/** Buses report every 30 s: up to one lost report is bridged, two are not. */
export const MAX_GAP_S = 75;
/** Across a silence of the recording not even one: above this a report was lost in it. */
export const MAX_SILENCE_GAP_S = 45;
/** A fix this close (m, along the shape) to a stop is at the stop. */
export const STOP_ZONE_M = 30;
/** Consecutive fixes within this distance of the first one are the same standstill. */
export const STILL_M = 30;
/** Standing still this long between two stops is a breakdown or a break, not traffic. */
export const STANDSTILL_S = 240;
/** Near the ends of a trajeto a shorter standstill is already layover. */
export const TERMINAL_STANDSTILL_S = 90;
/** Snapshots further apart than this start a new block (fresh engine, no observation across it). */
export const BLOCK_GAP_MS = 10 * 60 * 1000;

/** Yards where buses without a line park at night (hypothesis: found in the data, not confirmed). */
export const GARAGES: readonly { name: string; lat: number; lng: number; radiusM: number }[] = [
  { name: 'Av. José Torquato', lat: -15.541, lng: -56.0636, radiusM: 130 },
  { name: 'Av. Carlos Addor', lat: -15.6121, lng: -56.0066, radiusM: 130 },
  { name: 'Rod. Palmiro Paes de Barros', lat: -15.6514, lng: -56.0542, radiusM: 250 },
  { name: 'R. do Contorno', lat: -15.58, lng: -56.0913, radiusM: 100 },
  { name: 'Av. Castelo Branco', lat: -15.6612, lng: -56.1337, radiusM: 100 },
];

export const inGarage = (lat: number, lng: number): boolean =>
  GARAGES.some((g) => haversineM(lat, lng, g.lat, g.lng) <= g.radiusM);

/** Distinct buses in a row that make a detour event, and the longest wait between two of them. */
export const EVENT_MIN_BUSES = 2;
export const EVENT_WINDOW_S = 3 * 3600;
/** Two buses took the same detour when every fix of one is this close to the other's path. */
export const EVENT_PATH_M = 150;

/** Line-unknown matching: a bus follows a path while it stays this close to it. */
export const PATH_OFFSET_M = 25;
/** A path this long is trusted to time stretches… */
export const PATH_MIN_FIXES = 12;
export const PATH_MIN_TRAVEL_M = 3000;
/** …and one this long is enough to contradict it. */
export const RIVAL_MIN_FIXES = 4;
export const RIVAL_MIN_TRAVEL_M = 600;
