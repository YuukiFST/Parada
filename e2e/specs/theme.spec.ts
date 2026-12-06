import {
  expandSheet,
  expect,
  networkReady,
  openApp,
  openTab,
  panel,
  test,
} from '../support/app.ts';

// The theme lives only in Ajustes (owner, 2026-12-05): no floating button over the map.
test('theme switch flips the page and persists across reload', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  const bgLight = await page.locator('.panel').evaluate((e) => getComputedStyle(e).backgroundColor);

  await openTab(page, 'Ajustes');
  const tema = panel(page).getByRole('group', { name: 'Tema' });
  await expect(tema.getByRole('radio', { name: 'Sistema' })).toBeChecked();
  await tema.getByText('Escuro', { exact: true }).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // Both theme-color tags (light and dark media) follow the chosen theme.
  for (const tag of await page.locator('meta[name="theme-color"]').all())
    await expect(tag).toHaveAttribute('content', '#1c1e21');
  await expect(tema.getByRole('radio', { name: 'Escuro' })).toBeChecked();
  expect(
    await page.locator('.panel').evaluate((e) => getComputedStyle(e).backgroundColor),
  ).not.toBe(bgLight);

  await openApp(page);
  await networkReady(page);
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Linhas' })).toBeVisible();
  await expandSheet(page);
  await expect(panel(page)).toHaveScreenshot('home-panel-dark.png');

  // Back to following the system: the stored preference is cleared.
  await openTab(page, 'Ajustes');
  await panel(page)
    .getByRole('group', { name: 'Tema' })
    .getByText('Sistema', { exact: true })
    .click();
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  expect(await page.evaluate(() => localStorage.getItem('parada:tema'))).toBeNull();
});
