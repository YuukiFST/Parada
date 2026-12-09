/**
 * Regression (owner, 2026-12-09): the glass material is the one style. Blur only on the top chip,
 * the map buttons and the tab bar; the sheet stays opaque; slow frames measured on the phone turn
 * opaque mode on. A stale `bau:estilo=vidro` from the retired 2026-12-05 style is still dropped
 * without error. Replaces the test that expected no backdrop filter anywhere.
 */
import { expect, networkReady, openApp, test } from '../support/app.ts';

const blurred = (page: import('@playwright/test').Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.chip-status, .ctrl-group, body > #app > .nav, .panel')].map(
      (e) => [e.className.split(' ')[0], getComputedStyle(e).backdropFilter !== 'none'],
    ),
  );

test('glass blurs only the chip, map buttons and tab bar; the sheet is opaque', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 8, configurable: true });
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8, configurable: true });
    localStorage.setItem('bau:estilo', 'vidro');
    // The test browser reports reduced transparency; this rider has not asked for it.
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/reduced-transparency/.test(q) ? mm('not all') : mm(q));
    // A capable phone: frames arrive 16 ms apart whatever load the test machine is under.
    window.requestAnimationFrame = (cb) =>
      setTimeout(() => cb(performance.now()), 16) as unknown as number;
  });
  await openApp(page);
  await networkReady(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-opaque', /.*/);
  const seen = Object.fromEntries(await blurred(page));
  expect(seen['panel']).toBe(false);
  expect(seen['chip-status']).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('bau:estilo'))).toBeNull();
  expect(errors).toEqual([]);
});

test('slow frames measured on the phone turn opaque mode on', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 8, configurable: true });
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8, configurable: true });
    // Simulated slow phone: every animation frame arrives 60 ms apart.
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      raf(() => setTimeout(() => cb(performance.now()), 60)) as number;
  });
  await openApp(page);
  await networkReady(page);
  await expect(page.locator('html')).toHaveAttribute('data-opaque', '', { timeout: 10_000 });
  expect((await blurred(page)).some(([, b]) => b)).toBe(false);
});
