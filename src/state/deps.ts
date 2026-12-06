/**
 * The only seam between the UI and the data/realtime/engine modules.
 *
 * Production always uses the real modules. In dev builds `?fake=1` swaps all three for the
 * stand-ins in src/dev/fakes.ts (they must switch together: the fake engine only knows the fake
 * network); `&frota=<n>` sets the size of the fake fleet (default 40, at most 2000). Both params
 * survive in-app navigation (src/state/router.ts).
 *
 * `FAKES_BUILT` is a compile-time constant: `true` under `vite` (dev) and in the measurement-only
 * build of the perf ratchet (`VITE_PARADA_FAKES=1`, .perf/measure/build.mjs), `false` in every other
 * build, where the fakes module is unreferenced and tree-shaken out of the bundle.
 */
import type { Engine, Feed, FeedHandlers } from '../core/contracts';
import type { Network } from '../core/types';
import {
  loadNetwork as realLoadNetwork,
  loadSchedules as realLoadSchedules,
  type DayType,
  type FeedInfo,
  type Schedules,
} from '../data';
import * as fakes from '../dev/fakes';
import { createEngine as realCreateEngine, type EngineOptions } from '../engine';
import { createFeed as realCreateFeed, type Subset } from '../realtime';

/** Network plus the optional feed metadata and trip-minute table the real data carries. */
export type AppNetwork = Network & {
  feed?: FeedInfo;
  tripMinByTrajeto?: ReadonlyMap<string, Partial<Record<DayType, number>>>;
};

/** Engine contract plus the optional model persistence of the real engine. */
export type AppEngine = Engine & {
  exportModel?(): string;
  importModel?(json: string): void;
  setPacePrior?(prior: ReadonlyMap<string, number>): void;
  /** Learned ride time along a trajeto (real engine only; the planner's `aprendido` basis). */
  rideTime?(
    trajetoId: string,
    fromM: number,
    toM: number,
    nowMs: number,
  ): { sec: number; learnedN: number };
};

/**
 * Feed contract plus the subset and data-saver controls of the real feed (src/realtime/feed.ts).
 * Optional: a feed without them polls everything, as the contract says.
 */
export type AppFeed = Feed & {
  setSubset?(subset: Subset | null): void;
  setSaver?(on: boolean): void;
};

const FAKES_BUILT: boolean = import.meta.env.DEV || import.meta.env.VITE_PARADA_FAKES === '1';

const params = (): URLSearchParams =>
  new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

export const usingFakes: boolean = FAKES_BUILT && params().get('fake') === '1';

/** `&frota=<n>`: size of the fake fleet. */
export function fakeFleetSize(search: string): number {
  const n = Number(new URLSearchParams(search).get('frota'));
  return Number.isInteger(n) && n > 0 ? Math.min(n, 2000) : fakes.DEFAULT_FLEET;
}

export const loadNetwork: () => Promise<AppNetwork> =
  FAKES_BUILT && usingFakes ? fakes.loadNetwork : realLoadNetwork;

/** The fake network's own timetable with the fakes (the real file does not know the fake ids). */
export const loadSchedules: () => Promise<Schedules> =
  FAKES_BUILT && usingFakes ? fakes.loadSchedules : realLoadSchedules;

export const createFeed: (handlers: FeedHandlers) => AppFeed =
  FAKES_BUILT && usingFakes
    ? fakes.createFakeFeed(fakeFleetSize(params().toString()))
    : realCreateFeed;

export const createEngine: (network: Network, options?: EngineOptions) => AppEngine =
  FAKES_BUILT && usingFakes ? fakes.createEngine : realCreateEngine;
