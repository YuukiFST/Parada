/**
 * Regression: every panel element sits on the content grid (docs/DESIGN.md → "Alignment"). The owner
 * sent crops where a view title did not line up with the back button and asked for everything to be
 * aligned exactly, horizontally and vertically (2026-12-05). Each screen is measured in light and
 * dark (and, on the phone project, also at 320 px wide); any pair that should share an edge or a
 * centre line and differs by more than 0.5 px fails, with the pair named.
 */
import { measureAlignment } from '../../scripts/align/measure.ts';
import { prepareContext, VIEWS } from '../../scripts/align/views.ts';
import { expect, isPhone, test } from '../support/app.ts';

for (const v of VIEWS) {
  test(`alignment: ${v.name}`, async ({ page: first }) => {
    test.setTimeout(150_000);
    const ctx = first.context();
    await prepareContext(ctx, v);
    const phone = isPhone(first);
    const widths = phone ? [390, 320] : [1280];
    for (const width of widths) {
      for (const colorScheme of ['light', 'dark'] as const) {
        // A fresh page per pass: Chromium's emulated geolocation can stall on a reused page.
        const page = await ctx.newPage();
        await page.setViewportSize({ width, height: phone ? 760 : 800 });
        await page.emulateMedia({ colorScheme });
        await ctx.setOffline(false);
        await page.goto(`/?fake=1${v.query ? `&${v.query}` : ''}`);
        await v.ready(page);
        if (v.offline) {
          await ctx.setOffline(true);
          await page.locator('.st-offline').waitFor();
        }
        await page.evaluate(() => document.fonts.ready);
        if (phone) {
          const grab = page.getByRole('button', {
            name: /^Painel .*Toque para alternar o tamanho\.$/,
          });
          for (let i = 0; i < 3; i++) {
            if ((await grab.getAttribute('aria-label'))?.includes('expandido')) break;
            await grab.focus();
            await page.keyboard.press('ArrowUp');
          }
          await expect(grab).toHaveAttribute('aria-label', /expandido/);
          await grab.blur();
        }
        const report = await page.evaluate(measureAlignment, 0.5);
        expect(report.checked, `${width}px ${colorScheme}: pairs measured`).toBeGreaterThan(10);
        expect(
          report.misses.map((m) => `${m.rule} ${m.what}: expected ${m.expected}, got ${m.actual}`),
          `${width}px ${colorScheme}`,
        ).toEqual([]);
        await page.close();
      }
    }
  });
}
