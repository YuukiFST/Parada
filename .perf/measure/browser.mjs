// Load and runtime metrics in Chromium (the suite's Flashwright).
//
// Load, CPU throttled 4x, one fresh context per network profile, against the production build in
// .perf/.dist served by server.mjs. The three times are the app's own User Timing marks
// (src/state/marks.ts), read with performance.getEntriesByName:
//   shell_ms        `parada:shell-visible`     first frame with the app rendered (panel laid out)
//   interactive_ms  `parada:panel-interactive` first panel render with the network loaded
//   vehicles_ms     `parada:vehicles-drawn`    first frame drawn with a non-empty fleet on the map
//   requests_to_shell  resources started before shell_ms, the document included
// Service workers are blocked: every number is a first visit, and DevTools network throttling does
// not reach a service worker's own fetches. Basemap tiles are stubbed (e2e/support/network.ts).
// The map draws no bus with nothing selected (src/state/interest.ts), so the load opens with two
// favourite lines of the recorded frame (LOAD_FAVS): vehicles_ms is their first buses drawn.
//
// Runtime, CPU 4x, unthrottled network, 1280x800, against the measurement-only build with the
// fakes (.perf/.dist-fakes, build.mjs) at `?fake=1&frota=450`: 450 simulated buses, the fleet size
// the engine is sized for, with every fake line a favourite so all of them are on the map. A
// scripted 10 s of drags and wheel zooms over the map.
//   longtasks_count / longtasks_ms   long tasks (> 50 ms) during the 10 s and their total duration
//   frame_gap_p95_ms                 p95 of the gaps between animation frames during the 10 s
//   heap_load_mb / heap_journey_mb   used JS heap after a forced GC, after load and after the 10 s
// Time to usable (track 1A, LACUNAS-PONTOOS.md §4), CPU 4x and slow 4G (the `1_6mbit` profile, the
// values of Chrome's "Slow 4G" preset), 390x844, no favourite (a first visit opens on Linhas):
//   first_panel_ms  first frame with the panel's content laid out (a view heading or the search
//                   field), not the "Carregando…" placeholder of a view chunk still downloading
//   search_ms       first interactive search: "604" is typed into Linhas' field the frame it
//                   appears, and this is the frame its first result row is drawn
// Recorded only (`record: true` in metrics.mjs): phase 2 sets the ratchet.
import { chromium } from '@playwright/test';
import { isolateNetwork } from '../../e2e/support/network.ts';

const CPU_RATE = 4;
export const PROFILES = {
  unthrottled: null,
  '10mbit': { latency: 40, downloadThroughput: (10e6 / 8) | 0, uploadThroughput: (5e6 / 8) | 0 },
  '1_6mbit': {
    latency: 150,
    downloadThroughput: (1.6e6 / 8) | 0,
    uploadThroughput: (750e3 / 8) | 0,
  },
};

export const FLEET = 450;
const MARKS = {
  shell: 'parada:shell-visible',
  interactive: 'parada:panel-interactive',
  vehicles: 'parada:vehicles-drawn',
};

// Runs in the page before any app code: records animation frames for the runtime group.
function probe() {
  const m = (window.__perf = { frames: [], recording: false });
  const frame = (t) => {
    if (m.recording) m.frames.push(t);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Two lines of e2e/fixtures/vehicles-frame.json with the most buses (711, 605). */
const LOAD_FAVS = ['40772', '40761'];
/** Every line of the fake network (src/dev/fakes.ts: ids 9100–9104): all 450 buses on the map. */
const FAKE_FAVS = ['9100', '9101', '9102', '9103', '9104'];

async function newPage(browser, viewport, favs) {
  const context = await browser.newContext({
    viewport,
    serviceWorkers: 'block',
    locale: 'pt-BR',
    timezoneId: 'America/Cuiaba',
  });
  await isolateNetwork(context, { vehicles: 'server' });
  await context.addInitScript(probe);
  await context.addInitScript((lines) => {
    try {
      localStorage.setItem('parada:favoritos', JSON.stringify({ lines, stops: [] }));
    } catch {
      /* the measure then fails on the missing vehicles mark */
    }
  }, favs);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_RATE });
  return { context, page, cdp };
}

async function waitFor(page, key, timeout = 60_000) {
  await page.waitForFunction(
    (name) => performance.getEntriesByName(name, 'mark').length > 0,
    MARKS[key],
    {
      timeout,
      polling: 50,
    },
  );
}

export async function measureLoad(browser, baseUrl, profile) {
  const { context, page, cdp } = await newPage(browser, { width: 390, height: 844 }, LOAD_FAVS);
  try {
    const net = PROFILES[profile];
    if (net) {
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline: false, ...net });
    }
    await page.goto(`${baseUrl}/`, { waitUntil: 'commit' });
    await waitFor(page, 'shell');
    await waitFor(page, 'interactive');
    await waitFor(page, 'vehicles');
    return await page.evaluate((names) => {
      const at = (name) => performance.getEntriesByName(name, 'mark')[0].startTime;
      const shell = at(names.shell);
      const requests =
        performance.getEntriesByType('resource').filter((e) => e.startTime <= shell).length + 1;
      return {
        shell_ms: shell,
        interactive_ms: at(names.interactive),
        vehicles_ms: at(names.vehicles),
        requests_to_shell: requests,
      };
    }, MARKS);
  } finally {
    await context.close();
  }
}

