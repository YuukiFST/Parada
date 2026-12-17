/**
 * Planned departures for a trajeto, projected to a stop. Pure.
 *
 * schedules.json only carries first-stop departures and the planned trip duration, so the time at
 * a later stop is interpolated by distance along the shape: dep + dur × (stopDistM / lengthM).
 * That is an estimate of the timetable, not of the bus; the UI labels it "programado".
 */
import type { DayType, DaySchedule, Schedules } from '../data/codec';
import { DAY_TYPES } from '../data/codec';
import { offPathStops } from '../data/offPath';
import { addDaysYmd } from './time';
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
 * Every planned pass at `frac` of the trajeto's length on one day, whole seconds after its local
 * midnight, ascending: each trip at its own duration, the day before's shifted by -24 h (line 711's
 * 25:00 is today's 01:00). The only place a pass time is computed: the stop screen and "Como
 * chegar" must say the same minute for the same bus.
 */
export function dayPasses(
  rec: Record<DayType, DaySchedule>,
  day: DayType,
  dayBefore: DayType,
  frac: number,
): number[] {
  const out: number[] = [];
  const collect = (d: DaySchedule, shift: number) => {
    for (let i = 0; i < d.depSecs.length; i++) {
      // Duration unknown: the departure is known, a time further along is not.
      if (frac > 0 && !d.durMin[i]) continue;
      out.push(Math.round(d.depSecs[i]! + (d.durMin[i] ?? 0) * 60 * frac) + shift);
    }
  };
  collect(rec[dayBefore], -86400);
  collect(rec[day], 0);
  return out.sort((a, b) => a - b);
}

/** Share of the trajeto behind `distM`, 0 to 1. */
export const fracAt = (t: Trajeto, distM: number): number =>
  t.lengthM > 0 ? Math.min(1, Math.max(0, distM / t.lengthM)) : 0;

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
  return dayPasses(rec, dayTypeOfYmd(today), dayTypeOfYmd(prevYmd(today)), fracAt(t, distM))
    .filter((at) => at >= nowSec - 30)
    .slice(0, limit)
    .map((at) => ({ secOfDay: at, inSec: at - nowSec }));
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

/**
 * The first pass not taken by a live bus already on the way. Each bus (`live`, seconds after local
 * midnight of its predicted arrival, soonest first) takes the pass nearest to it, never one a
 * sooner bus took; what is left after the last one taken, and after the last bus, is the answer.
 */
export function passAfterLive(passes: number[], live: number[]): number | null {
  let taken = -1;
  for (const at of live) {
    let i = taken + 1;
    while (i + 1 < passes.length && Math.abs(passes[i + 1]! - at) <= Math.abs(passes[i]! - at)) i++;
    taken = i;
  }
  const last = live.at(-1) ?? -Infinity;
  return passes.slice(taken + 1).find((p) => p > last) ?? null;
}

export interface Pass {
  /** Seconds after local midnight of today; over 86400 for a pass after midnight. */
  secOfDay: number;
  /** From tomorrow's table, listed after today's last pass. */
  tomorrow: boolean;
}

/** Every pass at the stop from `fromSec` today, then tomorrow's table after today's last. */
export function passesFrom(
  net: Network,
  schedules: Schedules,
  t: Trajeto,
  ts: TrajetoStop,
  today: string,
  fromSec: number,
): Pass[] {
  const at = (day: string, from: number) =>
    plannedAtStop(net, schedules, t, ts, day, from, Infinity).map((p) => p.secOfDay);
  const now = at(today, fromSec);
  const last = now.at(-1) ?? -Infinity;
  const next = at(addDaysYmd(today, 1), 0)
    .map((s) => s + 86400)
    .filter((s) => s > last);
  return [
    ...now.map((secOfDay) => ({ secOfDay, tomorrow: false })),
    ...next.map((secOfDay) => ({ secOfDay, tomorrow: true })),
  ];
}

/**
 * The timetable's next pass after the live buses on the way (`etaSecs`, soonest first). The pass
 * a late bus stands for may be up to an hour behind the clock, so those are in the running too.
 * How far it misses: scripts/eval/depois.ts.
 */
export function hourAfterLive(
  net: Network,
  schedules: Schedules,
  t: Trajeto,
  ts: TrajetoStop,
  today: string,
  nowSec: number,
  etaSecs: number[],
): Pass | null {
  const passes = passesFrom(net, schedules, t, ts, today, nowSec - 3600);
  const sec = passAfterLive(
    passes.map((p) => p.secOfDay),
    etaSecs.map((e) => nowSec + e).sort((a, b) => a - b),
  );
  return passes.find((p) => p.secOfDay === sec) ?? null;
}

/** True when the trajeto has any departure on any sampled day. */
export const hasSchedule = (s: Schedules, trajetoId: string): boolean =>
  !!s.byTrajeto.get(trajetoId) &&
  DAY_TYPES.some((d) => s.byTrajeto.get(trajetoId)![d].depSecs.length > 0);

/**
 * Minutes between the timetable's departures around now, from the first stop; null with fewer than
 * two departures today or a gap over 3 h (a break in service, not an interval).
 */
export function headwayMin(
  schedules: Schedules,
  t: Trajeto,
  today: string,
  nowSec: number,
): number | null {
  const rec = schedules.byTrajeto.get(t.id);
  if (!rec) return null;
  const deps = dayPasses(rec, dayTypeOfYmd(today), dayTypeOfYmd(prevYmd(today)), 0).filter(
    (at) => at >= 0,
  );
  if (deps.length < 2) return null;
  const next = deps.findIndex((at) => at >= nowSec);
  const i = Math.max(1, next < 0 ? deps.length - 1 : next);
  const gap = deps[i]! - deps[i - 1]!;
  return gap > 0 && gap <= 3 * 3600 ? Math.round(gap / 60) : null;
}
