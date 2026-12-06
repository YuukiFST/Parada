/**
 * Cold-start pace prior for the engine, from the median trip minutes shipped in network.json
 * (so schedules.json is not loaded at startup). Pure apart from the tracker's last day type.
 */
import type { DayType, DaySchedule, Schedules } from '../data';
import type { Network } from '../core/types';
// The module itself, not the engine's index: the engine is a lazy chunk (src/state/deps.ts).
import { pacePriorFromSchedules } from '../engine/prior';
import { dayTypeOfYmd } from './schedule';
import { localTime } from './time';

/** Median trip minutes per trajeto and day type, as decoded from network.json. */
export type TripMinutes = ReadonlyMap<string, Partial<Record<DayType, number>>>;

const EMPTY_DAY: DaySchedule = { depSecs: [], durMin: [] };
const one = (min: number | undefined): DaySchedule =>
  min ? { depSecs: [0], durMin: [min] } : EMPTY_DAY;

/**
 * The engine's prior for `dayType`. Each trajeto's median becomes a one-trip day, so the engine's
 * own rule (fallback to other day types, speed clamps) applies unchanged.
 */
export function pacePriorFor(
  net: Network,
  tripMin: TripMinutes,
  dayType: DayType,
): Map<string, number> {
  const byTrajeto: Schedules['byTrajeto'] = new Map();
  for (const [id, m] of tripMin)
    byTrajeto.set(id, { util: one(m.util), sabado: one(m.sabado), domingo: one(m.domingo) });
  // pacePriorFromSchedules reads byTrajeto only.
  return pacePriorFromSchedules(net, { byTrajeto } as Schedules, dayType);
}

/** Day type at `ms` in the network's timezone (weekday only, holidays are not modelled). */
export const dayTypeAt = (ms: number): DayType => dayTypeOfYmd(localTime(ms).date);

/**
 * Calls `apply(dayType)` on the first tick and whenever the local day type changes (at local
 * midnight between Friday/Saturday, Saturday/Sunday and Sunday/Monday).
 */
export function dayTypeSwitch(apply: (d: DayType) => void): (nowMs: number) => DayType {
  let current: DayType | null = null;
  return (nowMs) => {
    const d = dayTypeAt(nowMs);
    if (d !== current) {
      current = d;
      apply(d);
    }
    return d;
  };
}
