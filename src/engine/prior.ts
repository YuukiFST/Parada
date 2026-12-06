import type { Network } from '../core/types';
import type { DayType, Schedules } from '../data/codec';
import { PRIOR_MAX_KMH, PRIOR_MIN_KMH } from './params';

/**
 * Cold-start pace prior from the timetable: for each trajeto, the median planned trip duration
 * of `dayType` over its shape length, in seconds per metre. Trajetos without departures that
 * day fall back to their other day types. Values outside [PRIOR_MIN_KMH, PRIOR_MAX_KMH] are
 * dropped (broken shapes or durations).
 */
export function pacePriorFromSchedules(
  network: Network,
  schedules: Schedules,
  dayType: DayType,
): Map<string, number> {
  const out = new Map<string, number>();
  const order: DayType[] = [dayType, 'util', 'sabado', 'domingo'];
  for (const t of network.trajetos) {
    const rec = schedules.byTrajeto.get(t.id);
    if (!rec || !(t.lengthM > 0)) continue;
    let durs: number[] = [];
    for (const d of order) {
      durs = rec[d]?.durMin.filter((x) => x > 0) ?? [];
      if (durs.length > 0) break;
    }
    if (durs.length === 0) continue;
    durs.sort((a, b) => a - b);
    const med = durs[durs.length >> 1]! * 60;
    const kmh = (t.lengthM / med) * 3.6;
    if (kmh < PRIOR_MIN_KMH || kmh > PRIOR_MAX_KMH) continue;
    out.set(t.id, med / t.lengthM);
  }
  return out;
}
