/**
 * When to leave for a trip's first bus (docs/design/r4/LACUNAS-PONTOOS.md, 3.e item 2), and the
 * leave-time alert. Owner rules (2026-12-05):
 *
 * - "Saia em N min" only from a live bus whose line was reported (`ao-vivo` departures, which
 *   never hold an inferred-line bus); otherwise the planned time, "Saia às 23:15", as `Planned`.
 * - A bus on an inferred line gives at most "Saia por volta de 23:31" with "linha provável", and
 *   never an alert.
 * - The notification permission is asked only when the rider turns the alert on; without it the
 *   alert vibrates and shows on screen; it works only while Parada is open.
 */
import type { Itinerary, LiveDeparture, LiveItinerary } from '../../plan';
import { ALERT_TTL_MS } from '../../state/notify';
import { ridesOf } from '../../state/plan';
import { firstCatchable } from './shared';

export type Leave =
  /** Live bus with a reported line: leave in `inS` seconds (0 = now). */
  | { kind: 'live'; inS: number; atMs: number; lineNumber: string; d: LiveDeparture }
  /** On the timetable (tonight or a later service): leave at `atMs`, a planned time. */
  | { kind: 'planned'; atMs: number; tomorrow: boolean; lineNumber: string }
  /** A bus on an inferred line: about `atMs`, "linha provável", no alert. */
  | { kind: 'provavel'; atMs: number; lineNumber: string };

/** Under this, "Saia agora" (a minute is the smallest unit the line says). */
const NOW_S = 60;

/**
 * When to leave for the first ride, from the walk to its boarding stop (`walkS`, the routed walk
 * when traced, else the estimate). Null for walking, when the bus is already missed or when there
 * is no departure to rest on.
 */
export function leaveOf(
  it: Itinerary,
  live: LiveItinerary,
  walkS: number,
  now: number,
): Leave | null {
  const first = ridesOf(it)[0];
  if (!first) return null;
  const lineNumber = first.lineNumber;
  if (live.startsLater) {
    const atMs = live.startsLater.departureMs - walkS * 1000;
    return { kind: 'planned', atMs, tomorrow: live.startsLater.tomorrow, lineNumber };
  }
  // The routed walk may be longer than the estimate `catchable` used: the bus must wait for it too.
  const f = firstCatchable(live.rides[0]?.departures, walkS);
  if (!f) return null;
  if (f.kind === 'live') {
    const inS = f.d.earliestS - walkS;
    return { kind: 'live', inS, atMs: now + inS * 1000, lineNumber, d: f.d };
  }
  if (f.kind === 'provavel')
    return { kind: 'provavel', atMs: now + (f.d.earliestS - walkS) * 1000, lineNumber };
  return { kind: 'planned', atMs: f.d.atMs - walkS * 1000, tomorrow: false, lineNumber };
}

/** Whole minutes left before leaving, rounded down (leaving early is safe, late is not). */
export const leaveMin = (inS: number): number => Math.floor(inS / 60);

export const leaveNow = (l: Leave, now: number): boolean =>
  l.kind === 'live' ? l.inS < NOW_S : l.atMs - now < NOW_S * 1000;

/**
 * The alert can be set: a reported or planned line, at least a minute and at most an alert's
 * lifetime ahead (a 05:02 departure seen at 23:20 gets no alert: it would expire first).
 */
export const alertable = (
  l: Leave | null,
  now: number,
): l is Exclude<Leave, { kind: 'provavel' }> =>
  !!l && l.kind !== 'provavel' && !leaveNow(l, now) && l.atMs - now <= ALERT_TTL_MS;
