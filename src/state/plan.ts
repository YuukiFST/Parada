/**
 * Pure rules of the "Como chegar" views (docs/DESIGN-COMO-CHEGAR.md): option keys, duration and
 * walking copy, and which step a rider following a trip is on.
 * Imported only by the lazy trip chunk (src/ui/trip/).
 */
import type { Itinerary, RideLeg } from '../plan/types';
import { NBSP } from './format';

/** `opcao` of the walk-only itinerary. */
export const WALK_KEY = 'a-pe';

export const ridesOf = (it: Pick<Itinerary, 'legs'>): RideLeg[] =>
  it.legs.filter((l): l is RideLeg => l.kind === 'ride');

/**
 * Stable across reloads: each ride as `<trajetoId>~<boardStopId>~<alightStopId>`, joined by `+`;
 * `a-pe` for walking.
 */
export function optionKey(it: Pick<Itinerary, 'legs' | 'walkOnly'>): string {
  if (it.walkOnly) return WALK_KEY;
  return ridesOf(it)
    .map((r) => `${r.trajetoId}~${r.boardStopId}~${r.alightStopId}`)
    .join('+');
}

/** One row of the trip list, with what ordering needs. Durations in seconds from now. */
export interface OptionOrder {
  key: string;
  walkOnly: boolean;
  transfers: number;
  walkM: number;
  /** Estimated door-to-door range. */
  loS: number;
  hiS: number;
  /** First ride's line and boarding stop (dedup), empty for walking. */
  firstLine: string;
  boardStopId: string;
}

/** Whole minutes of a range: the lower end down, the upper end up, at least 1. */
export function rangeMin(loS: number, hiS: number): [number, number] {
  const lo = Math.max(1, Math.floor(loS / 60));
  return [lo, Math.max(lo, Math.ceil(hiS / 60))];
}

/** "32–45 min", or "~35 min" when the range is under 3 min wide. Never a bare number. */
export function durationText(loS: number, hiS: number): string {
  const [lo, hi] = rangeMin(loS, hiS);
  if (hi - lo < 3) return `~${Math.round((lo + hi) / 2)}${NBSP}min`;
  return `${lo}–${hi}${NBSP}min`;
}

/** Spoken form of `durationText`: "de 32 a 45 minutos", "cerca de 35 minutos". */
export function durationSpoken(loS: number, hiS: number): string {
  const [lo, hi] = rangeMin(loS, hiS);
  if (hi - lo < 3) return `cerca de ${Math.round((lo + hi) / 2)} minutos`;
  return `de ${lo} a ${hi} minutos`;
}

/**
 * A stop's name after the word "ponto": some upstream names start with it ("Ponto próx. BR-163"),
 * which read "do ponto Ponto próx. BR-163".
 */
export const stopRest = (name: string): string => name.replace(/^ponto\s+/i, '');

/** Walking minutes, rounded up: a walk is never shorter than said. */
export const walkMin = (s: number): number => Math.max(1, Math.ceil(s / 60));

/** "~18 min": a ride time is an estimate by rule. */
export const rideText = (s: number): string => `~${Math.max(1, Math.round(s / 60))}${NBSP}min`;

/** "localização aproximada (±250 m)" when worse than 200 m (rounded to 50 m), else null. */
export function accuracyText(accuracyM: number): string | null {
  if (!(accuracyM > 200)) return null;
  return `localização aproximada (±${Math.round(accuracyM / 50) * 50}${NBSP}m)`;
}

/** "faltam 4 pontos" / "falta 1 ponto". */
export const stopsLeftText = (n: number): string =>
  n === 1 ? 'falta 1 ponto' : `faltam ${n} pontos`;

/** "1 ônibus passa antes…" / "2 ônibus passam antes…". */
export const missedText = (n: number): string =>
  `${n}${NBSP}ônibus ${n === 1 ? 'pode' : 'podem'} passar antes de você chegar ao ponto.`;

// ---------------------------------------------------------------- distances (local frame)

const DEG = Math.PI / 180;
const KY = 111_195;
const KX = Math.cos(-15.6 * DEG) * KY;

