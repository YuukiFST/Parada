import { expect, openTab, panel, PROD_URL, searchBox, test } from '../support/app.ts';

// Production build only: the fakes and the service worker never coexist (see playwright.config.ts).
test.use({ baseURL: PROD_URL });

test('offline reload shows the shell and the "sem conexão" state', async ({ page, context }) => {
  // A favourite line (605 of the recorded frame), so Favoritos follows it live.
  await page.addInitScript(() =>
    localStorage.setItem('parada:favoritos', JSON.stringify({ lines: ['40761'], stops: [] })),
  );
  await page.goto('/');
  await expect(panel(page)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Ao vivo' })).toBeVisible({
    timeout: 20_000,
  });
  // The first visit installs the service worker; the page it controls is the next one, as for a
  // returning rider.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Let the versioned data/network.json land in its cache.
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).includes('parada-data')), {
      timeout: 15_000,
    })
    .toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(panel(page)).toBeVisible();
  // With a favourite the app reopens on Favoritos; lines are one tap away.
  await openTab(page, 'Linhas');
  await expect(searchBox(page)).toBeEditable();
  await expect(page.getByRole('status').filter({ hasText: 'Sem conexão' }).first()).toBeVisible();
  await expect(
    panel(page).getByText(/^Sem conexão\. Linhas, pontos e horários programados funcionam offline/),
  ).toBeVisible();
  // The network comes from the cache: lines are searchable offline.
  await searchBox(page).fill('A22C');
  await expect(
    panel(page).getByRole('list', { name: 'Resultados da busca' }).getByRole('link').first(),
  ).toBeVisible();

  await context.setOffline(false);
  // The one live region speaks the search count on this route; the status chip shows the feed.
  await expect(page.locator('.chip-status').filter({ hasText: 'Ao vivo' })).toBeVisible({
    timeout: 30_000,
  });
});
