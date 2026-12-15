import { computed, effect, signal } from '@preact/signals';
import { PassTracker } from './passes';
import type { FeedStatus, VehicleFix } from '../core/types';
import type { FeedInfo, Schedules } from '../data';
import { subsetQuery } from '../realtime/subset';
import {
  loadNetwork,
  loadRealtime,
  loadSchedules,
  type AppEngine,
  type AppFeed,
  type AppNetwork,
  type RealtimeDeps,
} from './deps';
import { interestOf, subsetOf, type Interest } from './interest';
import { locStatus, nearestStops, userPos } from './location';
import { saverOn, startSaver } from './saver';
import { startGlass } from './glass';
import { persistModel } from './modelStore';
import { localTime } from './time';
import { dayTypeSwitch, pacePriorFor } from './pace';
import { MotionTracker, OLD_FIX_SEC, vehicleLine, vehicleTrajetoId } from './vehicles';
import {
  FAVORITES_KEY,
  readFavorites,
  safeLocalStorage,
  toggleId,
  writeFavorites,
  type Favorites,
} from './favorites';
import { isStandalone, takeStashedFavorites } from './iosInstall';
import { route, setRouterNetwork, startRouter } from './router';
import { buildSearchIndex, type SearchIndex } from './search';
import { startLayout } from './layout';
import { startTheme } from './theme';
import { followOnOpen, startPrefs } from './prefs';
import { startTrip, tripDraw, tripLines } from './trip';

// ---------------------------------------------------------------- network

export const network = signal<AppNetwork | null>(null);
export const networkError = signal(false);
/** GTFS metadata of the loaded network (absent with the dev fakes). */
export const feedInfo = computed<FeedInfo | null>(() => network.value?.feed ?? null);

/** Planned departures, loaded lazily by the views that need them. */
export const schedules = signal<Schedules | null>(null);
export const schedulesError = signal(false);
let schedulesPending = false;
export function ensureSchedules(): void {
  if (schedules.peek() || schedulesPending) return;
  schedulesPending = true;
  schedulesError.value = false;
  loadSchedules()
    .then((s) => (schedules.value = s))
    .catch((err: unknown) => {
      console.error('loadSchedules failed', err);
      schedulesError.value = true;
    })
    .finally(() => (schedulesPending = false));
}
export const searchIndex = computed<SearchIndex | null>(() => {
  const n = network.value;
  return n ? buildSearchIndex(n.lines, n.stops) : null;
});

// ---------------------------------------------------------------- realtime

export const feedStatus = signal<FeedStatus>('connecting');
/** transmittedAt of the newest fix of this screen's buses, ms epoch; 0 = none yet. */
export const lastFixAt = signal(0);
/**
 * True once the first snapshot of the current subset arrived (distinguishes "loading" from "no
 * vehicles"); false again while a changed subset (another line, stop or bus) is being fetched.
 */
export const fleetLoaded = signal(false);
/** 1 Hz wall clock for panels. Stops while the tab is hidden. */
export const clock = signal(Date.now());
export const pageHidden = signal(typeof document !== 'undefined' && document.hidden);
/** Vehicle followed by the map camera in the vehicle view. Dragging the map turns it off. */
export const following = signal(true);
/** Estimated server clock minus device clock (ms), from the feed. Applied to timetable lookups. */
export const clockOffsetMs = signal(0);
/** navigator.onLine, kept live. */
export const online = signal(typeof navigator === 'undefined' || navigator.onLine !== false);

/**
 * The live endpoint answers with a quota or server error (HTTP 429 or 5xx; src/state/realtimeDeps.ts):
 * live positions are unavailable and every view runs on the timetable, as offline. Polling is held
 * to one request a minute until the first answer that is not an error.
 */
export const liveUnavailable = signal(false);

/**
 * Device offline, the feed gave up reaching the server, or the live endpoint is unavailable: no
 * live source, so views show the timetable. Reads signals: call in render.
 */
export const offlineNow = (): boolean =>
  !online.value || feedStatus.value === 'offline' || liveUnavailable.value;

