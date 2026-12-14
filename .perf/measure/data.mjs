// Mobile data per rider session (`data.*`), in Chromium (the suite's Flashwright).
//
// Each scenario is a five-minute session in its own browser context against the production build
// in .perf/.dist, served by server.mjs with the cache headers and 304s of public/_headers and
// /api/vehicles answered by the app's own proxy handler replaying a recording of the real fleet
// (~310 buses, fixtures/live) in real time. The twelve sessions run side by side, so the whole group
// takes about 5.5 minutes; they are counted apart by a cookie (`parada_perf=<scenario>`) that the
// server reads on every request, the service worker's included.
//
//   bytes      every request and response to the app's origin: request line and headers, response
//              status line, headers and body as written (gzip), over the five minutes
//   requests   how many requests that was
//   feed_bytes, feed_requests   the /api/vehicles share of the two
//
// "warm" scenarios first open the app once in the same context (the service worker installs and
// precaches, the network lands in its cache), close that page, and only then count.
//
// The basemap host (OpenFreeMap) does not resolve in these sessions (Chromium host-resolver rule):
// its tiles are third-party, cached by the service worker, and out of every number. It is not
// stubbed with request routing as in the load group, because routing turns Chromium's HTTP cache
// off, and the HTTP cache is part of what a returning rider downloads or not.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { MAP_STYLE_LIGHT } from '../../src/core/config.ts';
import { PERF } from './paths.mjs';

/** Chromium for the data group: the basemap host fails to resolve, nothing is routed. */
export function launchData() {
  const host = new URL(MAP_STYLE_LIGHT).hostname;
  return chromium.launch({ headless: true, args: [`--host-resolver-rules=MAP ${host} ~NOTFOUND`] });
}

export const SESSION_MS = 5 * 60_000;

/** Lines and stop of the replayed recording (fixtures/live/vehicles-2026-12-05.ndjson). */
const LINE_711 = '40772';
const LINE_609B = '40765';
const LINE_605 = '40761';
/** Av. Gen. Mello, 66: a stop on 605 served by 4 lines, the median stop of that line. */
const STOP = '204354275';
/** "Como chegar" from the rider's location to the UFMT law school stop. */
const TRIP = '/?para=ponto:204353348';
/** Shopping Barão (public/data/places.json): a place with stops around it. */
const PLACE = 's2vk66ejwne';
/** The rider, in Centro by R. Treze de Junho, 71. */
const TRIP_AT = { latitude: -15.59866, longitude: -56.09603, accuracy: 15 };

/**
 * The `trip` sessions' clock starts here, a Wednesday at 10:00 in Cuiabá, on the page and on the
 * feed they read, and then runs in real time: the planner's options, and so the lines it polls,
 * changed with the hour of the run (75 to 95 kB for the same build, 2026-12-06).
 */
export const TRIP_CLOCK = Date.parse('2026-12-09T10:00:00-04:00');

/**
 * In the page: `Date` and the location fixes' timestamps ahead of the real ones by `offset` ms (the
 * app drops a fix older than its clock allows).
 */
function shiftDate(offset) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...a) {
      if (a.length) super(...a);
      else super(Real.now() + offset);
    }
    static now() {
      return Real.now() + offset;
    }
  };
  const geo = Geolocation.prototype;
  for (const name of ['getCurrentPosition', 'watchPosition']) {
    const real = geo[name];
    geo[name] = function (ok, ...rest) {
      const shifted = (p) => ok({ coords: p.coords, timestamp: p.timestamp + offset });
      return real.call(this, shifted, ...rest);
    };
  }
}

export const DATA_SCENARIOS = {
  /**
   * First visit ever, no favourites, left open where the app opens. Since the five tabs (r4) that is
   * Linhas, which loads the timetable for each row's span; before, Início (no timetable).
   */
  cold_nofav: { warm: false, favs: [], path: '/' },
  /** Returning rider, no favourites, left open where the app opens (Linhas). */
  warm_nofav: { warm: true, favs: [], path: '/' },
  /** Returning rider with two favourite lines (711, 609B), left open on Favoritos. */
  warm_2fav: { warm: true, favs: [LINE_711, LINE_609B], path: '/' },
  /** Returning rider browsing Linhas (the timetable once per version, no bus). */
  tab_lines: { warm: true, favs: [], path: '/?aba=linhas' },
  /** Returning rider on Pontos, no location granted (no bus, no places file). */
  tab_stops: { warm: true, favs: [], path: '/?aba=pontos' },
  /** Returning rider who tapped "Saúde" in Pontos (the places file once per version). */
  category: { warm: true, favs: [], path: '/?aba=pontos&categoria=saude' },
  /** Returning rider on a place and the stops around it (no bus until a stop opens). */
  place: { warm: true, favs: [], path: `/?lugar=${PLACE}` },
  /** Returning rider following one line (605). */
  line: { warm: true, favs: [], path: `/?linha=${LINE_605}` },
  /** Returning rider watching one stop. */
  stop: { warm: true, favs: [], path: `/?ponto=${STOP}` },
  /** The line session with "Economia de dados" on. */
  saver_line: { warm: true, favs: [], path: `/?linha=${LINE_605}`, saver: true },
  /**
   * Returning rider who planned a trip before (planner chunk, timetable cached): the trip list
   * left open, polling the first-leg lines of the shown options.
   */
  trip_warm: { warm: true, favs: [], path: TRIP, trip: true },
  /** Same rider with the first option's detail open and "Acompanhar viagem" on for five minutes. */
  trip_follow: { warm: true, favs: [], path: TRIP, trip: true, follow: true },
};

