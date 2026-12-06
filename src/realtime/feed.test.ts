import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import raw1 from '../../fixtures/gtfs/mapamtu/vehicles-1.json?raw';
import raw2 from '../../fixtures/gtfs/mapamtu/vehicles-2.json?raw';
import type { FeedHandlers } from '../core/contracts';
import type { FeedStatus, VehicleFix } from '../core/types';
import { createFeedWith, parsePayload, type FeedDeps } from './feed';
import { slimUpstream, type SlimBody, type SlimVehicle } from './wire';

const T0 = Date.parse('2026-12-05T16:00:00Z');
const slim1 = slimUpstream(JSON.parse(raw1))!;
const slim2 = slimUpstream(JSON.parse(raw2))!;

type Body = SlimBody & { stale?: boolean };
interface FakeServer {
  /** Payload for the given true instant; null = network error. */
  respond: (trueNow: number) => Body | null;
  latencyMs?: number;
  /** Answer with an ETag (the updatedAt) and 304 to a matching If-None-Match. */
  etags?: boolean;
}

function harness(server: FakeServer, opts: { deviceSkewMs?: number; online?: boolean } = {}) {
  const skew = opts.deviceSkewMs ?? 0;
  const latency = server.latencyMs ?? 200;
  let online = opts.online ?? true;
  let connectivity: ((o: boolean) => void) | null = null;
  const requests: { at: number; signal: AbortSignal; url: string; inm: string | null }[] = [];
  const statuses: FeedStatus[] = [];
  const snapshots: VehicleFix[][] = [];
  const upserts: VehicleFix[][] = [];
  const removes: string[][] = [];
  const arrivals: { at: number; body: Body }[] = [];
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const deps: FeedDeps = {
    url: '/api/vehicles',
    async fetch(url, init) {
      const inm = init.headers?.['If-None-Match'] ?? null;
      requests.push({ at: Date.now(), signal: init.signal, url, inm });
      await sleep(latency / 2);
      if (init.signal.aborted) throw new DOMException('aborted', 'AbortError');
      const stamp = Date.now();
      const body = server.respond(stamp);
      await sleep(latency / 2);
      if (init.signal.aborted) throw new DOMException('aborted', 'AbortError');
      if (!body) throw new TypeError('network');
      const etag = `"${body.updatedAt}"`;
      if (server.etags && inm === etag) return new Response(null, { status: 304 });
      arrivals.push({ at: Date.now(), body });
      return new Response(JSON.stringify({ now: stamp, ...body }), {
        headers: server.etags ? { etag } : {},
      });
    },
    now: () => Date.now() + skew,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    random: () => 0.5,
    isOnline: () => online,
    onConnectivity(fn) {
      connectivity = fn;
      return () => (connectivity = null);
    },
  };
  const handlers: FeedHandlers = {
    onSnapshot: (f) => snapshots.push(f),
    onUpsert: (f) => upserts.push(f),
    onRemove: (ids) => removes.push(ids),
    onStatus: (s) => statuses.push(s),
  };
  const feed = createFeedWith(deps, handlers);
  return {
    feed,
    deps,
    requests,
    statuses,
    snapshots,
    upserts,
    removes,
    arrivals,
    run: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    setOnline(o: boolean) {
      online = o;
      connectivity?.(o);
    },
  };
}

