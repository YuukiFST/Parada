/**
 * When to leave for a trip's first bus (docs/design/r4/LACUNAS-PONTOOS.md, 3.e item 2).
 * Owner rules (2026-12-05):
 *
 * - Nothing for a live bus: recordings do not show "Saia em N min" telling the rider at the right
 *   moment (docs/avaliacao-previsoes.md, "Hora de sair").
 * - On the timetable, the planned time, "Saia às 23:15", as `Planned`.
 * - A bus on an inferred line gives at most "Saia por volta de 23:31" with "linha provável".
 * - No alert for any of them.
 */
import type { Itinerary, LiveItinerary } from '../../plan';
import { ridesOf } from '../../state/plan';
import { firstCatchable } from './shared';

export type Leave =
  /** On the timetable (tonight or a later service): leave at `atMs`, a planned time. */
  | { kind: 'planned'; atMs: number; tomorrow: boolean; lineNumber: string }
  /** A bus on an inferred line: about `atMs`, "linha provável". */
  | { kind: 'provavel'; atMs: number; lineNumber: string };

/**
 * When to leave for the first ride, from the walk to its boarding stop (`walkS`, the routed walk
 * when traced, else the estimate). Null for walking, for a live bus, when the bus is already missed
 * or when there is no departure to rest on.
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
  if (!f || f.kind === 'live') return null;
  if (f.kind === 'provavel')
    return { kind: 'provavel', atMs: now + (f.d.earliestS - walkS) * 1000, lineNumber };
  return { kind: 'planned', atMs: f.d.atMs - walkS * 1000, tomorrow: false, lineNumber };
}
