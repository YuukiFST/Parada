import { describe, expect, it } from 'vitest';
import raw1 from '../../fixtures/gtfs/mapamtu/vehicles-1.json?raw';
import { createVehiclesHandler, type CachedEntry, type EntryStore } from './proxy';

const UPDATED = Date.parse('2026-12-05T15:53:40.289Z');

function setup(
  opts: { fail?: () => boolean; store?: EntryStore; clock?: 'local' | 'upstream-date' } = {},
) {
  let t = UPDATED + 5000;
  let calls = 0;
  const fetchFn = (async () => {
    calls++;
    if (opts.fail?.()) throw new Error('down');
    return new Response(raw1, { headers: { date: new Date(t + 107_000).toUTCString() } });
  }) as unknown as typeof fetch;
  const handler = createVehiclesHandler({
    fetch: fetchFn,
    now: () => t,
    store: opts.store ?? null,
    ...(opts.clock ? { clock: opts.clock } : {}),
  });
  const get = async (method = 'GET', query = '', headers: Record<string, string> = {}) => {
    const res = await handler(new Request(`https://x/api/vehicles${query}`, { method, headers }));
    const text = await res.text();
    return { res, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
  };
  return {
    get,
    advance: (ms: number) => (t += ms),
    get calls() {
      return calls;
    },
    get now() {
      return t;
    },
  };
}

describe('vehicles proxy handler', () => {
  it('slims, stamps now and sends CORS', async () => {
    const s = setup();
    const { res, body } = await s.get();
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(body!.now).toBe(s.now);
    expect(body!.updatedAt).toBe(UPDATED);
    expect((body!.v as unknown[]).length).toBe(307);
    expect(body).not.toHaveProperty('stale');
  });

  it('answers OPTIONS preflight', async () => {
    const { res } = await setup().get('OPTIONS');
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-methods')).toContain('GET');
  });

  it('one upstream fetch for a burst, re-checks once the next update is due', async () => {
    const s = setup();
    await Promise.all(Array.from({ length: 20 }, () => s.get()));
    expect(s.calls).toBe(1);
    s.advance(9000); // 14 s after updatedAt, cache 9 s old: still fresh
    expect((await s.get()).body!.now).toBe(s.now);
    expect(s.calls).toBe(1);
    s.advance(2000); // 11 s old: TTL expired
    await s.get();
    expect(s.calls).toBe(2);
    s.advance(15_000); // now updatedAt + 31 s, cache 15 s old
    await s.get();
    expect(s.calls).toBe(3);
    s.advance(1000); // next update due but copy is only 1 s old: no hammering
    await s.get();
    expect(s.calls).toBe(3);
    s.advance(1500);
    await s.get();
    expect(s.calls).toBe(4);
  });

  it('serves the last good copy as stale, 502 when there is none', async () => {
    let down = true;
    const s = setup({ fail: () => down });
    const first = await s.get();
    expect(first.res.status).toBe(502);
    expect(first.body).toEqual({ error: 'upstream unavailable' });
    down = false;
    await s.get();
    down = true;
    s.advance(20_000);
    const { res, body } = await s.get();
    expect(res.status).toBe(200);
    expect(body!.stale).toBe(true);
    expect(body!.now).toBe(s.now);
  });

  it('shares copies through the store', async () => {
    let saved: CachedEntry | null = null;
    const store: EntryStore = {
      get: async () => saved,
      put: async (e) => {
        saved = e;
      },
    };
    const a = setup({ store });
    await a.get();
    expect(saved).not.toBeNull();
    const b = setup({ store }); // another isolate, same clock origin
    await b.get();
    expect(b.calls).toBe(0);
  });

  it('dev mode corrects its clock from the upstream Date header', async () => {
    const s = setup({ clock: 'upstream-date' });
    const { body } = await s.get();
    // Date header is 107 s ahead of the host clock, with 1 s resolution.
    expect(Math.abs((body!.now as number) - (s.now + 107_000))).toBeLessThanOrEqual(1000);
  });

  it('a subset request gets only its buses, compact, filtered from the one cached copy', async () => {
    const s = setup();
    const { body: full } = await s.get();
    const v = full!.v as { i: string; r: string | null }[];
    const line = v.find((x) => x.r)!.r!;
    const followed = v.find((x) => x.r !== line)!.i;
    const { res, body } = await s.get('GET', `?linhas=${line}&ids=${followed}`);
    expect(res.status).toBe(200);
    expect(body!.f).toBe(2);
    const got = (body!.v as unknown[][]).map((r) => r[0]).sort();
    const want = v
      .filter((x) => x.r === line || x.i === followed)
      .map((x) => x.i)
      .sort();
    expect(got).toEqual(want);
    expect(s.calls).toBe(1); // no second upstream fetch for the subset
  });

  it('answers 304 to an unchanged body, 200 again once it changed', async () => {
    const s = setup();
    const first = await s.get('GET', '?linhas=40721');
    const tag = first.res.headers.get('etag')!;
    expect(tag).toMatch(/^"[0-9a-f]{8}"$/);
    s.advance(1000);
    const again = await s.get('GET', '?linhas=40721', { 'If-None-Match': tag });
    expect(again.res.status).toBe(304);
    expect(again.body).toBeNull();
    // Another subset has another body and so another tag.
    const { body: full } = await s.get();
    const otherLine = (full!.v as { r: string | null }[]).find((x) => x.r && x.r !== '40721')!.r!;
    const other = await s.get('GET', `?linhas=40721,${otherLine}`, { 'If-None-Match': tag });
    expect(other.res.status).toBe(200);
  });

  it('rejects a malformed subset with 400', async () => {
    const { res } = await setup().get('GET', '?bbox=1,2,3');
    expect(res.status).toBe(400);
  });
});
