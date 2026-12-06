import {
  expandSheet,
  expect,
  expectNamedControls,
  networkReady,
  openApp,
  panel,
  search,
  searchBox,
  test,
} from '../support/app.ts';

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await networkReady(page);
});

test('search by line number lists the line first', async ({ page }) => {
  const list = await search(page, '101');
  const first = list.getByRole('link').first();
  await expect(first.locator('.badge')).toHaveText('101');
  await expect(first).toContainText('Centro / CPA III');
  await expandSheet(page);
  await expectNamedControls(page);
  // Fleet numbers starting 101 follow the line (fake fleet 10100…): the snapshot is the line row.
  await expect(first).toHaveScreenshot('search-101.png');
});

test('search by stop name ignores accents and case', async ({ page }) => {
  for (const q of ['Getúlio', 'getulio', 'GETULIO VARGAS']) {
    const list = await search(page, q);
    await expect(
      // A stop row's name carries its lines ("Av. Getúlio Vargas, 500 Linhas 101 e 205").
      list.getByRole('link', { name: /^Av\. Getúlio Vargas, \d+ Linhas? / }).first(),
    ).toBeVisible();
  }
  const list = await search(page, 'Escolástico');
  await expect(list.getByRole('link', { name: /Av\. Coronel Escolástico/ }).first()).toBeVisible();
  await searchBox(page).fill('zzzz');
  await expect(
    panel(page).getByText(/^Nenhum ponto, rua ou lugar encontrado para “zzzz”/),
  ).toBeVisible();
});
