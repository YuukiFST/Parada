/**
 * When to leave for a trip's first bus (docs/design/r4/LACUNAS-PONTOOS.md, 3.e item 2).
 * Owner rules (2026-12-05):
 *
 * - Nothing for a live bus, its line reported or inferred: recordings do not show a time to leave
 *   telling the rider at the right moment (docs/avaliacao-previsoes.md, "Hora de sair").
 * - On the timetable, the planned time, "Saia às 23:15", as `Planned`.
 * - No alert for either.
 */
import type { Itinerary, LiveItinerary } from '../../plan';
import { ridesOf } from '../../state/plan';
import { firstCatchable } from './shared';

/** On the timetable (tonight or a later service): leave at `atMs`, a planned time. */
export type Leave = { atMs: number; tomorrow: boolean; lineNumber: string };

/**
 * When to leave for the first ride, from the walk to its boarding stop (`walkS`, the routed walk
 * when traced, else the estimate). Null for walking, for a live bus, when the bus is already missed
 * or when there is no departure to rest on.
 */
export function leaveOf(it: Itinerary, live: LiveItinerary, walkS: number): Leave | null {
  const first = ridesOf(it)[0];
  if (!first) return null;
  const lineNumber = first.lineNumber;
  if (live.startsLater) {
    const atMs = live.startsLater.departureMs - walkS * 1000;
    return { atMs, tomorrow: live.startsLater.tomorrow, lineNumber };
  }
  // The routed walk may be longer than the estimate `catchable` used: the bus must wait for it too.
  const f = firstCatchable(live.rides[0]?.departures, walkS);
  if (f?.kind !== 'planned') return null;
  return { atMs: f.d.atMs - walkS * 1000, tomorrow: false, lineNumber };
}