export { OLD_FIX_SEC };
/** Age in seconds of the newest fix, or null before the first one. */
export const feedAgeSec = computed<number | null>(() => {
  const last = lastFixAt.value;
  return last ? Math.max(0, (clock.value - last) / 1000) : null;
});
/**
 * Live source is behind or unreachable (shown as a notice, not only in the chip). Judged by the
 * source's own update time (the feed's status), never by the age of the buses on screen: one
 * silent bus opened alone says nothing about the feed.
 */
export const feedStale = computed(() => {
  const s = feedStatus.value;
  if (liveUnavailable.value) return true;
  return s === 'offline' || (s === 'reconnecting' && fleetLoaded.value);
});
/** Today in the network's timezone, on the server-corrected clock. */
export const localNow = computed(() => localTime(clock.value + clockOffsetMs.value));
/** Network validity has ended (YYYYMMDD compare). */
export const networkExpired = computed(() => {
  const f = feedInfo.value;
  return !!f && /^\d{8}$/.test(f.end) && localNow.value.date > f.end;
});

let engine: AppEngine | null = null;
let feed: AppFeed | null = null;
export const getEngine = (): AppEngine | null => engine;

/** Last-two-fixes memory of every bus (tells "stopped" from "unknown" when speed is null). */
export const motion = new MotionTracker();
/** Recent matched positions of every bus (when it passed a stop). */
export const passes = new PassTracker();
function notePasses(eng: AppEngine, fixes: VehicleFix[]): void {
  for (const f of fixes)
    passes.note(f.id, eng.fixMatch ? eng.fixMatch(f.id) : null, f.transmittedAt);
}
/** Vehicles the engine tracks right now (the feed's subset), refreshed every second. */
export const trackedCount = computed(() => {
  const now = clock.value;
  void fleetLoaded.value;
  return engine ? engine.views(now).length : 0;
});

/**
 * Line in focus (direction colours on the map, the route drawn); null = none. In the vehicle view
 * it is the followed bus's line, reported or inferred.
 */
export const selectedLineId = computed<string | null>(() => {
  const r = route.value;
  if (r.view === 'line') return r.lineId;
  if (r.view === 'vehicle') {
    // Re-evaluated every second; the computed only notifies when the line actually changes.
    const now = clock.value; // read first: subscribes even before the engine exists
    const v = engine?.view(r.vehicleId, now);
    const net = network.value;
    return v && net ? vehicleLine(net, v).lineId : null;
  }
  return null;
});

/** Stops listed in Perto: the nearest ones once the location is known. */
export const nearStopIds = computed<string[]>(() => {
  const pos = userPos.value;
  const net = network.value;
  if (locStatus.value !== 'ok' || !pos || !net) return [];
  return nearestStops(net.stops, pos.lat, pos.lng).map((n) => n.stop.id);
});

/**
 * Lines of stops with an unfired "Me avise" alert (set by src/state/alertWatch.ts): fetched on any
 * screen so the alert can fire, never drawn on the map.
 */
export const watchLines = signal<readonly string[]>([]);

/** What this screen needs: the buses the map draws and the feed fetches (src/state/interest.ts). */
export const interest = computed<Interest>(() => {
  const r = route.value;
  return interestOf({
    route: r,
    net: network.value,
    favLines: favorites.value.lines,
    nearStops: r.view === 'near' ? nearStopIds.value : [],
    vehicleLine: r.view === 'vehicle' ? selectedLineId.value : null,
    tripLines: r.view === 'trip' || r.view === 'near' ? tripLines.value : [],
    watchLines: watchLines.value,
  });
});

/**
 * The map draws buses of these lines (reported or inferred) and these bus ids, nothing else; with
 * an itinerary open, only buses on its ridden trajetos.
 */
export const mapScope = computed(() => {
  const it = interest.value;
  const draw = route.value.view === 'trip' ? tripDraw.value : null;
  return { lines: new Set(it.lines), ids: new Set(it.ids), trajetos: draw?.trajetos ?? null };
});

/**
 * Age in seconds of the newest position on the map; null with no bus drawn. The feed also carries
 * buses that are never drawn (probes), whose age would pass for that of the ones on screen.
 */