async function prime(context, baseUrl, sc) {
  const page = await context.newPage();
  await page.goto(`${baseUrl}/`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
  // The network lands in a runtime cache once the controlled page asked for it, and so do the
  // bairro names the map fetches after its first buses (never with "Economia de dados"): a rider
  // who opened the app once has both.
  // This Playwright build does not await an async waitForFunction predicate (a Promise is truthy,
  // so it passed at once): poll the caches from Node instead.
  const files = sc.saver ? ['network.json'] : ['network.json', 'bairros.json'];
  const until = Date.now() + 30_000;
  for (;;) {
    const cached = await page.evaluate(async (want) => {
      const urls = [];
      for (const name of await caches.keys())
        for (const r of await (await caches.open(name)).keys()) urls.push(r.url);
      return want.every((f) => urls.some((u) => u.includes(f)));
    }, files);
    if (cached) break;
    if (Date.now() > until) throw new Error(`prime: ${files.join(', ')} never cached`);
    await page.waitForTimeout(250);
  }
  let detail = null;
  if (sc.trip) {
    // Plan the trip once: the trip chunk and the timetable land in their caches.
    await page.goto(`${baseUrl}${sc.path}`);
    const option = page.locator('.trip-options a').first();
    await option.waitFor({ timeout: 30_000 });
    detail = await option.getAttribute('href');
    await page.waitForFunction(async () => (await caches.keys()).includes('parada-trip'), null, {
      timeout: 30_000,
      polling: 250,
    });
  }
  await page.waitForTimeout(2000);
  await page.close();
  return detail;
}

async function session(browser, server, name, sc, clockOffsetMs) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'allow',
    locale: 'pt-BR',
    timezoneId: 'America/Cuiaba',
  });
  try {
    await context.addCookies([{ name: 'parada_perf', value: name, url: server.url }]);
    await context.addInitScript(
      ([favs, saver]) => {
        try {
          localStorage.setItem('parada:favoritos', JSON.stringify({ lines: favs, stops: [] }));
          if (saver) localStorage.setItem('parada:economia', '1');
        } catch {
          /* storage blocked: the scenario then measures the default */
        }
      },
      [sc.favs, !!sc.saver],
    );
    if (sc.trip) {
      await context.addInitScript(shiftDate, clockOffsetMs);
      await context.grantPermissions(['geolocation'], { origin: server.url });
      await context.setGeolocation(TRIP_AT);
    }
    const detail = sc.warm ? await prime(context, server.url, sc) : null;
    await new Promise((r) => setTimeout(r, 1000)); // in-flight requests of the priming page land
    server.reset(name);
    const page = await context.newPage();
    const t0 = Date.now();
    await page.goto(`${server.url}${sc.follow && detail ? detail : sc.path}`);
    if (sc.follow) await page.getByRole('button', { name: 'Acompanhar viagem' }).click();
    await page.waitForTimeout(Math.max(0, SESSION_MS - (Date.now() - t0)));
    const c = server.counts(name);
    await page.close();
    return c;
  } finally {
    await context.close();
  }
}

/**
 * `server`, `trips`: startServer(DIST_DATA, { vehicles: 'replay' }), the second one for the trip
 * sessions, `clockOffsetMs` ahead (`TRIP_CLOCK`). Returns `{ <scenario>.<metric>: n }`.
 */
export async function measureData(browser, server, trips, clockOffsetMs) {
  const names = Object.keys(DATA_SCENARIOS);
  const results = await Promise.all(
    names.map((n) => {
      const sc = DATA_SCENARIOS[n];
      return session(browser, sc.trip ? trips : server, n, sc, clockOffsetMs);
    }),
  );
  const out = {};
  const detail = {};
  names.forEach((n, i) => {
    const c = results[i];
    out[`${n}.bytes`] = c.bytes;
    out[`${n}.requests`] = c.requests;
    out[`${n}.feed_bytes`] = c.feed_bytes;
    out[`${n}.feed_requests`] = c.feed_requests;
    detail[n] = c.urls;
  });
  const file = path.join(PERF, 'runs', 'data-latest.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ metrics: out, requests: detail }, null, 2)}\n`);
  return out;
}
