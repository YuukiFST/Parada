/**
 * Polling client for the slim vehicles payload (see ./wire.ts). Implements the `Feed` contract.
 *
 * - Cadence: learns the upstream period from successive distinct `updatedAt` values and fetches
 *   just after the next expected update; quick re-fetches when it has not landed yet. Fixed 15 s
 *   interval until two update intervals have been seen.
 * - Clock: `now` stamped by the proxy gives offset = serverNow − midpoint(send, headers); the body's
 *   download time is left out, so a slow network does not make positions look newer. The
 *   sample with the smallest round trip among recent ones wins. `transmittedAt = ts − offset`, so
 *   it and `receivedAt` are both in the device's clock domain.
 * - Diffing: snapshot first, then upserts for changed vehicles and removals after two consecutive
 *   absences. `setLines` filters client-side and re-emits a snapshot.
 * - Subset (subset.ts): `setSubset` asks the server for only the buses a screen needs. An empty
 *   subset stops polling altogether (status `paused`, empty snapshot). A changed subset is fetched
 *   at once and its first payload is a fresh snapshot (membership reset).
 * - Conditional requests: the ETag of the last body is sent as `If-None-Match`; a 304 counts as
 *   "no new update" (no body, no bytes for the vehicles).
 * - Data saver (`setSaver`): at most one request per `SAVER_INTERVAL_MS`, still placed just after
 *   an upstream update. Ages stay those of the fixes, so nothing looks fresher than it is.
 * - Line memory (`onLineMemory`): with a listener, `memoryUrl` (GET /api/memoria, 1 to 5 KB
 *   gzip) is fetched alongside the first vehicles request that has something to show, then once per
 *   `MEMORY_REFRESH_MS`, or sooner when a line, stop or bus is opened (`refreshLineMemory`), at
 *   most once per `MEMORY_OPEN_MS`, then with the next vehicles request; never under data saver, while paused or offline. The body goes
 *   to the listener as text (the engine's `importLineMemory`).
 */
import type { Feed, FeedHandlers } from '../core/contracts';
import type { FeedStatus, VehicleFix } from '../core/types';
import { expandCompact, isEmptySubset, subsetQuery, type Subset } from './subset';
import { slimUpstream } from './wire';

export interface FeedDeps {
  url: string;
  fetch: (
    url: string,
    init: { signal: AbortSignal; cache: RequestCache; headers?: Record<string, string> },
  ) => Promise<Response>;
  now: () => number; // device clock, ms
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  random: () => number;
  isOnline: () => boolean;
  /** Subscribe to online/offline changes; returns an unsubscribe function. */
  onConnectivity: (fn: (online: boolean) => void) => () => void;
  /** GET /api/memoria (last reported line per bus); null or absent: never fetched. */
  memoryUrl?: string | null;
}

export const FALLBACK_INTERVAL_MS = 15_000;
export const UPDATE_MARGIN_MS = 1500;
export const QUICK_RETRY_MS = [2000, 3000, 5000] as const;
export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 30_000;
export const OFFLINE_AFTER_FAILURES = 4;
export const REQUEST_TIMEOUT_MS = 12_000;
/** Data saver: at most one request per this interval (about every fourth update upstream). */
export const SAVER_INTERVAL_MS = 60_000;
/** The line memory is fetched again after this long (lines change rarely within a day). */
export const MEMORY_REFRESH_MS = 3600_000;
/** …and retried after this long when the request failed. */
export const MEMORY_RETRY_MS = 300_000;
/** Opening a line, stop or bus fetches it again when the last request is at least this old. */
export const MEMORY_OPEN_MS = 300_000;
/** A subset change waits this long for the next one (a route change sets several signals). */
export const SUBSET_SETTLE_MS = 150;
const MIN_PERIOD_MS = 5000;
const MAX_PERIOD_MS = 120_000;
const OFFSET_SAMPLES = 8;
/** A fix dated later than this has a wrong clock: it would read as brand new however old it is. */
const MAX_FUTURE_SKEW_MS = 30_000;
/** Upstream period until it is learned (measured 15.8 to 16.3 s). */
const SOURCE_PERIOD_MS = 16_000;

/** Broad box around Cuiabá and Várzea Grande; the feed carries strays (e.g. a bus in BH). */
export const FEED_BBOX = { south: -16.3, north: -15.0, west: -56.8, east: -55.4 } as const;

