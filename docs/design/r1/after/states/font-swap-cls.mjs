// One-off: layout shift when Geist arrives late. The woff2 requests are held 6 s; the panel is
// measured on the fallback face and again after the swap, and layout-shift entries are summed.
// Usage: BAU_URL=http://localhost:5180 node docs/design/r1/after/states/font-swap-cls.mjs
import { chromium } from '@playwright/test';
const BASE = process.env.BAU_URL ?? 'http://localhost:5180';
const browser = await chromium.launch();
for (const [w, h] of [[390, 844], [1280, 800]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.route('**/*.woff2', async (r) => {
    await new Promise((res) => setTimeout(res, 6000));
    await r.continue();
  });
  await page.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(`${BASE}/?fake=1`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Favoritos' }).waitFor();
  const boxes = () =>
    page.$$eval('main h2, main h3, main .hint, main .btn, main .search', (els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return [e.textContent.trim().slice(0, 20), Math.round(r.top), Math.round(r.width)];
      }),
    );
  const before = await boxes();
  const fontBefore = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Geist').map((f) => f.status).join(','));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(7000);
  const after = await boxes();
  const fontAfter = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Geist').map((f) => f.status).join(','));
  const cls = await page.evaluate(() => window.__cls);
  const moved = before.map((b, i) => [b[0], after[i][1] - b[1], after[i][2] - b[2]]).filter((d) => d[1] || d[2]);
  console.log(`${w}x${h}: Geist face status before=${fontBefore} after=${fontAfter}; CLS ${cls.toFixed(4)}; moved (dy, dwidth px):`, JSON.stringify(moved));
  await page.close();
}
await browser.close();
