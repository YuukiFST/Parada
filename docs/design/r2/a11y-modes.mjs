#!/usr/bin/env node
// Vidro under the system modes that change its material: forced colours, reduced motion, reduced
// transparency and more contrast. Reads computed styles on the running app (dev server on :5180).
// Uso: node docs/design/r2/a11y-modes.mjs > docs/design/r2/a11y-modes.txt
import { chromium } from '@playwright/test';

const BASE = process.env.BAU_URL ?? 'http://localhost:5180';
const MODES = {
  'no preference': [],
  'forced-colors: active': [{ name: 'forced-colors', value: 'active' }],
  'prefers-reduced-motion: reduce': [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  'prefers-reduced-transparency: reduce': [],
  'prefers-contrast: more': [{ name: 'prefers-contrast', value: 'more' }],
};
const browser = await chromium.launch();
for (const theme of ['light', 'dark'])
  for (const [mode, extra] of Object.entries(MODES)) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: theme });
    await ctx.addInitScript(() => localStorage.setItem('bau:estilo', 'vidro'));
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const transparency = mode.includes('transparency') ? 'reduce' : 'no-preference';
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: transparency }, ...extra],
    });
    await page.goto(`${BASE}/?fake=1`);
    await page.locator('.maplibregl-canvas').waitFor({ timeout: 90_000 });
    await page.waitForTimeout(1500);
    // Press a map control and release it: the wave class shows whether the release wave ran.
    const ctrl = page.getByRole('button', { name: 'Aproximar' });
    const b = await ctrl.boundingBox();
    await page.mouse.move(b.x + 10, b.y + 10);
    await page.mouse.down();
    await page.waitForTimeout(200); // past the 85 ms press-in transition
    const held = await ctrl.evaluate((el) => getComputedStyle(el).transform);
    await page.mouse.up();
    const wave = await ctrl.evaluate((el) => el.classList.contains('is-wave'));
    const r = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const cs = (s, p) => (q(s) ? getComputedStyle(q(s), p) : null);
      // Glass bodies are ::after layers; rings are ::before (src/ui/styles/vidro.css).
      const chip = cs('.chip-status');
      const chipBody = cs('.chip-status', '::after');
      const paneBody = cs('.panel', '::after');
      const show = (b) =>
        b.display === 'none'
          ? 'hidden'
          : `${b.backdropFilter === 'none' ? 'no filter' : 'blur+clamp'} ${b.backgroundColor}`;
      return {
        chipBody: show(chipBody),
        chipBg: chip.backgroundColor,
        chipBorder: `${chip.borderTopWidth} ${chip.borderTopStyle} ${chip.borderTopColor}`,
        chipRadius: chip.borderTopLeftRadius,
        ring: `${cs('.chip-status', '::before').display} ${cs('.chip-status', '::before').backdropFilter === 'none' ? 'no filter' : 'filtered'}`,
        paneBody: show(paneBody),
        paneBg: cs('.panel').backgroundColor,
      };
    });
    console.log(
      `${theme} | ${mode} | chip body ${r.chipBody}, chip bg ${r.chipBg}, border ${r.chipBorder}, radius ${r.chipRadius}, ring ${r.ring} | pane body ${r.paneBody}, pane bg ${r.paneBg} | held transform ${held}, release wave ${wave}`,
    );
    await ctx.close();
  }
await browser.close();
