#!/usr/bin/env node
// Screenshots of every main screen, for the before/after record in docs/design/.
// Needs a dev server (`pnpm dev --port 5180` or `node abrir.mjs`) for the real feed and `?fake=1`.
// Uso: node scripts/design-shots.mjs <pasta de saída> [real|fake] [phone|narrow|desktop]
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.PARADA_URL ?? 'http://127.0.0.1:5180';
const OUT = process.argv[2] ?? 'docs/design/after';
const FEEDS = process.argv[3] ? [process.argv[3]] : ['real', 'fake'];
const VIEWPORTS = {
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
  narrow: { width: 320, height: 640, isMobile: true, hasTouch: true },
  desktop: { width: 1280, height: 800, isMobile: false, hasTouch: false },
};
const SIZES = process.argv[4] ? [process.argv[4]] : Object.keys(VIEWPORTS);
const SETTLE_MS = Number(process.env.PARADA_SETTLE ?? 2500);

/** The line with the most live buses in the real feed, so its view has vehicles and arrivals. */
async function busiestRealLine() {
  const r = await fetch(`${BASE}/api/vehicles`);
  const body = await r.json();
  const count = new Map();
  for (const v of body.v ?? []) if (v.r) count.set(v.r, (count.get(v.r) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

async function shoot(page, file) {
  await page.waitForTimeout(SETTLE_MS);
  await page.screenshot({ path: file });
  console.log(file);
}

async function run(browser, feed, size, theme, lineId) {
  const vp = VIEWPORTS[size];
  const q = feed === 'fake' ? 'fake=1&' : '';
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2,
    isMobile: vp.isMobile,
    hasTouch: vp.hasTouch,
    colorScheme: theme,
    locale: 'pt-BR',
    timezoneId: 'America/Cuiaba',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const name = (scene) => path.join(OUT, `${feed}-${size}-${theme}-${scene}.png`);
  const panel = page.getByLabel('Painel', { exact: true });
  const ready = async () => {
    await page
      .getByRole('searchbox')
      .or(panel.getByRole('heading', { level: 2 }))
      .first()
      .waitFor();
    await page.locator('.maplibregl-canvas').waitFor();
  };

  await page.goto(`${BASE}/?${q}`);
  await ready();
  await shoot(page, name('1-home'));

  await page.getByRole('searchbox').fill(feed === 'fake' ? '10' : '60');
  await shoot(page, name('2-search'));

  await page.goto(`${BASE}/?${q}linha=${lineId}`);
  await ready();
  await shoot(page, name('3-line'));

  // A bus on its route (its row names a direction), so the vehicle view lists upcoming stops.
  const onRoute = panel.getByRole('link', { name: /Carro\s*\S+\s*(Ida|Volta|Circular)/ });
  const bus = (await onRoute.count())
    ? onRoute.first()
    : panel.getByRole('link', { name: /Carro\s*\S+/ }).first();
  if (await bus.count()) {
    await bus.click();
    await shoot(page, name('4-vehicle'));
    const stop = panel.locator('ol a').first();
    if (await stop.count()) {
      await stop.click();
      await shoot(page, name('5-stop'));
    }
  }

  await page.evaluate(
    ([l]) => localStorage.setItem('parada:favoritos', JSON.stringify({ lines: [l], stops: [] })),
    [lineId],
  );
  await page.goto(`${BASE}/?${q}`);
  await ready();
  await shoot(page, name('6-favorites'));

  await ctx.setOffline(true);
  await page.evaluate(() => dispatchEvent(new Event('offline')));
  await shoot(page, name('7-offline'));
  await ctx.close();
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const realLine = FEEDS.includes('real') ? await busiestRealLine() : null;
for (const feed of FEEDS) {
  const lineId = feed === 'fake' ? '9100' : realLine;
  if (!lineId) continue;
  await Promise.all(
    SIZES.flatMap((size) =>
      ['light', 'dark'].map((theme) =>
        run(browser, feed, size, theme, lineId).catch((e) =>
          console.error(`${feed}-${size}-${theme}: ${e.message}`),
        ),
      ),
    ),
  );
}
await browser.close();
