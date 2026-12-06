import {
  backButton,
  expect,
  heading,
  networkReady,
  openApp,
  openLine,
  openTab,
  panel,
  search,
  test,
} from '../support/app.ts';

test('favourite line and stop persist across reload', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  await openTab(page, 'Favoritos');
  await expect(
    panel(page).getByText('Marque a estrela de uma linha ou ponto para guardá‑lo aqui'),
  ).toBeVisible();

  await openLine(page, '205');
  const starLine = panel(page).getByRole('button', { name: 'Favoritar a linha 205' });
  await starLine.click();
  await expect(
    panel(page).getByRole('button', { name: 'Favoritar a linha 205', pressed: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  await backButton(page).click();
  const list = await search(page, 'Barão de Melgaço');
  // Places rank ahead of stops of the same score ("Casa Barão de Melgaço"): take the first stop.
  const stopRow = list.locator('a[href*="ponto="]').first();
  const stopName = (await stopRow.textContent())!.trim();
  await stopRow.click();
  await expect(heading(page)).toHaveText(stopName);
  await panel(page).getByRole('button', { name: 'Favoritar este ponto' }).click();
  await expect(
    panel(page).getByRole('button', { name: 'Favoritar este ponto', pressed: true }),
  ).toBeVisible();

  // A fresh open with favourites lands on Favoritos (the page is on the stop view now).
  await openApp(page);
  await networkReady(page);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Favoritos' })).toBeVisible();
  const favs = panel(page).getByRole('list', { name: 'Favoritos' }).getByRole('link');
  await expect(favs).toHaveCount(2);
  await expect(favs.nth(0).locator('.badge')).toHaveText('205');
  // The stop row: its name, then the lines serving it.
  await expect(favs.nth(1)).toContainText(stopName);
  await expect(favs.nth(1).locator('.line-chip').first()).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: `Favoritar o ponto ${stopName}`, pressed: true }),
  ).toBeVisible();
  const stored = await page.evaluate(() => localStorage.getItem('parada:favoritos'));
  expect(JSON.parse(stored!)).toEqual({ lines: ['9101'], stops: [expect.any(String)] });

  // Unstar from the line view and reload again: gone.
  await favs.nth(0).click();
  await panel(page).getByRole('button', { name: 'Favoritar a linha 205', pressed: true }).click();
  await openApp(page);
  await networkReady(page);
  await expect(panel(page).getByRole('list', { name: 'Favoritos' }).getByRole('link')).toHaveCount(
    1,
  );
});
