/**
 * Regression (owner's report, 2026-12-10: a tapped bus's line showed no bus while PontoOS showed
 * it): the app's own memory learned only while someone used it, so a bus the MTU later sent without
 * a line was unknown in the morning. The collector learns every minute, /api/memoria serves what it
 * learned, and says how far an unlabelled bus has gone along its remembered line, only for a line
 * of the same service day (owner's choice).
 *
 * A real recording through the real collector (over SQLite with its migration) and the real
 * endpoint; only the line is removed from the feed, as the MTU does.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildPackedRoads } from './coletor/rede.ts';
import { recordedMinutes, startReplay, type RecordedMinute, type Replay } from './coletor/reprise';
import type { PackedRoads } from '../coletor/rede';

/** The MTU reports this bus on line 40721 in the recording, and it drives all through it. */
const BUS = '144509';
const LINE = '40721';
const LABELLED_MINUTES = 5;

interface RawBus {
  id: string;
  lat: number;
  ts: number;
  route?: unknown;
  routeId?: unknown;
  patternId?: unknown;
  headsign?: unknown;
}
interface Raw {
  updatedAt: string;
  vehicles: RawBus[];
}

/** The recorded minute without any line, each bus passed through `change`, `laterS` seconds on. */
function unlabelled(m: RecordedMinute, laterS = 0, change?: (v: RawBus) => void): RecordedMinute {
  const raw = JSON.parse(m.text) as Raw;
  raw.updatedAt = new Date(Date.parse(raw.updatedAt) + laterS * 1000).toISOString();
  for (const v of raw.vehicles) {
    delete v.route;
    delete v.routeId;
    delete v.patternId;
    delete v.headsign;
    v.ts += laterS;
    change?.(v);
  }
  return {
    ...m,
    scheduled: m.scheduled + laterS * 1000,
    at: m.at + laterS * 1000,
    text: JSON.stringify(raw),
  };
}

let packed: PackedRoads;
let minutes: RecordedMinute[];

beforeAll(() => {
  packed = buildPackedRoads();
  minutes = recordedMinutes('fixtures/live/vehicles-2026-12-05.ndjson');
});
afterAll(() => {
  vi.useRealTimers();
});

/** Runs the cron over the minutes; nobody asks for /api/vehicles. */
async function collected(feed: RecordedMinute[]): Promise<Replay> {
  const replay = startReplay(packed);
  for (const m of feed) await replay.minute(m);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(feed.at(-1)!.at);
  return replay;
}

type Row = [string, string | null, number, number?, string?];

/** What a phone gets, from a new isolate: the endpoint keeps what it read for a minute. */
async function memory(replay: Replay): Promise<Row | undefined> {
  vi.resetModules();
  const { onRequest } = await import('../functions/api/memoria');
  const res = await onRequest({
    request: new Request('https://parada.example/api/memoria'),
    env: { BANCO: replay.deps.db },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { m: Record<string, Row> }).m[BUS];
}

describe('the line memory the collector keeps', () => {
  it('remembers a bus sent without a line and counts the metres it goes along that line', async () => {
    const feed = minutes.slice(0, 16).map((m, k) => (k < LABELLED_MINUTES ? m : unlabelled(m)));
    const row = await memory(await collected(feed));
    expect(row?.[0]).toBe(LINE);
    expect(row?.[3]).toBeGreaterThanOrEqual(200);
    // The recording has this bus on the line's ida all through.
    expect(row?.[4]).toBe('ida');
  });

  it('counts nothing for a bus that left its line by some 400 m', async () => {
    const feed = minutes.slice(0, 16).map((m, k) =>
      k < LABELLED_MINUTES
        ? m
        : unlabelled(m, 0, (v) => {
            if (v.id === BUS) v.lat += 0.004;
          }),
    );
    const row = await memory(await collected(feed));
    expect(row?.[0]).toBe(LINE);
    expect(row).toHaveLength(3);
  });

  it("does not follow yesterday's line", async () => {
    // The recording starts at 12:13 in Cuiabá: 15 h on, the service day has turned at 03:00 and the
    // line, still under 18 h old, is served without metres.
    const feed = minutes
      .slice(0, 16)
      .map((m, k) => (k < LABELLED_MINUTES ? m : unlabelled(m, 15 * 3600)));
    const row = await memory(await collected(feed));
    expect(row?.[0]).toBe(LINE);
    expect(row).toHaveLength(3);
  });

  // Follow-up of the /api/vehicles failure of 2026-12-17 (Cloudflare error 1101): a read dies with
  // the rider who started it, and the requests that awaited it died too.
  it('answers the next riders when the one whose read started first has left', async () => {
    const replay = await collected(minutes.slice(0, LABELLED_MINUTES));
    vi.resetModules();
    const { onRequest } = await import('../functions/api/memoria');
    const request = () => new Request('https://parada.example/api/memoria');
    // Dropped with its request: never settles.
    const abandoned = { prepare: () => ({ all: () => new Promise<never>(() => undefined) }) };
    void onRequest({ request: request(), env: { BANCO: abandoned } });
    const res = await Promise.race([
      onRequest({ request: request(), env: { BANCO: replay.deps.db } }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ]);
    expect(res?.status).toBe(200);
    const { m } = (await res!.json()) as { m: Record<string, Row> };
    expect(m[BUS]?.[0]).toBe(LINE);
  });

  it('still answers without the database, or before the collector table exists', async () => {
    const noTable = {
      prepare: () => ({ all: () => Promise.reject(new Error('no such table: textos')) }),
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const env of [{}, { BANCO: noTable }]) {
      // A new isolate each: the endpoint keeps what it read for a minute.
      vi.resetModules();
      const { onRequest } = await import('../functions/api/memoria');
      const request = new Request('https://parada.example/api/memoria');
      const res = await onRequest({ request, env });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ m: {} });
    }
  });
});