// Runs in the page before any app code: stamps the time-to-usable frames.
function ttuProbe() {
  const m = (window.__ttu = { panel: null, typed: null, search: null });
  const panelReady = (p) =>
    !!p.querySelector('h2, [data-view-heading], input[type="search"]') &&
    !p.querySelector('.appear-late');
  const frame = (t) => {
    const p = document.getElementById('painel');
    if (p && m.panel === null && panelReady(p)) m.panel = t;
    const field = p?.querySelector('input[type="search"]');
    if (field && m.typed === null) {
      field.value = '604';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      m.typed = t;
    }
    if (
      m.typed !== null &&
      m.search === null &&
      p?.querySelector('[aria-label="Resultados da busca"] a')
    )
      m.search = t;
    if (m.panel === null || m.search === null) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

export async function measureTimeToUsable(browser, baseUrl) {
  const { context, page, cdp } = await newPage(browser, { width: 390, height: 844 }, []);
  try {
    await context.addInitScript(ttuProbe);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, ...PROFILES['1_6mbit'] });
    await page.goto(`${baseUrl}/`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__ttu?.search != null, null, {
      timeout: 120_000,
      polling: 100,
    });
    const t = await page.evaluate(() => window.__ttu);
    return { first_panel_ms: t.panel, search_ms: t.search };
  } finally {
    await context.close();
  }
}

async function heapMb(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return usedSize / 2 ** 20;
}

/**
 * Runtime scenarios beside the default one (`runtime.*`): the same pan, each with its own
 * baselines. `phone` is 390x844, where the tab bar floats over the map.
 */
export const RUNTIME_SCENARIOS = {
  phone: { phone: true },
};

/** `fakesUrl`: a server for the fakes build (.perf/.dist-fakes). */
export async function measureRuntime(browser, fakesUrl, scenario = {}) {
  const { context, page, cdp } = await newPage(
    browser,
    scenario.phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    FAKE_FAVS,
  );
  try {
    await page.goto(`${fakesUrl}/?fake=1&frota=${FLEET}`);
    await waitFor(page, 'vehicles');
    const tracked = Number(await page.locator('[data-tracked]').getAttribute('data-tracked'));
    if (tracked !== FLEET)
      throw new Error(`runtime: ${tracked} vehicles tracked, expected ${FLEET}`);
    await page.locator('.maplibregl-canvas').waitFor();
    await page.waitForTimeout(2000); // first render of the fleet and the stops settles
    const heapLoad = await heapMb(cdp);

    await page.evaluate(() => {
      window.__longtasks = [];
      new PerformanceObserver((l) =>
        window.__longtasks.push(...l.getEntries().map((e) => e.duration)),
      ).observe({
        type: 'longtask',
      });
      window.__perf.frames = [];
      window.__perf.recording = true;
    });
    // Map area: right of the 400 px side panel; on a phone, above the sheet.
    const box = await page.locator('.maplibregl-canvas').boundingBox();
    const cx = box.x + box.width * (scenario.phone ? 0.4 : 0.6);
    const cy = box.y + box.height * (scenario.phone ? 0.3 : 0.5);
    const t0 = Date.now();
    let i = 0;
    while (Date.now() - t0 < 10_000) {
      const dir = i % 4;
      const dx = [220, 0, -220, 0][dir];
      const dy = [0, 160, 0, -160][dir];
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + dx, cy + dy, { steps: 12 });
      await page.mouse.up();
      await page.mouse.move(cx, cy);
      for (let k = 0; k < 3; k++) await page.mouse.wheel(0, i % 2 ? 240 : -240);
      await page.waitForTimeout(120);
      i++;
    }
    const rt = await page.evaluate(() => {
      window.__perf.recording = false;
      const f = window.__perf.frames;
      const gaps = f
        .slice(1)
        .map((t, k) => t - f[k])
        .sort((a, b) => a - b);
      const p95 = gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.95))] ?? 0;
      const lt = window.__longtasks.filter((d) => d > 50);
      return {
        frame_gap_p95_ms: p95,
        longtasks_count: lt.length,
        longtasks_ms: lt.reduce((a, b) => a + b, 0),
      };
    });
    if (scenario.phone) return rt;
    const heapJourney = await heapMb(cdp);
    return { ...rt, heap_load_mb: heapLoad, heap_journey_mb: heapJourney };
  } finally {
    await context.close();
  }
}

export async function launch() {
  return chromium.launch({ headless: true });
}
