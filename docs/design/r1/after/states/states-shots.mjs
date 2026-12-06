// One-off evidence for the R1 integration: every engine displayState in the fake feed, both
// themes, 390x844. Usage: node docs/design/r1/after/states/states-shots.mjs [--stale]
// --stale waits 190 s so the quiet buses (v1009, v1019) pass the 180 s stale limit.
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.BAU_URL ?? 'http://127.0.0.1:5180';
const OUT = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
const STALE = process.argv.includes('--stale');
// Vehicle -> line it really runs on (fakes.ts: trajeto index = i % 10, line = 9100 + idx/2).
const CASES = [
  { id: 'v1003', state: 'uncertain', line: '9101' },
  { id: 'v1005', state: 'off-route', line: '9102' },
  { id: 'v1007', state: 'unassigned', line: null },
  { id: 'v1011', state: 'corrected', line: '9100' },
  ...(STALE ? [{ id: 'v1009', state: 'stale', line: '9104' }] : []),
];

const browser = await chromium.launch();
const report = [];
for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: theme,
    locale: 'pt-BR',
    timezoneId: 'America/Cuiaba',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const panel = page.getByLabel('Painel', { exact: true });
  if (STALE) {
    await page.goto(`${BASE}/?fake=1`);
    await page.waitForTimeout(190_000);
  }
  for (const c of CASES) {
    const shot = async (scene) => {
      await page.waitForTimeout(1500);
      const f = path.join(OUT, `fake-phone-${theme}-${c.state}-${scene}.png`);
      await page.screenshot({ path: f });
      const text = (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 600);
      report.push({ theme, state: c.state, scene, text });
    };
    // In-app navigation keeps the feed (and the stale clock) running.
    const go = async (q) => {
      if (STALE) {
        await page.evaluate((u) => {
          history.pushState(null, '', u);
          dispatchEvent(new PopStateEvent('popstate'));
        }, `/?${q}&fake=1`);
      } else await page.goto(`${BASE}/?fake=1&${q}`);
      await panel.getByRole('heading', { level: 2 }).first().waitFor();
    };
    await go(`veiculo=${c.id}`);
    await shot('vehicle');
    if (c.line) {
      await go(`linha=${c.line}`);
      await shot('line');
    }
  }
  if (!STALE) {
    // End of service at a real stop: 23:50 local, the live feed answered with no buses, so only
    // the timetable speaks (the fake network has no timetable).
    const t = Date.parse('2026-12-05T23:50:00-04:00');
    await page.clock.install({ time: t });
    await page.route('**/api/vehicles*', (r) =>
      r.fulfill({ json: { now: t, updatedAt: t, v: [] } }),
    );
    await page.goto(`${BASE}/?ponto=204396357`);
    await panel.getByRole('heading', { level: 2 }).first().waitFor();
    await page.waitForTimeout(4000);
    await page.screenshot({ path: path.join(OUT, `real-phone-${theme}-stop-end-of-service.png`) });
    report.push({ theme, state: 'end-of-service', scene: 'stop', text: (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 600) });
    await page.unroute('**/api/vehicles*');
  }
  // Vehicle search row.
  await page.goto(`${BASE}/?fake=1&busca=10107`);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT, `fake-phone-${theme}-vehicle-search.png`) });
  report.push({ theme, state: 'search', scene: 'busca=10107', text: (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 400) });
  report.push({ theme, state: 'console-errors', scene: '', text: errors.join(' | ') || 'none' });
  await ctx.close();
}
await browser.close();
for (const r of report) console.log(`[${r.theme}] ${r.state} ${r.scene}: ${r.text}`);