export interface Pt {
  lat: number;
  lng: number;
}
export const distM = (a: Pt, b: Pt): number =>
  Math.hypot((a.lng - b.lng) * KX, (a.lat - b.lat) * KY);

/** Rider moved more than this from the origin used: "Você saiu do lugar usado no cálculo." */
export const MOVED_M = 150;

/** Nearest point of a flat [lng, lat, ...] polyline: metres along it and off it. */
export function projectOnto(flat: readonly number[], p: Pt): { alongM: number; offsetM: number } {
  let best = { alongM: 0, offsetM: Infinity };
  let walked = 0;
  for (let i = 2; i + 1 < flat.length; i += 2) {
    const ax = flat[i - 2]! * KX;
    const ay = flat[i - 1]! * KY;
    const bx = flat[i]! * KX;
    const by = flat[i + 1]! * KY;
    const px = p.lng * KX;
    const py = p.lat * KY;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const off = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    const len = Math.sqrt(len2);
    if (off < best.offsetM) best = { alongM: walked + t * len, offsetM: off };
    walked += len;
  }
  return best;
}

// ---------------------------------------------------------------- following a trip

/** Thresholds of "Acompanhar viagem" (docs/DESIGN-COMO-CHEGAR.md, section 4). */
export const FOLLOW = {
  atStopM: 40,
  onTrajetoM: 60,
  arrivedM: 50,
  maxAccuracyM: 100,
} as const;

/** One ride as the follower needs it: its drawn shape and its stops in order. */
export interface FollowRide {
  shape: readonly number[];
  stops: readonly Pt[];
}

export type FollowState =
  | { kind: 'paused' }
  | { kind: 'walk'; ride: number }
  | { kind: 'wait'; ride: number }
  | { kind: 'ride'; ride: number; stopsLeft: number; alightNext: boolean }
  | { kind: 'arrived' };

/**
 * Where the rider is in the trip, from their own position only (never from a bus). `prev` keeps
 * the state between fixes: a ride step is not left for a wait step it already passed.
 *
 * - accuracy worse than 100 m: paused (no cue);
 * - within 50 m of the destination: arrived;
 * - on a ride's drawn trajeto (60 m) and past its boarding stop: riding, with the stops left and
 *   `alightNext` once past the stop before the alight stop;
 * - off the trajeto by more than 60 m while riding: paused;
 * - within 40 m of a boarding stop: waiting there;
 * - otherwise: walking toward the next boarding stop (or the destination).
 */
export function followState(
  pos: Pt & { accuracyM: number },
  rides: readonly FollowRide[],
  dest: Pt,
  prev: FollowState | null,
): FollowState {
  if (!(pos.accuracyM <= FOLLOW.maxAccuracyM)) return { kind: 'paused' };
  if (distM(pos, dest) <= FOLLOW.arrivedM) return { kind: 'arrived' };
  const minRide = prev && prev.kind !== 'paused' && prev.kind !== 'arrived' ? prev.ride : 0;
  for (let r = rides.length - 1; r >= minRide; r--) {
    const ride = rides[r]!;
    const at = projectOnto(ride.shape, pos);
    const stopAt = ride.stops.map((s) => projectOnto(ride.shape, s).alongM);
    const board = stopAt[0] ?? 0;
    if (at.offsetM <= FOLLOW.onTrajetoM && at.alongM > board + FOLLOW.atStopM) {
      let passed = 0;
      for (let k = 1; k < stopAt.length; k++) if (stopAt[k]! <= at.alongM + 15) passed = k;
      const last = stopAt.length - 1;
      if (passed >= last) continue; // past the alight stop: next leg
      return {
        kind: 'ride',
        ride: r,
        stopsLeft: last - passed,
        alightNext: passed >= last - 1,
      };
    }
    if (prev?.kind === 'ride' && prev.ride === r && at.offsetM > FOLLOW.onTrajetoM)
      return { kind: 'paused' };
    if (distM(pos, ride.stops[0]!) <= FOLLOW.atStopM) return { kind: 'wait', ride: r };
  }
  if (prev?.kind === 'ride') return { kind: 'walk', ride: Math.min(rides.length, prev.ride + 1) };
  return { kind: 'walk', ride: minRide };
}
