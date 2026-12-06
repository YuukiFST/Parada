import {
  backButton,
  expect,
  heading,
  networkReady,
  openApp,
  panel,
  search,
  searchBox,
  test,
} from '../support/app.ts';

test('the browser back button unwinds views one at a time', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  const list = await search(page, '407'); // Linhas, typing replaces its entry
  await list.getByRole('link').first().click(); // → line
  await expect(heading(page)).toHaveText('Boa Esperança / Porto');
  const stop = panel(page).locator('ol.timeline').getByRole('link').last();
  const stopName = (await stop.locator('.row-main').textContent())!.trim();
  await stop.click(); // → stop
  await expect(heading(page)).toHaveText(stopName);
  await panel(page)
    .getByRole('link', { name: /Seguir no mapa\.$/ })
    .first()
    .click(); // → vehicle
  // "Carro" and the number are joined by a no-break space.
  await expect(
    panel(page)
      .getByText(/^Carro\s\d+$/)
      .first(),
  ).toBeVisible();

  await page.goBack();
  await expect(heading(page)).toHaveText(stopName);
  await page.goBack();
  await expect(heading(page)).toHaveText('Boa Esperança / Porto');
  await page.goBack();
  await expect(panel(page).getByRole('list', { name: 'Resultados da busca' })).toBeVisible();
  await expect(searchBox(page)).toHaveValue('407');
  // A tab has no back chevron: the bar is the way out.
  await expect(backButton(page)).toHaveCount(0);
});

test('the in-app back button follows the same history', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  const list = await search(page, '512');
  await list.getByRole('link').first().click();
  await expect(heading(page)).toHaveText('Morada da Serra / UFMT');
  await backButton(page).click();
  await expect(panel(page).getByRole('list', { name: 'Resultados da busca' })).toBeVisible();
  await expect(searchBox(page)).toHaveValue('512');
  await panel(page).getByRole('button', { name: 'Limpar busca' }).click();
  await expect(searchBox(page)).toHaveValue('');
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Linhas' })).toBeVisible();
});
