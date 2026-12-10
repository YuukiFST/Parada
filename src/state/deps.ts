/**
 * The only seam between the UI and the data/realtime/engine modules.
 *
 * Production always uses the real modules. In dev builds `?fake=1` swaps all three for the
 * stand-ins in src/dev/fakes.ts (they must switch together: the fake engine only knows the fake
 * network); `&frota=<n>` sets the size of the fake fleet (default 40, at most 2000). Both params
 * survive in-app navigation (src/state/router.ts).
 *
 * The engine and the feed are a chunk of their own (`loadRealtime`, src/state/realtimeDeps.ts),
 * fetched next to network.json: neither can run before the network arrives, so the entry does not
 * carry them.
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
import type { EngineOptions } from '../engine';
import type { Subset } from '../realtime';

/** Network plus the optional feed metadata and trip-minute table the real data carries. */
export type AppNetwork = Network & {
  feed?: FeedInfo;
  tripMinByTrajeto?: ReadonlyMap<string, Partial<Record<DayType, number>>>;
};

/** Engine contract plus the optional model persistence of the real engine. */
export type AppEngine = Engine & {
  exportModel?(): string;
  importModel?(json: string): void;
  /** Where the last fix was on its trajeto, not moved forward (real engine only). */
  fixMatch?(vehicleId: string): { trajetoId: string; distM: number } | null;
  setPacePrior?(prior: ReadonlyMap<string, number>): void;
  /** Learned ride time along a trajeto (real engine only; the planner's `aprendido` basis). */
  rideTime?(
    trajetoId: string,
    fromM: number,
    toM: number,
    nowMs: number,
  ): { sec: number; learnedN: number };
  /** Last reported line per bus from GET /api/memoria, as a prior (docs/precisao-linha-nao-informada.md). */
  importLineMemory?(json: string): void;
  /** The timetable, for the inference's departure check; null clears it. */
  setTimetable?(s: Schedules | null): void;
};

/**
 * Feed contract plus the subset and data-saver controls of the real feed (src/realtime/feed.ts).
 * Optional: a feed without them polls everything, as the contract says.
 */
export type AppFeed = Feed & {
  setSubset?(subset: Subset | null): void;
  setSaver?(on: boolean): void;
  /** Listener for the line memory body (hourly and on opening a view, never with the saver). */
  onLineMemory?(fn: ((json: string) => void) | null): void;
  /** A line, stop or bus was opened: the memory is fetched again if it is 5 min old. */
  refreshLineMemory?(): void;
};

export interface FeedOptions {
  /**
   * The live endpoint answered with a quota or server error (HTTP 429 or 5xx: over the Worker's
   * daily request limit, Cloudflare answers with an error page), or answered again after one.
   */
  onUnavailable?(unavailable: boolean): void;
}

export interface RealtimeDeps {
  createFeed(handlers: FeedHandlers, options?: FeedOptions): AppFeed;
  createEngine(network: Network, options?: EngineOptions): AppEngine;
}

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

/** The engine and the feed: the fakes in place, the real ones as a chunk of their own. */
export const loadRealtime = (): Promise<RealtimeDeps> =>
  FAKES_BUILT && usingFakes
    ? Promise.resolve({
        createFeed: fakes.createFakeFeed(fakeFleetSize(params().toString())),
        createEngine: fakes.createEngine,
      })
    : import('./realtimeDeps').then((m) => m.realtimeDeps);