export const shownAgeSec = computed<number | null>(() => {
  const now = clock.value;
  void fleetLoaded.value;
  const net = network.value;
  const { lines, ids, trajetos } = mapScope.value;
  if (!engine || !net) return null;
  let age = Infinity;
  for (const v of engine.views(now)) {
    const drawn =
      ids.has(v.fix.id) ||
      (trajetos
        ? trajetos.has(vehicleTrajetoId(v) ?? '')
        : lines.has(vehicleLine(net, v).lineId ?? ''));
    if (drawn && v.ageSec < age) age = v.ageSec;
  }
  return age === Infinity ? null : age;
});

/** No line, stop or bus to show: no bus on the map and no live request at all. */
export const liveIdle = computed(() => {
  const it = interest.value;
  return !it.all && it.lines.length === 0 && it.ids.length === 0 && it.watch.length === 0;
});

function noteFixes(fixes: VehicleFix[]): void {
  let max = lastFixAt.peek();
  for (const f of fixes) if (f.transmittedAt > max) max = f.transmittedAt;
  if (max !== lastFixAt.peek()) lastFixAt.value = max;
}

// ---------------------------------------------------------------- favourites

const storage = safeLocalStorage();
/** The first open of the installed app on an iPhone starts empty: the Safari favourites come by cookie. */
function initialFavorites(): Favorites {
  const own = readFavorites(storage);
  if (own.lines.length || own.stops.length || !isStandalone()) return own;
  const carried = takeStashedFavorites();
  if (!carried) return own;
  writeFavorites(storage, carried);
  return carried;
}
export const favorites = signal<Favorites>(initialFavorites());

function saveFavs(f: Favorites): void {
  favorites.value = f;
  writeFavorites(storage, f);
}
export const toggleFavLine = (id: string) =>
  saveFavs({ ...favorites.value, lines: toggleId(favorites.value.lines, id) });
export const toggleFavStop = (id: string) =>
  saveFavs({ ...favorites.value, stops: toggleId(favorites.value.stops, id) });

// ---------------------------------------------------------------- boot

let clockTimer: ReturnType<typeof setInterval> | null = null;
function setClockRunning(on: boolean): void {
  if (on && !clockTimer) {
    clock.value = Date.now();
    clockTimer = setInterval(() => (clock.value = Date.now()), 1000);
  } else if (!on && clockTimer) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
}

let realtime: Promise<RealtimeDeps> | null = null;
export async function loadNetworkOnce(): Promise<void> {
  networkError.value = false;
  // The engine and feed chunk downloads while network.json does; the engine exists whenever the
  // network does, as before the split.
  realtime ??= loadRealtime();
  let n: AppNetwork;
  let rt: RealtimeDeps;
  try {
    [n, rt] = await Promise.all([loadNetwork(), realtime]);
  } catch (err) {
    console.error('loadNetwork failed', err);
    realtime = null;
    networkError.value = true;
    return;
  }
  network.value = n;
  setRouterNetwork(n);
  startRealtime(n, rt);
}

/** A rebuilt network file may renumber or redraw trajetos: nothing learned on another one is kept. */
function networkKey(n: AppNetwork): string {
  const f = n.feed;
  return f
    ? `${f.publisher}|${f.version}|${f.start}|${f.end}|${f.loadedAt}|${n.builtAt}`
    : `fake|${n.builtAt}`;
}

