/**
 * The production build served under a subpath (BASE_PATH=/sub/, playwright.config.ts "sub"):
 * fonts, network data and the service worker resolve under /sub/, and a deep link reloads there.
 * The domain-root build is covered by every other production journey (offline.spec.ts).
 */
import { expect, panel, searchBox, SUB_URL, test } from '../support/app.ts';

test.use({ baseURL: SUB_URL });

test('under /sub/ fonts and data load, the service worker registers, a deep link reloads', async ({
  page,
}) => {
  const outside: string[] = [];
  const failed: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin === new URL(SUB_URL).origin && !u.pathname.startsWith('/sub/'))
      outside.push(u.pathname);
  });
  page.on('response', (r) => {
    if (r.url().startsWith(new URL(SUB_URL).origin) && r.status() >= 400)
      failed.push(`${r.status()} ${r.url()}`);
  });

  await page.goto(SUB_URL);
  await expect(panel(page)).toBeVisible();
  // Network data: line search works, so data/network.json came from /sub/data/.
  await searchBox(page).fill('A22C');
  const result = panel(page)
    .getByRole('list', { name: 'Resultados da busca' })
    .getByRole('link')
    .first();
  await expect(result).toBeVisible({ timeout: 15_000 });

  // Fonts: the self-hosted Geist face is loaded from /sub/fonts/.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].some((f) => f.family.includes('Geist') && f.status === 'loaded');
      }),
    )
    .toBe(true);
  const fontUrls = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => new URL(e.name).pathname)
      .filter((p) => p.endsWith('.woff2')),
  );
  expect(fontUrls.length).toBeGreaterThan(0);
  for (const p of fontUrls) expect(p).toMatch(/^\/sub\/fonts\//);

  // Service worker: registered with the /sub/ scope.
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe('/sub/');

  // Deep link: open a line, reload, the same view comes back.
  await result.click();
  await expect(page).toHaveURL(/\/sub\/\?.*linha=/);
  const url = page.url();
  const heading = await panel(page).getByRole('heading', { level: 2 }).first().textContent();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(panel(page).getByRole('heading', { level: 2 }).first()).toHaveText(heading ?? '');

  expect(outside).toEqual([]);
  expect(failed).toEqual([]);
});
