/** The app's own modules and data, loaded into Node for the arrival scoreboard. */
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Confidence, Trajeto, VehicleView } from '../../../src/core/types';
import type { DayType, EncodedNetwork, EncodedSchedules, Schedules } from '../../../src/data/codec';
import type { ParsePayload } from '../invariants';
import type { World } from './types';

// The app's sources use extensionless relative imports (bundler style); let Node resolve them.
// src/data/index.ts needs Vite's import.meta.env: its pure half, codec.ts, has what is used here.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!/^\.\.?\//.test(specifier) || /\.[a-z]+$/i.test(specifier))
      return nextResolve(specifier, context);
    if (specifier === '../data') return nextResolve('../data/codec.ts', context);
    try {
      return nextResolve(`${specifier}.ts`, context);
    } catch {
      return nextResolve(specifier, context);
    }
  },
});

export const root = resolve(import.meta.dirname, '../../..');
const load = async <T>(rel: string): Promise<T> =>
  (await import(pathToFileURL(join(root, rel)).href)) as T;

/** src/state/{schedule,pace,vehicles}.ts, by shape: their imports need the DOM typecheck. */
interface ScheduleModule {
  nextPlanned(
    schedules: Schedules,
    t: Trajeto,
    distM: number,
    today: string,
    nowSec: number,
    limit: number,
  ): { inSec: number }[];
}
interface PaceModule {
  pacePriorFor(net: World['net'], tripMin: unknown, dayType: DayType): Map<string, number>;
  dayTypeAt(ms: number): DayType;
  dayTypeSwitch(apply: (d: DayType) => void): (nowMs: number) => DayType;
}
interface VehiclesModule {
  predictionTrust(engine: Confidence, view: VehicleView | null): { level: Confidence };
  isInferred(view: VehicleView | null): boolean;
}

export const { createEngine } =
  await load<typeof import('../../../src/engine/index')>('src/engine/index.ts');
export const { STOP_PASSED_TOL_M } =
  await load<typeof import('../../../src/engine/params')>('src/engine/params.ts');
export const { createFeedSteps } = await load<typeof import('../invariants')>(
  'scripts/eval/invariants.ts',
);
export const { parsePayload } = await load<{ parsePayload: ParsePayload }>('src/realtime/feed.ts');
export const { localTime } =
  await load<typeof import('../../../src/state/time')>('src/state/time.ts');
export const { nextPlanned } = await load<ScheduleModule>('src/state/schedule.ts');
export const { pacePriorFor, dayTypeAt, dayTypeSwitch } =
  await load<PaceModule>('src/state/pace.ts');
export const { predictionTrust, isInferred } = await load<VehiclesModule>('src/state/vehicles.ts');
export const { rangeIn } =
  await load<typeof import('../../../src/state/etaRange')>('src/state/etaRange.ts');
export const { FAIXAS } =
  await load<typeof import('../../../src/state/faixas')>('src/state/faixas.ts');
const { decodeNetwork, decodeSchedules } =
  await load<typeof import('../../../src/data/codec')>('src/data/codec.ts');

const json = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), 'utf8'));
export const world: World = {
  net: decodeNetwork(json('public/data/network.json') as EncodedNetwork),
  schedules: decodeSchedules(json('public/data/schedules.json') as EncodedSchedules),
};
