/**
 * Standing guard over public/data: nothing the rider would read as a time, a line or a destination
 * may be out of range. `scripts/network.ts` refuses to write a build that fails it, and
 * `scripts/regression-dados.test.ts` runs it on the committed files.
 *
 * Bounds (why, in scripts/network.ts next to each constant):
 * - a departure is within [0:00, 28:00) of its service day;
 * - a trip lasts 0 (unknown) to 180 min and averages at most 50 km/h over its path;
 * - every timetable belongs to a trajeto of the network, and every trajeto to an existing line;
 * - a trajeto id that was in the previous build still names the same line and direction.
 */
import { decodeNetwork, decodeSchedules, DAY_TYPES } from '../src/data/codec.ts';
import type { EncodedNetwork, EncodedSchedules } from '../src/data/codec.ts';

/**
 * A departure is kept on its service day up to 04:00 of the next morning: the latest real
 * after-midnight trip leaves at 01:00 (line 711) and the first morning ones leave after 04:00.
 * Upstream also publishes whole afternoons a day late (A14 at weekends: 14:19 as 38:19).
 */
export const MAX_DEP_S = 28 * 3600;
/** No city line takes longer than this end to end. */
export const MAX_TRIP_MIN = 180;
/** Fastest believable average from first to last stop, boarding included (rural lines). */
export const MAX_TRIP_KMH = 50;

export function staticDataProblems(
  encNet: EncodedNetwork,
  encSched: EncodedSchedules,
  previous: EncodedNetwork | null = null,
): string[] {
  const net = decodeNetwork(encNet);
  const out: string[] = [];
  const label = (id: string) => {
    const t = net.trajetoById.get(id);
    return `${(t && net.lineById.get(t.lineId)?.numero) ?? '?'}/${id}`;
  };
  if (net.trajetoById.size !== net.trajetos.length) out.push('a trajeto id appears twice');
  for (const t of net.trajetos) {
    if (!net.lineById.has(t.lineId)) out.push(`trajeto ${t.id}: no line ${t.lineId}`);
    const h = t.headsign;
    if (!/\p{L}/u.test(h) || h.split('(').length !== h.split(')').length)
      out.push(`${label(t.id)}: destination "${h}"`);
  }
  for (const [id, days] of decodeSchedules(encSched).byTrajeto) {
    const t = net.trajetoById.get(id);
    if (!t) {
      out.push(`timetable of trajeto ${id}, which no line has`);
      continue;
    }
    for (const dt of DAY_TYPES) {
      days[dt].depSecs.forEach((s, i) => {
        const min = days[dt].durMin[i];
        if (!(s >= 0 && s < MAX_DEP_S))
          out.push(`${label(id)} ${dt}: departure at ${(s / 3600).toFixed(2)} h`);
        if (min === undefined || !(min >= 0 && min <= MAX_TRIP_MIN))
          out.push(`${label(id)} ${dt}: trip of ${min} min`);
        // 1 % for the simplified path.
        else if (min > 0 && (t.lengthM * 0.06) / min > MAX_TRIP_KMH * 1.01)
          out.push(`${label(id)} ${dt}: ${Math.round(t.lengthM)} m in ${min} min`);
      });
    }
  }
  if (previous) {
    for (const r of previous.t) {
      const now = net.trajetoById.get(String(r[0]));
      if (!now) continue;
      const sentido = (['ida', 'volta', 'unico'] as const)[r[2]];
      if (now.lineId !== previous.l[r[1]]![0] || now.sentido !== sentido)
        out.push(`trajeto ${r[0]} changed line or direction (now ${label(now.id)})`);
    }
  }
  return out;
}