function startRealtime(n: AppNetwork, { createEngine, createFeed }: RealtimeDeps): void {
  if (engine) return;
  // Pace prior for today's day type in the network's timezone, swapped at local midnight.
  const tripMin = n.tripMinByTrajeto;
  let first: Map<string, number> | undefined;
  const switchDay = dayTypeSwitch((d) => {
    if (!tripMin || tripMin.size === 0) return;
    const prior = pacePriorFor(n, tripMin, d);
    if (!engine) first = prior;
    else engine.setPacePrior?.(prior);
  });
  switchDay(Date.now() + clockOffsetMs.peek());
  const eng = createEngine(n, first ? { pacePrior: first } : {});
  engine = eng;
  effect(() => void switchDay(clock.value + clockOffsetMs.value));
  const { exportModel, importModel } = eng;
  if (exportModel && importModel) {
    persistModel(
      { exportModel: () => exportModel.call(eng), importModel: (j) => importModel.call(eng, j) },
      storage,
      networkKey(n),
    );
  }
  const noteOffset = () => {
    const o = feed?.clockOffsetMs?.();
    if (o !== undefined && Math.abs(o - clockOffsetMs.peek()) > 500) clockOffsetMs.value = o;
  };
  feed = createFeed(
    {
      onSnapshot(fixes) {
        eng.ingestSnapshot(fixes);
        motion.replace(fixes);
        notePasses(eng, fixes);
        // Another screen's buses say nothing about how current this one is.
        lastFixAt.value = fixes.reduce((m, f) => Math.max(m, f.transmittedAt), 0);
        noteOffset();
        fleetLoaded.value = true;
      },
      onUpsert(fixes) {
        eng.ingest(fixes);
        motion.note(fixes);
        notePasses(eng, fixes);
        noteFixes(fixes);
        noteOffset();
      },
      onRemove(ids) {
        eng.remove(ids);
        motion.remove(ids);
        passes.remove(ids);
      },
      onStatus(s) {
        feedStatus.value = s;
      },
    },
    { onUnavailable: (u) => (liveUnavailable.value = u) },
  );
  // Only what the screen shows travels (src/state/interest.ts); nothing to show, no request.
  const f = feed;
  // Line memory and timetable as inference evidence (docs/precisao-linha-nao-informada.md): the
  // feed fetches the memory hourly and on opening a line, stop or bus (5 min at least between
  // requests), never with "Economia de dados"; the timetable only once a view has loaded it.
  f.onLineMemory?.((json) => eng.importLineMemory?.(json));
  effect(() => {
    const s = schedules.value;
    if (s) eng.setTimetable?.(s);
  });
  let lastQuery: string | null = null;
  effect(() => {
    const sub = subsetOf(n, interest.value);
    const q = subsetQuery(sub);
    if (q !== lastQuery) {
      lastQuery = q;
      if (q !== '') fleetLoaded.value = false;
      f.setSubset?.(q === '' ? null : sub);
    }
  });
  effect(() => f.setSaver?.(saverOn.value));
  if (pageHidden.peek()) f.pause();
  effect(() => {
    const { view } = route.value;
    if (view === 'line' || view === 'stop' || view === 'vehicle') f.refreshLineMemory?.();
  });
}

export function startApp(): void {
  startSaver();
  startGlass();
  startTheme();
  startPrefs();
  startLayout();
  startRouter();
  startTrip();
  setClockRunning(!pageHidden.peek());
  document.addEventListener('visibilitychange', () => {
    const hidden = document.hidden;
    pageHidden.value = hidden;
    setClockRunning(!hidden);
    if (hidden) feed?.pause();
    else feed?.resume();
  });
  addEventListener('online', () => (online.value = true));
  addEventListener('offline', () => (online.value = false));
  addEventListener('storage', (e: StorageEvent) => {
    if (e.key === FAVORITES_KEY) favorites.value = readFavorites(storage);
  });
  // Opening a vehicle starts following it, unless Ajustes → "Seguir o ônibus ao abrir" is off.
  let lastVehicle = '';
  effect(() => {
    const r = route.value;
    const id = r.view === 'vehicle' ? r.vehicleId : '';
    if (id !== lastVehicle) {
      lastVehicle = id;
      if (id) following.value = followOnOpen.peek();
    }
  });
  // "Me avise" alerts last 2 h on the device: after a reload or a reopen, their watch resumes.
  try {
    const saved = localStorage.getItem('parada:avisos');
    if (saved && saved !== '[]') {
      void import('./alertWatch').then((m) => m.startAlertWatch());
      void import('./push').then((m) => m.startPush());
    }
  } catch {
    /* no storage: no saved alert */
  }
  void loadNetworkOnce();
}
