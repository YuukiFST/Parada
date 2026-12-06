#!/usr/bin/env node
// Round 2 screens: the seven main screens of both visual styles on the fake fleet, with the clock
// frozen so two runs render the same panel content (fake buses move with Date.now()).
// Needs the dev server on :5180 (`node abrir.mjs`).
//
// Uso: node docs/design/r2/shots.mjs <saída> <padrao|vidro> [phone,narrow,desktop] [--mask] [--pan]
//   --mask hides the map canvas (the page colour shows), for a pixel diff of everything outside it.
// Names: {estilo}-{phone|narrow|desktop}-{light|dark}-{n-name}.png
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.BAU_URL ?? 'http://localhost:5180';
const [OUT = 'docs/design/r2/before', STYLE = 'padrao', sizesArg] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--'));
const MASK = process.argv.includes('--mask');
// --pan drags the map before each shot so the route line and buses sit behind the sheet or the
// side panel, the tab bar and the controls: the glass has something to show.
const PAN = process.argv.includes('--pan');
const VIEWPORTS = {
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
  narrow: { width: 320, height: 640, isMobile: true, hasTouch: true },
  desktop: { width: 1280, height: 800, isMobile: false, hasTouch: false },
};
const SIZES = sizesArg ? sizesArg.split(',') : Object.keys(VIEWPORTS);
const SETTLE_MS = Number(process.env.BAU_SETTLE ?? 2500);
const FIXED = '2026-12-05T10:00:00-04:00'; // a weekday morning in Cuiabá: service running
const LINE = '9100';

async function run(browser, size, theme) {
  const vp = VIEWPORTS[size];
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
  if (STYLE === 'vidro') await ctx.addInitScript(() => localStorage.setItem('bau:estilo', 'vidro'));
  const page = await ctx.newPage();
  // This machine reports reduced transparency (Windows setting), Vidro's opaque fallback; shoot
  // what a rider with the default OS setting sees. BAU_TRANSPARENCY=reduce shoots the fallback.
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      {
        name: 'prefers-reduced-transparency',
        value: process.env.BAU_TRANSPARENCY ?? 'no-preference',
      },
    ],
  });
  await page.clock.setFixedTime(new Date(FIXED));
  const name = (scene) => path.join(OUT, `${STYLE}-${size}-${theme}-${scene}.png`);
  const panel = page.getByLabel('Painel', { exact: true });
  const pan = async () => {
    const phone = vp.width < 900;
    const [x, y] = phone ? [vp.width * 0.45, vp.height * 0.18] : [vp.width * 0.72, vp.height * 0.45];
    const [dx, dy] = phone ? [30, 190] : [-430, 40];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 20 });
    await page.mouse.up();
  };
  const shoot = async (scene) => {
    if (PAN) {
      await page.waitForTimeout(2500); // after the camera's own fit
      await pan();
    }
    await page.waitForTimeout(SETTLE_MS);
    if (MASK) await page.addStyleTag({ content: '.maplibregl-canvas{visibility:hidden}' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: name(scene),
      animations: 'disabled',
      caret: 'hide',
    });
    console.log(name(scene));
  };
  const ready = async () => {
    await page
      .getByRole('searchbox')
      .or(panel.getByRole('heading', { level: 2 }))
      .first()
      .waitFor();
    await page.locator('.maplibregl-canvas').waitFor();
  };

  await page.goto(`${BASE}/?fake=1`);
  await ready();
  await shoot('1-home');

  await page.getByRole('searchbox').fill('10');
  await shoot('2-search');

  await page.goto(`${BASE}/?fake=1&linha=${LINE}`);
  await ready();
  await shoot('3-line');

  const onRoute = panel.getByRole('link', { name: /Carro\s*\S+\s*(Ida|Volta|Circular)/ });
  const bus = (await onRoute.count())
    ? onRoute.first()
    : panel.getByRole('link', { name: /Carro\s*\S+/ }).first();
  await bus.click();
  await shoot('4-vehicle');
  await panel.locator('ol a').first().click();
  await shoot('5-stop');

  await page.evaluate(
    ([l]) => localStorage.setItem('bau:favoritos', JSON.stringify({ lines: [l], stops: [] })),
    [LINE],
  );
  await page.goto(`${BASE}/?fake=1`);
  await ready();
  await shoot('6-favorites');

  await ctx.setOffline(true);
  await page.evaluate(() => dispatchEvent(new Event('offline')));
  await shoot('7-offline');
  await ctx.close();
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
let failed = 0;
await Promise.all(
  SIZES.flatMap((size) =>
    ['light', 'dark'].map((theme) =>
      run(browser, size, theme).catch((e) => {
        failed++;
        console.error(`${STYLE}-${size}-${theme}: ${e.message}`);
      }),
    ),
  ),
);
await browser.close();
process.exit(failed ? 1 : 0);
