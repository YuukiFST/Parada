import { describe, expect, it } from 'vitest';
import raw1 from '../../fixtures/gtfs/mapamtu/vehicles-1.json?raw';
import raw2 from '../../fixtures/gtfs/mapamtu/vehicles-2.json?raw';
import { haversineM } from '../core/geo';
import { slimUpstream, slimVehicle, stampBody, type SlimVehicle } from './wire';

async function gzipSize(s: string): Promise<number> {
  const stream = new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(stream).arrayBuffer()).byteLength;
}
const bytes = (s: string) => new TextEncoder().encode(s).byteLength;

describe('slimUpstream', () => {
  const up1: unknown = JSON.parse(raw1);
  const up2: unknown = JSON.parse(raw2);

  it('keeps every usable vehicle with the mapped fields', () => {
    const s = slimUpstream(up1)!;
    expect(s.updatedAt).toBe(Date.parse('2026-12-05T15:53:40.289Z'));
    expect(s.v.length).toBe(307);
    expect(s.v[0]).toEqual({
      i: '144509',
      l: '1116',
      a: -15.56596,
      o: -56.083912,
      b: 195,
      s: 17,
      t: 1796485973,
      r: '40721',
      n: '205',
      p: '150',
      d: 0,
    } satisfies SlimVehicle);
    const unassigned = s.v.filter((v) => v.r === null);
    expect(unassigned.length).toBeGreaterThan(100);
    expect(unassigned.every((v) => v.n === null)).toBe(true);
  });

  it('drops garbage without throwing', () => {
    expect(slimUpstream(null)).toBeNull();
    expect(slimUpstream({ updatedAt: 'x', vehicles: [] })).toBeNull();
    expect(
      slimUpstream({ updatedAt: '2026-12-05T00:00:00Z', error: 'boom', vehicles: [] }),
    ).toBeNull();
    const s = slimUpstream({
      updatedAt: '2026-12-05T00:00:00Z',
      vehicles: [
        null,
        { id: 'a', lat: 'x', lon: 1, ts: 1 },
        { id: 'b', lat: NaN, lon: 1, ts: 1 },
        { id: 'c', lat: -15.6, lon: -56.1, ts: 1796485973, bearing: -90, speed: -3, dir: 7 },
      ],
    })!;
    expect(s.v).toHaveLength(1);
    expect(s.v[0]).toMatchObject({ i: 'c', l: 'c', b: 270, s: null, d: null, r: null });
    expect(slimVehicle({ id: '', lat: 0, lon: 0, ts: 0 })).toBeNull();
  });

  it('stamps now/stale without re-encoding', () => {
    const body = JSON.stringify(slimUpstream(up2)!);
    const out: unknown = JSON.parse(stampBody(body, 123.4, true));
    expect(out).toMatchObject({
      now: 123,
      stale: true,
      updatedAt: Date.parse('2026-12-05T15:54:11.959Z'),
    });
    expect(JSON.parse(stampBody(body, 5, false))).not.toHaveProperty('stale');
  });

  it('shrinks the payload (sizes reported)', async () => {
    const slim = stampBody(JSON.stringify(slimUpstream(up1)!), Date.now(), false);
    const sizes = {
      rawBytes: bytes(raw1),
      rawGzip: await gzipSize(raw1),
      slimBytes: bytes(slim),
      slimGzip: await gzipSize(slim),
    };
    console.log('vehicles-1 sizes', sizes);
    expect(sizes.slimBytes).toBeLessThan(sizes.rawBytes * 0.4);
    expect(sizes.slimGzip).toBeLessThan(sizes.rawGzip * 0.6);
  });

  it('speed is km/h: reported speed / observed m/s ≈ 3.6', () => {
    const a = new Map(slimUpstream(up1)!.v.map((v) => [v.i, v]));
    const ratios: number[] = [];
    for (const v of slimUpstream(up2)!.v) {
      const u = a.get(v.i);
      if (!u || u.s === null || v.s === null || v.t <= u.t) continue;
      const ms = haversineM(u.a, u.o, v.a, v.o) / (v.t - u.t);
      const reported = (u.s + v.s) / 2;
      if (ms > 2 && reported > 5) ratios.push(reported / ms);
    }
    ratios.sort((x, y) => x - y);
    const med = ratios[ratios.length >> 1]!;
    console.log(`speed check: n=${ratios.length}, median reported/observed(m/s)=${med.toFixed(2)}`);
    expect(ratios.length).toBeGreaterThan(50);
    // m/s would give ≈1; km/h gives ≈3.6 (a bit less: straight-line distance under-counts the path).
    expect(med).toBeGreaterThan(2.5);
    expect(med).toBeLessThan(4.5);
  });
});
