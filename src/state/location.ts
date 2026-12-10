/**
 * The rider's own location. Starts only on a rider action (a location control, the Perto tab),
 * watches the device with GPS on for a bounded window, keeps the best fix rather than the latest
 * (./locationPick.ts), and says how far to trust it. The rider can override it by hand.
 * The position never leaves the device from here and is never written to a URL.
 * This module holds the shared state and stays in the entry; the watch and the fix selection
 * (./locationWatch.ts, ./locationPick.ts) load on the first rider action that needs a position.
 * Design, thresholds and states: docs/localizacao.md.
 */
import { computed, signal } from '@preact/signals';
import { haversineM } from '../core/geo';
import type { Stop } from '../core/types';
import { MAP_BOUNDS } from '../core/config';
import type { Fix, Verdict } from './locationPick';

/** At or under this radius the fix is good enough to stop refining (GPS outdoors gives 3–15 m). */
export const GOOD_M = 30;
/** Over this radius the position is "aproximada": the nearest stop can be the wrong one. */
export const APPROX_M = 100;

export function inArea(p: { lat: number; lng: number }): boolean {
  const [[w, s], [e, n]] = MAP_BOUNDS;
  return p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n;
}

export type LocPhase =
  | 'idle'
  | 'asking'
  | 'refining'
  | 'good'
  | 'approximate'
  | 'outside-area'
  | 'denied'
  | 'unavailable'
  | 'timeout';
export type LocSource = 'device' | 'manual';

export interface UserPos {
  lat: number;
  lng: number;
  /** Radius in metres; 0 for a position the rider set by hand. */
  accuracyM: number;
  source: LocSource;
}

/** Kept for existing callers: 'ok' whenever there is a position to use. */
export type LocStatus = 'idle' | 'pending' | 'ok' | 'denied' | 'unavailable';

export type Session = 'idle' | 'watching' | 'settled' | 'denied' | 'unavailable' | 'timeout';

/** Internal to ./locationWatch.ts: the state of the device watch. */
export const session = signal<Session>('idle');
/** Internal to ./locationWatch.ts: the refining window is open. */
export const refining = signal(false);
/** The best device fix of this session. */
export const bestFix = signal<Fix | null>(null);
/** A position the rider set by dragging the dot or with "Ajustar no mapa". Memory only. */
export const manualPos = signal<{ lat: number; lng: number } | null>(null);
/** "Ajustar no mapa" is open: the dot sits at the map's centre until confirmed. */
export const adjusting = signal(false);
/** When the rider last asked to see their location (ms since epoch): the map frames the next fixes. */
export const locateRequest = signal(0);
/**
 * Device answers about where the rider is now, since that request: a fix taken as the new best, or a
 * looser one that agrees with it. Counted after `userPos` is published, so the map frames that and
 * never what it held before.
 */
export const fixesHeard = signal(0);

export const locPhase = computed<LocPhase>(() => {
  const s = session.value;
  const b = bestFix.value;
  if (s === 'denied') return 'denied';
  if (!b) {
    if (s === 'idle') return 'idle';
    if (s === 'watching') return 'asking';
    return s === 'timeout' ? 'timeout' : 'unavailable';
  }
  if (!inArea(b)) return 'outside-area';
  if (b.acc <= GOOD_M) return 'good';
  // Worse than APPROX_M is said at once, even while GPS keeps trying (locRefining).
  if (b.acc > APPROX_M) return 'approximate';
  return refining.value ? 'refining' : 'good';
});
/** GPS is still on looking for a better fix (the refining window is open). */
export const locRefining = computed(() => refining.value);

/** Where the rider is, for every consumer: the hand-set position first, then the best fix. */
export const userPos = signal<UserPos | null>(null);
export const locStatus = signal<LocStatus>('idle');
/** Facing direction in degrees, only from a fresh, fast, tight device fix; null otherwise. */
export const userHeading = signal<number | null>(null);

// ------------------------------------------------------------------ diagnostics (?diag=loc)

export interface LocLogEntry {
  /** When it arrived, ms since epoch. */
  at: number;
  fix?: Fix;
  verdict?: Verdict;
  error?: number;
  note?: string;
}
/** The last fixes and errors with the verdict on each: shown by the hidden ?diag=loc view only. */
export const locLog = signal<readonly LocLogEntry[]>([]);

// ------------------------------------------------------------------ rider actions

type Watch = typeof import('./locationWatch');
let watchModule: Promise<Watch> | undefined;
/** The watch and fix-selection chunk; fetched once, on the first action that needs a position. */
export function loadLocationWatch(): Promise<Watch> {
  return (watchModule ??= import('./locationWatch'));
}

/**
 * Asks for the device location (call only from a rider action): the permission prompt shows on the
 * first call. Clears a hand-set position.
 */
export function requestLocation(): void {
  manualPos.value = null;
  adjusting.value = false;
  fixesHeard.value = 0;
  locateRequest.value = Date.now();
  // Said at once, before the watch chunk arrives: the control shows it is working.
  if (!userPos.peek()) locStatus.value = 'pending';
  void loadLocationWatch().then((m) => m.start());
}

/**
 * Keeps GPS on while a view needs live location (Perto, following a trip). Returns the release.
 * Starts the watch when none is running; a hand-set position stays in use until the rider asks again.
 */
export function watchLocation(): () => void {
  let release: (() => void) | undefined;
  let released = false;
  void loadLocationWatch().then((m) => {
    if (!released) release = m.holdLocation();
  });
  return () => {
    released = true;
    release?.();
  };
}

/** The rider says where they are: by dragging the dot or confirming "Ajustar no mapa". */
export function setManualLocation(lat: number, lng: number): void {
  manualPos.value = { lat, lng };
  adjusting.value = false;
  // Published at once: the hand-set position needs no device watch.
  userPos.value = { lat, lng, accuracyM: 0, source: 'manual' };
  userHeading.value = null;
  locStatus.value = 'ok';
  void loadLocationWatch().then((m) => m.afterManual());
}

// ------------------------------------------------------------------ nearby stops

export interface NearStop {
  stop: Stop;
  distM: number;
}

export function nearestStops(
  stops: readonly Stop[],
  lat: number,
  lng: number,
  n = 8,
  maxM = 3000,
): NearStop[] {
  const out: NearStop[] = [];
  for (const stop of stops) {
    const distM = haversineM(lat, lng, stop.lat, stop.lng);
    if (distM <= maxM) out.push({ stop, distM });
  }
  out.sort((a, b) => a.distM - b.distM);
  return out.slice(0, n);
}
