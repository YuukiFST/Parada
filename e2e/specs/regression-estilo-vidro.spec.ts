/**
 * Regression: the second visual style ("Vidro") was retired on 2026-12-05 (owner decision,
 * docs/design/review/r3-tema-unico.md). A rider who had picked it still has `bau:estilo=vidro` (and
 * maybe `bau:vidro-blur`) stored; the app must open in the one style, without an error, and drop
 * the stale keys.
 */
import { expandSheet, expect, networkReady, openApp, panel, test } from '../support/app.ts';

test('a stored Vidro preference is ignored without error and removed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('bau:estilo', 'vidro');
    localStorage.setItem('bau:vidro-blur', '2');
  });
  await openApp(page);
  await networkReady(page);

  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-style', /.+/);
  await expect(html).not.toHaveAttribute('data-glass', /.+/);
  expect(
    await page.evaluate(() => [
      localStorage.getItem('bau:estilo'),
      localStorage.getItem('bau:vidro-blur'),
    ]),
  ).toEqual([null, null]);
  await expandSheet(page);
  await expect(panel(page).getByRole('group', { name: 'Estilo visual' })).toHaveCount(0);
  // Opaque panel: no backdrop filter survives anywhere in the chrome.
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('.panel, .chip-status, .nav, .ctrl')].some(
        (e) => getComputedStyle(e).backdropFilter !== 'none',
      ),
    ),
  ).toBe(false);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