/** Upstream refreshing every `period` ms from `phase`, optionally with per-update jitter. */
function cadenceServer(
  period: number,
  phase: number,
  jitter: (k: number) => number = () => 0,
): FakeServer {
  return {
    respond(now) {
      let k = Math.floor((now - T0 - phase) / period);
      while (k >= 0 && T0 + phase + k * period + jitter(k) > now) k--;
      const updatedAt = k < 0 ? T0 - 1000 : T0 + phase + k * period + jitter(k);
      return { updatedAt, v: (k & 1 ? slim2 : slim1).v };
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('cadence', () => {
  it('locks onto a 30 s upstream within three updates, ~1 request per update', async () => {
    const period = 30_000;
    const phase = 7_000;
    const h = harness(cadenceServer(period, phase));
    await h.run(10 * 60_000);
    const updateIdx = (t: number) => Math.floor((t - T0 - phase) / period);
    // After the third update the feed is locked: one request per update, landing just after it.
    const locked = h.requests.filter((r) => updateIdx(r.at) >= 3);
    const perUpdate = new Map<number, number>();
    for (const r of locked)
      perUpdate.set(updateIdx(r.at), (perUpdate.get(updateIdx(r.at)) ?? 0) + 1);
    expect([...perUpdate.values()].every((n) => n === 1)).toBe(true);
    const lags = locked.map((r) => r.at - (T0 + phase + updateIdx(r.at) * period));
    expect(Math.max(...lags)).toBeLessThan(2500);
    const ages = h.arrivals
      .filter((a) => a.at > T0 + phase + 3 * period)
      .map((a) => a.at - a.body.updatedAt);
    expect(Math.max(...ages)).toBeLessThan(2500);
    expect(h.statuses).toEqual(['connecting', 'live']);
  });

  it('handles jittery updates with a few quick re-checks', async () => {
    // Real samples moved 31.7 s; jitter each update by up to ±1.5 s.
    const jitter = (k: number) => (((k * 7919) % 11) - 5) * 300;
    const h = harness(cadenceServer(30_000, 3_000, jitter));
    await h.run(15 * 60_000);
    const late = h.arrivals.filter((a) => a.at > T0 + 3 * 60_000);
    const updates = new Set(late.map((a) => a.body.updatedAt)).size;
    expect(late.length / updates).toBeLessThan(1.8);
    const firstSeen = new Map<number, number>();
    for (const a of late)
      if (!firstSeen.has(a.body.updatedAt)) firstSeen.set(a.body.updatedAt, a.at);
    const lag = [...firstSeen].map(([u, at]) => at - u).sort((a, b) => a - b);
    expect(lag[lag.length >> 1]).toBeLessThan(3000);
    expect(Math.max(...lag)).toBeLessThan(6000);
  });

  it('polls every 15 s until the cadence is known', async () => {
    const h = harness(cadenceServer(30_000, 0));
    await h.run(1);
    await h.run(31_000);
    expect(h.requests.map((r) => r.at - T0)).toEqual([0, 15_200, 30_400]);
  });
});

describe('diffing', () => {
  it('snapshot, then upserts for changes and removal after two absences', async () => {
    const seq: Body[] = [
      { updatedAt: T0 - 5000, v: slim1.v },
      { updatedAt: T0 + 10_000, v: slim2.v },
      { updatedAt: T0 + 25_000, v: slim2.v },
    ];
    let i = 0;
    const h = harness({ respond: () => seq[Math.min(i, seq.length - 1)]! });
    await h.run(500);
    const valid1 = parsePayload({ updatedAt: 1, v: slim1.v })!.vehicles;
    const valid2 = parsePayload({ updatedAt: 1, v: slim2.v })!.vehicles;
    expect(h.snapshots).toHaveLength(1);
    expect(h.snapshots[0]!.length).toBe(valid1.length);
    expect(valid1.length).toBe(306); // the bus reporting from Belo Horizonte is dropped

    i = 1;
    await h.run(16_000);
    const by1 = new Map(valid1.map((v) => [v.id, v]));
    const expectedUpserts = valid2
      .filter((v) => {
        const p = by1.get(v.id);
        return !p || p.ts !== v.ts || p.lat !== v.lat || p.lng !== v.lng;
      })
      .map((v) => v.id)
      .sort();
    expect(h.upserts).toHaveLength(1);
    expect(h.upserts[0]!.map((f) => f.id).sort()).toEqual(expectedUpserts);
    expect(h.removes).toHaveLength(0); // absent once: kept

    i = 2;
    await h.run(16_000);
    const ids2 = new Set(valid2.map((v) => v.id));
    const gone = valid1
      .filter((v) => !ids2.has(v.id))
      .map((v) => v.id)
      .sort();
    expect(gone.length).toBeGreaterThan(0);
    expect(h.removes).toEqual([gone]);
    expect(h.upserts).toHaveLength(1); // nothing changed in the third payload
  });

  it('maps fields per the agreed mapping', async () => {
    const h = harness({ respond: () => ({ updatedAt: T0, v: slim1.v }) });
    await h.run(500);
    const f = h.snapshots[0]!.find((x) => x.id === '144509')!;
    expect(f).toMatchObject({
      prefixo: '1116',
      lineId: '40721',
      lineNumber: '205',
      trajetoId: '150',
      sentido: 'ida',
      headingDeg: 195,
      speedKmh: 17,
      progressPct: null,
      passengers: null,
      etaByStopSec: {},
      ignition: true,
      offRoute: false,
      offline: false,
    });
    const unassigned = h.snapshots[0]!.find((x) => x.lineId === null)!;
    expect(unassigned).toMatchObject({ lineNumber: null, trajetoId: null, sentido: null });
  });

  it('drops malformed vehicles without throwing', () => {
    const good: SlimVehicle = {
      i: 'x',
      l: '1',
      a: -15.6,
      o: -56.1,
      b: 10,
      s: 20,
      t: 1.8e9,
      r: null,
      n: null,
      p: null,
      d: 1,
    };
    const p = parsePayload({
      updatedAt: 1,
      v: [
        good,
        { ...good, i: 'nan', a: NaN },
        { ...good, i: 'str', o: '-56.1' },
        { ...good, i: 'far', a: -19.8, o: -43.9 },
        { ...good, i: 'zero', a: 0, o: 0 },
        { ...good, i: 'oldts', t: 12 },
        { ...good, i: null },
        { ...good, i: 'sp', s: Infinity, b: 'n' },
        good, // duplicate
        'junk',
      ],
    })!;
    expect(p.vehicles.map((v) => v.id)).toEqual(['x', 'sp']);
    expect(p.vehicles[1]).toMatchObject({ speedKmh: null, headingDeg: null });
    expect(parsePayload({ updatedAt: 'x', v: [] })).toBeNull();
    expect(parsePayload([])).toBeNull();
  });
});

describe('clock offset', () => {
  it('a device clock 107 s slow still yields correct ages', async () => {
    const SKEW = -107_000;
    let trueNow = 0;
    const h = harness(
      {
        latencyMs: 400,
        respond: (now) => {
          trueNow = now;
          return {
            updatedAt: now - 2000,
            v: [{ ...slim1.v[0]!, t: Math.round((now - 40_000) / 1000) }],
          };
        },
      },
      { deviceSkewMs: SKEW },
    );
    await h.run(1000);
    const fix = h.snapshots[0]![0]!;
    const deviceNow = h.arrivals[0]!.at + SKEW;
    const ageSec = (deviceNow - fix.transmittedAt) / 1000;
    const trueAge = (h.arrivals[0]!.at - Math.round((trueNow - 40_000) / 1000) * 1000) / 1000;
    expect(trueAge).toBeGreaterThan(39);
    expect(Math.abs(ageSec - trueAge)).toBeLessThan(0.5);
    expect(fix.receivedAt).toBe(deviceNow);
  });
});

describe('status and backoff', () => {
  it('reconnecting with capped exponential backoff, offline after repeated failures, live again', async () => {
    let down = false;
    const h = harness({ respond: (now) => (down ? null : { updatedAt: now - 1000, v: slim1.v }) });
    await h.run(500);
    expect(h.statuses).toEqual(['connecting', 'live']);
    down = true;
    await h.run(15_000);
    const failAt = h.requests.length;
    await h.run(5 * 60_000);
    const gaps = h.requests
      .slice(failAt - 1)
      .map((r, i, a) => (i ? r.at - a[i - 1]!.at : 0))
      .slice(1);
    // random()=0.5 -> 0.75 × base (1, 2, 4, 8, 16, 30 s) plus 200 ms latency
    expect(gaps.slice(0, 6)).toEqual([950, 1700, 3200, 6200, 12_200, 22_700]);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(30_200);
    expect(h.statuses).toEqual(['connecting', 'live', 'reconnecting', 'offline']);
    down = false;
    await h.run(30_000);
    expect(h.statuses.at(-1)).toBe('live');
  });

  it('stays connecting until the first payload', async () => {
    let down = true;
    const h = harness({ respond: (now) => (down ? null : { updatedAt: now, v: slim1.v }) });
    await h.run(3000);
    expect(h.statuses).toEqual(['connecting']);
    down = false;
    await h.run(5000);
    expect(h.statuses).toEqual(['connecting', 'live']);
  });

  it('stale or old payloads report reconnecting', async () => {
    let body: (now: number) => Body = (now) => ({ updatedAt: now, v: slim1.v });
    const h = harness({ respond: (now) => body(now) });
    await h.run(500);
    body = (now) => ({ updatedAt: now - 5000, v: slim1.v, stale: true });
    await h.run(15_000);
    expect(h.statuses.at(-1)).toBe('reconnecting');
    body = (now) => ({ updatedAt: now, v: slim1.v });
    await h.run(5000);
    expect(h.statuses.at(-1)).toBe('live');
    body = (now) => ({ updatedAt: now - 10 * 60_000, v: slim1.v });
    await h.run(20_000);
    expect(h.statuses.at(-1)).toBe('reconnecting');
  });

  it('offline while navigator is offline, fetches when it comes back', async () => {
    const h = harness({ respond: (now) => ({ updatedAt: now, v: slim1.v }) }, { online: false });
    await h.run(10_000);
    expect(h.requests).toHaveLength(0);
    expect(h.statuses).toEqual(['connecting', 'offline']);
    h.setOnline(true);
    await h.run(500);
    expect(h.requests).toHaveLength(1);
    expect(h.statuses.at(-1)).toBe('live');
  });
});

describe('setLines', () => {
  it('filters client-side and re-emits a snapshot at once', async () => {
    const h = harness({ respond: () => ({ updatedAt: T0, v: slim1.v }) });
    h.feed.setLines(['40721']); // before the first payload: just stored
    expect(h.snapshots).toHaveLength(0);
    await h.run(500);
    expect(h.snapshots[0]!.length).toBeGreaterThan(0);
    expect(h.snapshots[0]!.every((f) => f.lineId === '40721')).toBe(true);
    h.feed.setLines([]);
    expect(h.snapshots).toHaveLength(2);
    expect(h.snapshots[1]!.length).toBe(306);
    expect(h.requests).toHaveLength(1); // no extra fetch
  });

  it('only upserts/removes vehicles of the selected lines', async () => {
    let v = slim1.v;
    const h = harness({ respond: () => ({ updatedAt: T0, v }) });
    await h.run(500);
    h.feed.setLines(['40721']);
    const onLine = slim1.v.filter((x) => x.r === '40721');
    v = slim1.v.map((x) => ({ ...x, t: x.t + 30 }));
    await h.run(16_000);
    expect(h.upserts[0]!.map((f) => f.id).sort()).toEqual(onLine.map((x) => x.i).sort());
    // one bus switches to another line: removed from the filtered view
    v = v.map((x) => (x.i === onLine[0]!.i ? { ...x, r: '99999', t: x.t + 30 } : x));
    await h.run(16_000);
    expect(h.removes.at(-1)).toEqual([onLine[0]!.i]);
  });
});

describe('pause / resume', () => {
  it('pause aborts the request and stops polling; resume fetches when data is old', async () => {
    const h = harness({ latencyMs: 2000, respond: (now) => ({ updatedAt: now, v: slim1.v }) });
    await h.run(16_000); // first payload at 2 s; second request starts at 17 s and takes 2 s
    await h.run(1500);
    const inflight = h.requests.at(-1)!;
    expect(h.requests).toHaveLength(2);
    h.feed.pause();
    expect(inflight.signal.aborted).toBe(true);
    expect(h.statuses.at(-1)).toBe('paused');
    const n = h.requests.length;
    await h.run(5 * 60_000);
    expect(h.requests).toHaveLength(n);
    h.feed.resume();
    expect(h.statuses.at(-1)).toBe('live');
    await h.run(10);
    expect(h.requests).toHaveLength(n + 1);
  });

  it('resume shortly after a payload waits for the schedule', async () => {
    const h = harness({ respond: (now) => ({ updatedAt: now, v: slim1.v }) });
    await h.run(500);
    h.feed.pause();
    await h.run(3000);
    h.feed.resume();
    await h.run(10);
    expect(h.requests).toHaveLength(1);
    await h.run(15_000);
    expect(h.requests).toHaveLength(2);
  });

  it('close stops everything', async () => {
    const h = harness({ respond: (now) => ({ updatedAt: now, v: slim1.v }) });
    await h.run(500);
    h.feed.close();
    await h.run(5 * 60_000);
    expect(h.requests).toHaveLength(1);
  });
});

describe('subset, idle, hidden, offline and data saver', () => {
  const sub = (lines: string[]) => ({ lines, boxes: [], ids: [], probe: 2 });

  it('nothing to show: no request at all, an empty snapshot, paused', async () => {
    const h = harness(cadenceServer(16_000, 0));
    h.feed.setSubset(null);
    await h.run(10 * 60_000);
    expect(h.requests).toHaveLength(0);
    expect(h.snapshots).toEqual([[]]);
    expect(h.statuses.at(-1)).toBe('paused');
    // Something to show again: polls at once, with the subset in the URL.
    h.feed.setSubset(sub(['40721']));
    await h.run(1000);
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0]!.url).toBe('/api/vehicles?linhas=40721&amostra=2');
    expect(h.statuses.at(-1)).toBe('live');
  });

  it('a changed subset is fetched at once and replaces membership', async () => {
    const h = harness(cadenceServer(16_000, 0));
    h.feed.setSubset(sub(['a']));
    await h.run(1000);
    expect(h.snapshots).toHaveLength(1);
    h.feed.setSubset(sub(['b']));
    await h.run(1000);
    expect(h.requests.map((r) => r.url)).toEqual([
      '/api/vehicles?linhas=a&amostra=2',
      '/api/vehicles?linhas=b&amostra=2',
    ]);
    expect(h.snapshots).toHaveLength(2); // the new subset's first payload is a fresh snapshot
  });

  it('no polling while hidden; an immediate refresh on return once a period passed', async () => {
    const h = harness(cadenceServer(16_000, 0));
    h.feed.setSubset(sub(['a']));
    await h.run(1000);
    h.feed.pause();
    const n = h.requests.length;
    await h.run(5 * 60_000);
    expect(h.requests).toHaveLength(n);
    h.feed.resume();
    await h.run(500);
    expect(h.requests).toHaveLength(n + 1);
  });

  it('no request while offline', async () => {
    const h = harness(cadenceServer(16_000, 0), { online: false });
    h.feed.setSubset(sub(['a']));
    await h.run(5 * 60_000);
    expect(h.requests).toHaveLength(0);
    h.setOnline(true);
    await h.run(500);
    expect(h.requests).toHaveLength(1);
  });

  it('data saver: one request a minute at most, still just after an update', async () => {
    const h = harness(cadenceServer(16_000, 3_000));
    h.feed.setSaver(true);
    h.feed.setSubset(sub(['a']));
    await h.run(10 * 60_000);
    const gaps = h.requests.slice(1).map((r, i) => r.at - h.requests[i]!.at);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(60_000);
    expect(h.requests.length).toBeLessThanOrEqual(11);
    // Ages stay real: the fixes keep their transmit time, nothing is re-stamped.
    const last = h.arrivals.at(-1)!;
    expect(h.snapshots.length + h.upserts.length).toBeGreaterThan(0);
    expect(last.at - last.body.updatedAt).toBeLessThan(5000);
  });

  it('sends If-None-Match and treats a 304 as no new update', async () => {
    let updatedAt = T0 - 1000;
    const h = harness({ etags: true, respond: () => ({ updatedAt, v: slim1.v }) });
    h.feed.setSubset(sub(['40721']));
    await h.run(1000);
    expect(h.requests[0]!.inm).toBeNull();
    await h.run(16_000);
    expect(h.requests[1]!.inm).toBe(`"${updatedAt}"`);
    expect(h.arrivals).toHaveLength(1); // the 304 carried nothing
    expect(h.statuses.at(-1)).toBe('live');
    updatedAt = T0 + 20_000;
    await h.run(16_000);
    expect(h.arrivals).toHaveLength(2);
  });
});
