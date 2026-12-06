import {
  backButton,
  expect,
  heading,
  isPhone,
  networkReady,
  openApp,
  openTab,
  panel,
  search,
  searchBox,
  sheetHandle,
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
  if (isPhone(page)) {
    // Owner (2026-12-06): on phones the line card has no back arrow, only the card and the
    // direction selector over the map; leaving is the system Back, Esc or a tab.
    await expect(backButton(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
  } else await backButton(page).click();
  await expect(panel(page).getByRole('list', { name: 'Resultados da busca' })).toBeVisible();
  await expect(searchBox(page)).toHaveValue('512');
  await panel(page).getByRole('button', { name: 'Limpar busca' }).click();
  await expect(searchBox(page)).toHaveValue('');
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Linhas' })).toBeVisible();
});

test('a line opens at peek from any snap, and Back restores the snap the rider left', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the sheet snaps only on phones');
  await openApp(page);
  await networkReady(page);
  const grab = sheetHandle(page);
  const list = await search(page, '407'); // Linhas opens at full
  await expect(grab).toHaveAttribute('aria-label', /expandido/);
  await list.getByRole('link').first().click(); // → line: at peek, whatever the snap before
  await expect(page).toHaveURL(/linha=/);
  await expect(grab).toHaveAttribute('aria-label', /recolhido/);
  // The shell focuses the line's heading after navigation; take focus back only after that.
  await expect(page.locator('[data-view-heading]')).toBeFocused();
  await grab.focus();
  await page.keyboard.press('ArrowUp'); // the rider lifts it to half
  await expect(grab).toHaveAttribute('aria-label', /pela metade/);
  await grab.blur();
  await openTab(page, 'Ajustes'); // a tab from a detail view pushes its root, at full
  await expect(grab).toHaveAttribute('aria-label', /expandido/);

  await page.goBack(); // the line at the snap the rider left it at, not its opening peek
  await expect(page).toHaveURL(/linha=/);
  await expect(grab).toHaveAttribute('aria-label', /pela metade/);
  await page.goBack(); // Linhas at full, with its query
  await expect(grab).toHaveAttribute('aria-label', /expandido/);
  await expect(searchBox(page)).toHaveValue('407');
});
