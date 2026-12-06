#!/usr/bin/env node
/// <reference lib="dom" />
/**
 * Alignment proof (docs/DESIGN.md → "Alignment"): opens every screen of the running app on the fake
 * network at 390, 320 and 1280 wide, light and dark, and lists every pair of elements that must share
 * an edge or a centre line but differ by more than 0.5 px. Exit code 1 when any pair misses.
 *
 * Uso: node scripts/align-check.ts [base-url] [--only=<view>] [--size=phone|narrow|desktop]
 * Needs a dev server; the default is a private one on port 5190, never the owner's 5180:
 *   pnpm exec vite --config e2e/vite.config.ts --port 5190 --strictPort --host 127.0.0.1
 */
import { chromium, type Page } from '@playwright/test';
import { measureAlignment, type Miss } from './align/measure.ts';
import { prepareContext, VIEWS } from './align/views.ts';

const args = process.argv.slice(2);
const BASE = args.find((a) => !a.startsWith('--')) ?? 'http://127.0.0.1:5190';
const only = args.find((a) => a.startsWith('--only='))?.slice(7);
const sizeArg = args.find((a) => a.startsWith('--size='))?.slice(7);
const themeArg = args.find((a) => a.startsWith('--theme='))?.slice(8);
const TOL = 0.5;

export const SIZES = {
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
  narrow: { width: 320, height: 700, isMobile: true, hasTouch: true },
  desktop: { width: 1280, height: 800, isMobile: false, hasTouch: false },
} as const;

async function expand(page: Page) {
  const grab = page.getByRole('button', { name: /^Painel .*Toque para alternar o tamanho\.$/ });
  if (!(await grab.count())) return;
  for (let i = 0; i < 3; i++) {
    if ((await grab.getAttribute('aria-label'))?.includes('expandido')) break;
    await grab.focus();
    await page.keyboard.press('ArrowUp');
  }
  await grab.blur();
  await page.waitForTimeout(450);
}

const browser = await chromium.launch();
const rows: { size: string; theme: string; view: string; checked: number; misses: Miss[] }[] = [];
for (const [size, vp] of Object.entries(SIZES)) {
  if (sizeArg && size !== sizeArg) continue;
  for (const theme of ['light', 'dark'] as const) {
    if (themeArg && theme !== themeArg) continue;
    for (const v of VIEWS) {
      if (only && v.name !== only) continue;
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        colorScheme: theme,
        reducedMotion: 'reduce',
        locale: 'pt-BR',
        timezoneId: 'America/Cuiaba',
      });
      await prepareContext(ctx, v);
      const page = await ctx.newPage();
      try {
        await page.goto(`${BASE}/?fake=1${v.query ? `&${v.query}` : ''}`);
        await v.ready(page);
        if (v.offline) {
          await ctx.setOffline(true);
          await page.evaluate(() => window.dispatchEvent(new Event('offline')));
          await page.locator('.st-offline').waitFor();
        }
        await page.evaluate(() => document.fonts.ready);
        await expand(page);
        const r = await page.evaluate(measureAlignment, TOL);
        rows.push({ size, theme, view: v.name, ...r });
      } catch (e) {
        rows.push({
          size,
          theme,
          view: v.name,
          checked: 0,
          misses: [
            { rule: 'error', what: String(e).split('\n')[0]!, expected: 0, actual: 0, diff: 0 },
          ],
        });
      }
      await ctx.close();
    }
  }
}
await browser.close();

let total = 0;
let missed = 0;
console.log('| Size | Theme | View | Pairs checked | Over 0.5 px |');
console.log('| --- | --- | --- | --- | --- |');
for (const r of rows) {
  total += r.checked;
  missed += r.misses.length;
  console.log(`| ${r.size} | ${r.theme} | ${r.view} | ${r.checked} | ${r.misses.length} |`);
}
console.log(`\nTotal: ${total} pairs, ${missed} over ${TOL} px.`);
for (const r of rows)
  for (const m of r.misses)
    console.log(
      `${r.size}/${r.theme}/${r.view}  ${m.rule}  ${m.what}  expected ${m.expected} got ${m.actual} (${m.diff > 0 ? '+' : ''}${m.diff})`,
    );
process.exit(missed ? 1 : 0);
