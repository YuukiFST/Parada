/**
 * The device watch behind ./location.ts: a bounded GPS window, the best fix kept rather than the
 * latest (./locationPick.ts), and the hold a view takes to keep GPS on. A lazy chunk: loaded on
 * the first rider action that needs a position. Design and thresholds: docs/localizacao.md.
 */
import {
  bestFix,
  fixesHeard,
  locLog,
  locStatus,
  manualPos,
  refining,
  session,
  userHeading,
  userPos,
  type LocLogEntry,
  type UserPos,
} from './location';
import { ACCEPTED, GOOD_M, judge, reliableHeading, type Fix } from './locationPick';

export { ACCEPTED };

/** After the first fix, how long to keep GPS on looking for a better one. */
export const REFINE_WINDOW_MS = 20_000;
/** Once a fix is good, a few more seconds: GPS usually tightens from ~25 m to ~5 m. */
export const GOOD_EXTRA_MS = 5_000;
/** With no fix at all after this long, give up and say so (a cold GPS indoors). */
export const FIRST_FIX_TIMEOUT_MS = 30_000;

function log(e: LocLogEntry): void {
  const prev = locLog.peek();
  locLog.value = prev.length >= 60 ? [...prev.slice(-59), e] : [...prev, e];
}

// ------------------------------------------------------------------ publishing

function publish(): void {
  const m = manualPos.peek();
  const b = bestFix.peek();
  const s = session.peek();
  const prev = userPos.peek();
  let next: UserPos | null = null;
  if (m) next = { lat: m.lat, lng: m.lng, accuracyM: 0, source: 'manual' };
  else if (b && s !== 'denied')
    next = { lat: b.lat, lng: b.lng, accuracyM: b.acc, source: 'device' };
  const same =
    prev === next ||
    (prev &&
      next &&
      prev.lat === next.lat &&
      prev.lng === next.lng &&
      prev.accuracyM === next.accuracyM &&
      prev.source === next.source);
  if (!same) userPos.value = next;
  userHeading.value = !m && b && Date.now() - b.t < 10_000 ? reliableHeading(b) : null;
  locStatus.value = next
    ? 'ok'
    : s === 'idle'
      ? 'idle'
      : s === 'watching'
        ? 'pending'
        : s === 'denied'
          ? 'denied'
          : 'unavailable';
}

// ------------------------------------------------------------------ the watch

let watchId: number | null = null;
let firstFixTimer: ReturnType<typeof setTimeout> | undefined;
let windowTimer: ReturnType<typeof setTimeout> | undefined;
let windowEndsAt = 0;
let suspects: Fix[] = [];
let liveHolds = 0;

function clearTimers(): void {
  clearTimeout(firstFixTimer);
  clearTimeout(windowTimer);
  windowEndsAt = 0;
}

function stopWatch(): void {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

/** Closes the refining window; GPS goes off unless a view still needs live location. */
function settle(): void {
  clearTimers();
  refining.value = false;
  if (liveHolds === 0) {
    stopWatch();
    if (session.peek() === 'watching') session.value = bestFix.peek() ? 'settled' : 'unavailable';
  }
  publish();
}

function closeWindowIn(ms: number): void {
  const at = Date.now() + ms;
  if (windowEndsAt && windowEndsAt <= at) return;
  clearTimeout(windowTimer);
  windowEndsAt = at;
  windowTimer = setTimeout(settle, ms);
}

function onFix(p: GeolocationPosition): void {
  const now = Date.now();
  const c = p.coords;
  const fix: Fix = {
    lat: c.latitude,
    lng: c.longitude,
    acc: c.accuracy,
    // A timestamp in the future (a skewed clock) counts as now.
    t: Math.min(p.timestamp || now, now),
    heading: c.heading ?? null,
    speed: c.speed ?? null,
  };
  const verdict = judge(bestFix.peek(), suspects, fix, now);
  log({ at: now, fix, verdict });
  if (!ACCEPTED.has(verdict)) {
    if (verdict === 'salto impossível') suspects = [...suspects.slice(-4), fix];
    // The kept position lies inside this looser circle: the rider is still there.
    if (verdict === 'menos precisa') fixesHeard.value++;
    return;
  }
  suspects = [];
  const first = !bestFix.peek();
  bestFix.value = fix;
  if (session.peek() !== 'watching') session.value = 'watching';
  if (refining.peek()) {
    clearTimeout(firstFixTimer);
    if (first) closeWindowIn(REFINE_WINDOW_MS);
    if (fix.acc <= GOOD_M) closeWindowIn(GOOD_EXTRA_MS);
  }
  publish();
  fixesHeard.value++;
}

function onError(e: GeolocationPositionError): void {
  log({ at: Date.now(), error: e.code, note: e.message });
  if (e.code === 1) {
    // Denied by the rider, or by the system (Windows with location off reports this code too).
    clearTimers();
    stopWatch();
    refining.value = false;
    session.value = 'denied';
  } else if (bestFix.peek()) {
    return; // a hiccup after a good answer: keep the fix we have
  } else if (e.code === 3) {
    clearTimers();
    stopWatch();
    refining.value = false;
    session.value = 'timeout';
  } else {
    // Unavailable for now; the watch stays open until the first-fix timeout in case it recovers.
    session.value = 'unavailable';
  }
  publish();
}

/** ./location.ts `requestLocation`, once this chunk is loaded. */
export function start(): void {
  clearTimers();
  stopWatch();
  suspects = [];
  if (!('geolocation' in navigator)) {
    session.value = 'unavailable';
    publish();
    return;
  }
  // A fix from a previous session is a starting point only while it can still be near.
  const b = bestFix.peek();
  if (b && Date.now() - b.t > 60_000) bestFix.value = null;
  session.value = 'watching';
  refining.value = true;
  firstFixTimer = setTimeout(() => {
    if (bestFix.peek()) return;
    stopWatch();
    refining.value = false;
    session.value = 'timeout';
    publish();
  }, FIRST_FIX_TIMEOUT_MS);
  if (b && bestFix.peek()) closeWindowIn(REFINE_WINDOW_MS);
  watchId = navigator.geolocation.watchPosition(onFix, onError, {
    enableHighAccuracy: true,
    maximumAge: 0,
  });
  publish();
}

/** ./location.ts `watchLocation`, once this chunk is loaded. */
export function holdLocation(): () => void {
  liveHolds++;
  // A hand-set position stays in use: no GPS until the rider asks for the device location again.
  if (watchId === null && session.peek() !== 'denied' && !manualPos.peek()) start();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    liveHolds = Math.max(0, liveHolds - 1);
    if (liveHolds === 0 && !refining.peek()) settle();
  };
}

/** After ./location.ts `setManualLocation`: GPS goes off unless a view still needs it. */
export function afterManual(): void {
  if (liveHolds === 0) {
    clearTimers();
    stopWatch();
    refining.value = false;
    if (session.peek() === 'watching') session.value = bestFix.peek() ? 'settled' : 'unavailable';
  }
  publish();
}
