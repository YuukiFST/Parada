import { expandSheet, expect, networkReady, openApp, panel, test } from '../support/app.ts';

test('theme switch flips the page and persists across reload', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  const bgLight = await page.locator('.panel').evaluate((e) => getComputedStyle(e).backgroundColor);

  await page.getByRole('button', { name: 'Usar tema escuro' }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // Both theme-color tags (light and dark media) follow the chosen theme.
  for (const tag of await page.locator('meta[name="theme-color"]').all())
    await expect(tag).toHaveAttribute('content', '#1c1e21');
  await expect(page.getByRole('button', { name: 'Usar tema claro' })).toBeVisible();
  expect(
    await page.locator('.panel').evaluate((e) => getComputedStyle(e).backgroundColor),
  ).not.toBe(bgLight);

  await openApp(page);
  await networkReady(page);
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expandSheet(page);
  await expect(panel(page)).toHaveScreenshot('home-panel-dark.png');

  // Back to light, which is this context's system scheme: the stored preference is cleared.
  await page.getByRole('button', { name: 'Usar tema claro' }).click();
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  expect(await page.evaluate(() => localStorage.getItem('parada:tema'))).toBeNull();
});
