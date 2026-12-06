/**
 * Network isolation shared by the E2E suite and the perf ratchet.
 *
 * - `/api/vehicles` never reaches the dev proxy or the live MTU feed: it is answered from
 *   `e2e/fixtures/vehicles-frame.json` (one recorded upstream frame), slimmed with the app's own
 *   `slimUpstream`/`stampBody` and shifted so its fixes are as fresh as when they were recorded.
 * - The OpenFreeMap origin is answered with a one-layer style and empty glyph ranges, so the map
 *   draws the app's own layers (vehicles, stops, routes) on a flat background, deterministically and
 *   offline. The third-party basemap is out of every E2E and perf number.
 *
 * Context-level routes also catch requests the service worker makes (Chromium).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext } from '@playwright/test';
import { compactJson, filterBody, parseSubset } from '../../src/realtime/subset.ts';
import { slimUpstream, stampBody } from '../../src/realtime/wire.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FRAME_FILE = path.join(HERE, '..', 'fixtures', 'vehicles-frame.json');
export const MAP_ORIGIN = 'https://tiles.openfreemap.org';

interface RawFrame {
  fetchedAt: number;
  payload: { updatedAt: string; vehicles: { ts?: number }[] };
}

let frame: RawFrame | null = null;

/**
 * The recorded frame re-timed to `nowMs`, in the wire format `/api/vehicles` returns: the whole
 * fleet, or with a `linhas`/`bbox`/`ids` query the subset in the compact format, as the proxy does.
 */
export function vehiclesBody(nowMs: number, query = ''): string {
  frame ??= JSON.parse(readFileSync(FRAME_FILE, 'utf8')) as RawFrame;
  const shiftSec = Math.round((nowMs - frame.fetchedAt) / 1000);
  const raw = {
    ...frame.payload,
    updatedAt: new Date(Date.parse(frame.payload.updatedAt) + shiftSec * 1000).toISOString(),
    vehicles: frame.payload.vehicles.map((v) =>
      typeof v.ts === 'number' ? { ...v, ts: v.ts + shiftSec } : v,
    ),
  };
  const slim = slimUpstream(raw);
  if (!slim) throw new Error(`${FRAME_FILE}: slimUpstream rejected the frame`);
  const subset = parseSubset(new URLSearchParams(query));
  if (subset === 'bad') throw new Error(`/api/vehicles?${query}: bad subset`);
  const json = subset ? compactJson(filterBody(slim, subset)) : JSON.stringify(slim);
  return stampBody(json, nowMs, false);
}

const STUB_STYLE = (dark: boolean) =>
  JSON.stringify({
    version: 8,
    name: 'parada-e2e-stub',
    glyphs: `${MAP_ORIGIN}/fonts/{fontstack}/{range}.pbf`,
    sources: {},
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': dark ? '#1b2030' : '#e9e6df' } },
    ],
  });

export interface IsolateOptions {
  /** 'route' (default): answer /api/vehicles here. 'server': leave it to the server under test (.perf). */
  vehicles?: 'route' | 'server';
}

export async function isolateNetwork(
  context: BrowserContext,
  opts: IsolateOptions = {},
): Promise<void> {
  let offline = false;
  const origSetOffline = context.setOffline.bind(context);
  context.setOffline = async (v: boolean) => {
    offline = v;
    await origSetOffline(v);
  };

  if ((opts.vehicles ?? 'route') === 'route') {
    await context.route(/\/api\/vehicles(?:\?|$)/, async (route) => {
      if (offline) return route.abort('internetdisconnected');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'cache-control': 'no-store' },
        body: vehiclesBody(Date.now(), new URL(route.request().url()).search.slice(1)),
      });
    });
  }

  await context.route(`${MAP_ORIGIN}/**`, async (route) => {
    if (offline) return route.abort('internetdisconnected');
    const url = route.request().url();
    if (url.includes('/styles/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: STUB_STYLE(url.includes('/dark')),
      });
    }
    // Empty protobuf: a valid glyph range with no glyphs.
    return route.fulfill({
      status: 200,
      contentType: 'application/x-protobuf',
      body: Buffer.alloc(0),
    });
  });
}
