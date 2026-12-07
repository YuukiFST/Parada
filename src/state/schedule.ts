/**
 * Planned departures for a trajeto, projected to a stop. Pure.
 *
 * schedules.json only carries first-stop departures and the planned trip duration, so the time at
 * a later stop is interpolated by distance along the shape: dep + dur × (stopDistM / lengthM).
 * That is an estimate of the timetable, not of the bus; the UI labels it "programado".
 */
import type { DayType, DaySchedule, Schedules } from '../data';
import { DAY_TYPES } from '../data';
import { offPathStops } from '../data/offPath';
import type { Network, Trajeto, TrajetoStop } from '../core/types';

export interface PlannedTime {
  /** Seconds after local midnight of "today"; may be negative (yesterday) or exceed 86400. */
  secOfDay: number;
  /** Seconds from now. */
  inSec: number;
}

const DAY_MS = 86_400_000;

/**
 * Day type for a YYYYMMDD local date, by weekday: there is no holiday timetable, and the screens
 * say so on a holiday (src/data/holidays.ts).
 */
export function dayTypeOfYmd(ymd: string): DayType {
  const wd = new Date(
    Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)),
  ).getUTCDay();
  return wd === 0 ? 'domingo' : wd === 6 ? 'sabado' : 'util';
}

function prevYmd(ymd: string): string {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) - DAY_MS);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Next `limit` planned passes of trajeto `t` at along-shape distance `distM`, from `nowSec`
 * (seconds after local midnight on `today`). Includes yesterday's trips that run past midnight.
 */
export function nextPlanned(
  schedules: Schedules,
  t: Trajeto,
  distM: number,
  today: string,
  nowSec: number,
  limit: number,
): PlannedTime[] {
  const rec = schedules.byTrajeto.get(t.id);
  if (!rec) return [];
  const frac = t.lengthM > 0 ? Math.min(1, Math.max(0, distM / t.lengthM)) : 0;
  const out: PlannedTime[] = [];
  const collect = (day: DaySchedule, shift: number) => {
    for (let i = 0; i < day.depSecs.length; i++) {
      // Duration unknown: the departure is known, a time further along is not.
      if (frac > 0 && !day.durMin[i]) continue;
      const at = day.depSecs[i]! + (day.durMin[i] ?? 0) * 60 * frac + shift;
      if (at >= nowSec - 30) out.push({ secOfDay: at, inSec: at - nowSec });
    }
  };
  collect(rec[dayTypeOfYmd(prevYmd(today))], -86400);
  collect(rec[dayTypeOfYmd(today)], 0);
  out.sort((a, b) => a.secOfDay - b.secOfDay);
  return out.slice(0, limit);
}

/**
 * `nextPlanned` at one of the trajeto's stops: the table's own times at the first one, estimates
 * further along, and nothing where the stop is not on the path (src/data/offPath.ts).
 */
export function plannedAtStop(
  net: Network,
  schedules: Schedules,
  t: Trajeto,
  ts: TrajetoStop,
  today: string,
  nowSec: number,
  limit: number,
): PlannedTime[] {
  const first = ts === t.stops[0];
  if (!first && offPathStops(net).has(ts)) return [];
  return nextPlanned(schedules, t, first ? 0 : ts.distM, today, nowSec, limit);
}

/** True when the trajeto has any departure on any sampled day. */
export const hasSchedule = (s: Schedules, trajetoId: string): boolean =>
  !!s.byTrajeto.get(trajetoId) &&
  DAY_TYPES.some((d) => s.byTrajeto.get(trajetoId)![d].depSecs.length > 0);