interface Entry {
  fix: VehicleFix;
  ts: number; // raw fix time, server clock seconds
  misses: number;
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const optId = (x: unknown): string | null =>
  typeof x === 'string' && x.length > 0 && x.length <= 64 ? x : finite(x) ? String(x) : null;

interface ParsedVehicle {
  id: string;
  prefixo: string;
  lat: number;
  lng: number;
  headingDeg: number | null;
  speedKmh: number | null;
  ts: number;
  lineId: string | null;
  lineNumber: string | null;
  trajetoId: string | null;
  dir: 0 | 1 | null;
  empresa?: string | null;
}

/** Defensive validation of one slim vehicle; null drops it. */
export function parseVehicle(x: unknown): ParsedVehicle | null {
  if (!isObj(x)) return null;
  const id = optId(x.i);
  const { a: lat, o: lng, t: ts } = x;
  if (id === null || !finite(lat) || !finite(lng) || !finite(ts) || ts < 1e9) return null;
  if (lat < FEED_BBOX.south || lat > FEED_BBOX.north) return null;
  if (lng < FEED_BBOX.west || lng > FEED_BBOX.east) return null;
  const b = x.b;
  const s = x.s;
  return {
    id,
    prefixo: optId(x.l) ?? id,
    lat,
    lng,
    headingDeg: finite(b) ? ((b % 360) + 360) % 360 : null,
    // Missing or implausible speed is unknown (null), never 0: 0 means stopped.
    speedKmh: finite(s) && s >= 0 && s < 200 ? s : null,
    ts,
    lineId: optId(x.r),
    lineNumber: optId(x.n),
    trajetoId: optId(x.p),
    dir: x.d === 0 || x.d === 1 ? x.d : null,
    empresa: optId(x.e),
  };
}

interface ParsedPayload {
  serverNow: number | null;
  stale: boolean;
  updatedAt: number;
  vehicles: ParsedVehicle[];
}

/** Slim payload (or the raw upstream shape) -> validated vehicles; null when unusable. */
export function parsePayload(x: unknown): ParsedPayload | null {
  if (!isObj(x)) return null;
  let body: Obj = x;
  if (Array.isArray(x.vehicles)) {
    const slim = slimUpstream(x);
    if (!slim) return null;
    body = { ...slim, now: x.now, stale: x.stale };
  }
  if (!finite(body.updatedAt) || !Array.isArray(body.v)) return null;
  const rows =
    body.f === 2 ? expandCompact(body.updatedAt, body.v as unknown[]) : (body.v as unknown[]);
  const vehicles: ParsedVehicle[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const p = parseVehicle(r);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      vehicles.push(p);
    }
  }
  return {
    serverNow: finite(body.now) ? body.now : null,
    stale: body.stale === true,
    updatedAt: body.updatedAt,
    vehicles,
  };
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * Upstream period from successive distinct update instants. Each interval is a candidate; it is
 * supported by every interval that is a near-integer multiple of it (a missed update shows up as a
 * double interval). Needs two supporting intervals; returns the median of the folded supporters.
 */
export function estimatePeriod(updates: number[]): number | null {
  const diffs: number[] = [];
  for (let i = 1; i < updates.length; i++) diffs.push(updates[i]! - updates[i - 1]!);
  let best: number[] = [];
  for (const c of diffs) {
    if (c < MIN_PERIOD_MS || c > MAX_PERIOD_MS) continue;
    const folded: number[] = [];
    for (const d of diffs) {
      const k = Math.round(d / c);
      if (k >= 1 && k <= 3 && Math.abs(d / c - k) <= 0.12) folded.push(d / k);
    }
    if (
      folded.length > best.length ||
      (folded.length === best.length && median(folded) < median(best))
    ) {
      best = folded;
    }
  }
  return best.length >= 2 ? median(best) : null;
}

export interface SubsetFeed extends Feed {
  clockOffsetMs(): number;
  /**
   * What the server should send: null or an empty subset stops polling. Without a call the feed
   * polls the whole fleet in the legacy format (the contract's behaviour).
   */
  setSubset(subset: Subset | null): void;
  /** Data saver on or off (see SAVER_INTERVAL_MS). */
  setSaver(on: boolean): void;
  /** Listener for the line memory body (see MEMORY_REFRESH_MS); null stops fetching it. */
  onLineMemory(fn: ((json: string) => void) | null): void;
  /** A line, stop or bus was opened: see MEMORY_OPEN_MS. */
  refreshLineMemory(): void;
}

export function createFeedWith(deps: FeedDeps, handlers: FeedHandlers): SubsetFeed {
  let status: FeedStatus | null = null;
  let closed = false;
  let paused = false;
  let statusBeforePause: FeedStatus = 'connecting';
  let timer: unknown = null;
  let inflight: AbortController | null = null;

  // Data
  const fleet = new Map<string, Entry>();
  const emitted = new Set<string>();
  let haveSnapshot = false;
  let lineFilter: Set<string> | null = null;
  /** Query of the current subset; null = legacy whole fleet; '' = nothing to show. */
  let query: string | null = null;
  let etag: string | null = null;
  /** The next payload replaces membership (first payload of a new subset). */
  let fresh = false;
  let saver = false;
  let lastRequestAt: number | null = null;
  let memoryFn: ((json: string) => void) | null = null;
  let memoryDueAt = 0; // device ms
  let memoryAskedAt = -Infinity;
  let memoryBusy = false;
  const idle = () => query === '';

  // Timing
  const offsetSamples: { offset: number; rtt: number }[] = [];
  let offsetMs = 0; // server − device
  const updates: number[] = []; // distinct updatedAt values, server clock
  let periodMs: number | null = null;
  let lastUpdatedAt: number | null = null;
  let lastPayloadDeviceAt: number | null = null;
  let quickRetries = 0;
  let failures = 0;

  const setStatus = (s: FeedStatus) => {
    if (closed || s === status) return;
    status = s;
    handlers.onStatus(s);
  };

  const visible = (e: Entry) =>
    lineFilter === null || (e.fix.lineId !== null && lineFilter.has(e.fix.lineId));

  function schedule(ms: number) {
    if (closed || paused || idle()) return;
    if (timer !== null) deps.clearTimeout(timer);
    timer = deps.setTimeout(
      () => {
        timer = null;
        void poll();
      },
      Math.max(0, ms),
    );
  }

  function recordOffset(serverNow: number, t0: number, t1: number) {
    const rtt = t1 - t0;
    if (rtt < 0 || rtt > REQUEST_TIMEOUT_MS) return;
    offsetSamples.push({ offset: serverNow - (t0 + t1) / 2, rtt });
    if (offsetSamples.length > OFFSET_SAMPLES) offsetSamples.shift();
    let best = offsetSamples[0]!;
    for (const s of offsetSamples) if (s.rtt < best.rtt) best = s;
    offsetMs = best.offset;
  }

  function recordUpdate(updatedAt: number): boolean {
    if (lastUpdatedAt !== null && updatedAt <= lastUpdatedAt) return false;
    lastUpdatedAt = updatedAt;
    updates.push(updatedAt);
    if (updates.length > 7) updates.shift();
    if (updates.length >= 3) {
      const est = estimatePeriod(updates);
      if (est !== null) periodMs = est;
    }
    return true;
  }

  function toFix(p: ParsedVehicle, receivedAt: number): VehicleFix {
    const transmittedAt = Math.min(p.ts * 1000 - offsetMs, receivedAt);
    return {
      id: p.id,
      prefixo: p.prefixo,
      lat: p.lat,
      lng: p.lng,
      headingDeg: p.headingDeg,
      speedKmh: p.speedKmh,
      transmittedAt,
      receivedAt,
      lineId: p.lineId,
      lineNumber: p.lineNumber,
      trajetoId: p.trajetoId,
      sentido: p.dir === 0 ? 'ida' : p.dir === 1 ? 'volta' : null,
      progressPct: null,
      passengers: null,
      empresa: p.empresa ?? null,
      etaByStopSec: {},
      ignition: true,
      offRoute: false,
      offline: false,
    };
  }

  function emitSnapshot() {
    const out: VehicleFix[] = [];
    emitted.clear();
    for (const e of fleet.values()) {
      if (!visible(e)) continue;
      emitted.add(e.fix.id);
      out.push(e.fix);
    }
    handlers.onSnapshot(out);
  }

  function apply(p: ParsedPayload, receivedAt: number) {
    const serverNowMs = p.serverNow ?? receivedAt + offsetMs;
    const changed = new Set<string>();
    const present = new Set<string>();
    for (const v of p.vehicles) {
      if (v.ts * 1000 > serverNowMs + MAX_FUTURE_SKEW_MS) continue;
      present.add(v.id);
      const prev = fleet.get(v.id);
      if (prev) {
        prev.misses = 0;
        if (v.ts < prev.ts) continue; // out of order
        const f = prev.fix;
        if (
          v.ts === prev.ts &&
          v.lat === f.lat &&
          v.lng === f.lng &&
          v.speedKmh === f.speedKmh &&
          v.lineId === f.lineId &&
          v.trajetoId === f.trajetoId
        ) {
          continue;
        }
      }
      fleet.set(v.id, { fix: toFix(v, receivedAt), ts: v.ts, misses: 0 });
      changed.add(v.id);
    }
    for (const [id, e] of fleet) {
      if (present.has(id)) continue;
      e.misses++;
      if (e.misses >= 2 || fresh) fleet.delete(id);
    }

    if (!haveSnapshot || fresh) {
      haveSnapshot = true;
      fresh = false;
      emitSnapshot();
      return;
    }
    const upserts: VehicleFix[] = [];
    const removals: string[] = [];
    for (const id of emitted) {
      const e = fleet.get(id);
      if (!e || !visible(e)) removals.push(id);
    }
    for (const id of removals) emitted.delete(id);
    for (const e of fleet.values()) {
      if (!visible(e)) continue;
      if (!emitted.has(e.fix.id)) {
        emitted.add(e.fix.id);
        upserts.push(e.fix);
      } else if (changed.has(e.fix.id)) {
        upserts.push(e.fix);
      }
    }
    if (removals.length) handlers.onRemove(removals);
    if (upserts.length) handlers.onUpsert(upserts);
  }

  const period = () => periodMs ?? SOURCE_PERIOD_MS;
  const isOld = (updatedAt: number, serverNow: number) =>
    serverNow - updatedAt > 2 * period() + 15_000;

  function backoffDelay(): number {
    const base = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1));
    return base / 2 + deps.random() * (base / 2);
  }

  /** Delay until just after the next expected upstream update, or a retry. */
  function nextDelay(gotNewUpdate: boolean): number {
    const now = deps.now();
    // Data saver: never sooner than SAVER_INTERVAL_MS after the last request.
    const floor = saver && lastRequestAt !== null ? lastRequestAt + SAVER_INTERVAL_MS - now : 0;
    if (periodMs === null || lastUpdatedAt === null)
      return Math.max(floor, saver ? SAVER_INTERVAL_MS : FALLBACK_INTERVAL_MS);
    if (gotNewUpdate) quickRetries = 0;
    let expectedDevice = lastUpdatedAt + periodMs - offsetMs + UPDATE_MARGIN_MS;
    // Saver: the first update due after the floor, so the request still lands just after one.
    if (floor > 0) while (expectedDevice - now < floor) expectedDevice += periodMs;
    if (expectedDevice > now) return expectedDevice - now;
    // Update overdue: a couple of quick checks, then fall back to the fixed interval.
    const retry = QUICK_RETRY_MS[quickRetries];
    quickRetries++;
    return Math.max(floor, retry ?? FALLBACK_INTERVAL_MS);
  }

  function fail() {
    failures++;
    if (failures >= OFFLINE_AFTER_FAILURES || !deps.isOnline()) setStatus('offline');
    else if (haveSnapshot) setStatus('reconnecting');
    schedule(backoffDelay());
  }

  /** Next to a vehicles request or on opening a view, when due: never per poll. */
  function fetchMemory(): void {
    const url = deps.memoryUrl;
    if (!memoryFn || !url || saver || memoryBusy || deps.now() < memoryDueAt) return;
    memoryBusy = true;
    memoryAskedAt = deps.now();
    const ctrl = new AbortController();
    const killer = deps.setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    void deps
      .fetch(url, { signal: ctrl.signal, cache: 'default' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`memoria ${res.status}`);
        const text = await res.text();
        memoryDueAt = deps.now() + MEMORY_REFRESH_MS;
        if (!closed) memoryFn?.(text);
      })
      .catch(() => {
        memoryDueAt = deps.now() + MEMORY_RETRY_MS;
      })
      .finally(() => {
        deps.clearTimeout(killer);
        memoryBusy = false;
      });
  }

  async function poll(): Promise<void> {
    if (closed || paused || idle() || inflight) return;
    if (!deps.isOnline()) {
      setStatus('offline');
      schedule(BACKOFF_CAP_MS); // safety net if the 'online' event is missed
      return;
    }
    fetchMemory();
    const ctrl = new AbortController();
    inflight = ctrl;
    const killer = deps.setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    const t0 = deps.now();
    lastRequestAt = t0;
    const askedQuery = query;
    const url = query ? `${deps.url}${deps.url.includes('?') ? '&' : '?'}${query}` : deps.url;
    let parsed: ParsedPayload | null = null;
    let notModified = false;
    let tag: string | null = null;
    let tHeaders = t0;
    try {
      const res = await deps.fetch(url, {
        signal: ctrl.signal,
        cache: 'no-store',
        ...(etag && !fresh ? { headers: { 'If-None-Match': etag } } : {}),
      });
      tHeaders = deps.now();
      if (res.status === 304) notModified = true;
      else if (res.ok) {
        tag = res.headers.get('etag');
        parsed = parsePayload(await res.json());
      }
    } catch {
      parsed = null;
    } finally {
      deps.clearTimeout(killer);
    }
    if (inflight !== ctrl) return; // aborted by pause()/close()/setSubset()
    inflight = null;
    if (closed || paused || idle()) return;
    if (askedQuery !== query) {
      schedule(0); // the subset changed while this request was out
      return;
    }
    if (notModified && haveSnapshot) {
      failures = 0;
      // Nothing new for two periods: the source stalled, whatever the HTTP status says.
      const stalled = lastUpdatedAt !== null && isOld(lastUpdatedAt, deps.now() + offsetMs);
      setStatus(stalled ? 'reconnecting' : 'live');
      schedule(nextDelay(false));
      return;
    }
    if (!parsed) {
      fail();
      return;
    }
    etag = tag;
    const t1 = deps.now();
    if (parsed.serverNow !== null) recordOffset(parsed.serverNow, t0, tHeaders);
    lastPayloadDeviceAt = t1;
    const isNew = recordUpdate(parsed.updatedAt);
    apply(parsed, t1);
    const serverNow = parsed.serverNow ?? t1 + offsetMs;
    if (parsed.stale || isOld(parsed.updatedAt, serverNow)) {
      setStatus('reconnecting');
      if (parsed.stale) {
        failures++;
        schedule(backoffDelay());
        return;
      }
    } else {
      setStatus('live');
    }
    failures = 0;
    schedule(nextDelay(isNew));
  }

  const unsubscribe = deps.onConnectivity((online) => {
    if (closed || paused) return;
    if (!online) {
      setStatus('offline');
      return;
    }
    failures = 0;
    if (!inflight) schedule(0);
  });

  setStatus('connecting');
  schedule(0);

  return {
    clockOffsetMs: () => offsetMs,
    setSubset(subset) {
      if (closed) return;
      const q = subset === null || isEmptySubset(subset) ? '' : subsetQuery(subset);
      if (q === query) return;
      const wasIdle = idle();
      query = q;
      etag = null;
      fresh = true;
      if (timer !== null) deps.clearTimeout(timer);
      timer = null;
      inflight?.abort();
      inflight = null;
      if (idle()) {
        fleet.clear();
        haveSnapshot = true;
        fresh = false;
        emitSnapshot();
        if (!paused) setStatus('paused');
        return;
      }
      if (wasIdle && !paused) setStatus('connecting');
      schedule(SUBSET_SETTLE_MS);
    },
    onLineMemory(fn) {
      memoryFn = fn;
    },
    refreshLineMemory() {
      if (deps.now() - memoryAskedAt < MEMORY_OPEN_MS) return;
      // It goes with the next vehicles request, which opening a view brings: sent ahead of it, an
      // answer of 429 would have the guard hold the positions back too (src/state/realtimeDeps.ts).
      memoryDueAt = 0;
    },
    setSaver(on) {
      if (closed || saver === on) return;
      saver = on;
      // Turning it off: the next update is fetched as usual; on: the floor applies from now on.
      if (!on && !inflight && timer !== null) schedule(nextDelay(false));
    },
    setLines(lineIds) {
      if (closed) return;
      const next = lineIds.length ? new Set(lineIds) : null;
      lineFilter = next;
      if (haveSnapshot) emitSnapshot();
    },
    pause() {
      if (closed || paused) return;
      statusBeforePause = status ?? 'connecting';
      paused = true;
      if (timer !== null) deps.clearTimeout(timer);
      timer = null;
      inflight?.abort();
      inflight = null;
      setStatus('paused');
    },
    resume() {
      if (closed || !paused) return;
      paused = false;
      if (idle()) return;
      setStatus(
        statusBeforePause === 'offline' && deps.isOnline() ? 'reconnecting' : statusBeforePause,
      );
      const now = deps.now();
      if (lastPayloadDeviceAt === null || now - lastPayloadDeviceAt > period()) schedule(0);
      else schedule(nextDelay(false));
    },
    close() {
      if (closed) return;
      if (timer !== null) deps.clearTimeout(timer);
      timer = null;
      inflight?.abort();
      inflight = null;
      unsubscribe();
      closed = true;
    },
  };
}
