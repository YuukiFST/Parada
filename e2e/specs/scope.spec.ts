import {
  expect,
  networkReady,
  openApp,
  openLine,
  openTab,
  panel,
  PROD_URL,
  searchBox,
  test,
} from '../support/app.ts';

// What the map shows (src/state/interest.ts): favourite lines on Favoritos and the other tabs, the open line, stop or bus
// otherwise, and nothing at all with nothing chosen. The controller writes what it draws on the map
// container (`data-onibus`, `data-linhas`).
const mapEl = (page: import('@playwright/test').Page) => page.locator('.maplibregl-map');

function setFavourites(lines: string[]): void {
  localStorage.setItem('parada:favoritos', JSON.stringify({ lines, stops: [] }));
}

test('no favourites: no bus on the map, the guidance text, and an idle status', async ({
  page,
}) => {
  await openApp(page);
  await networkReady(page);
  await openTab(page, 'Favoritos');
  await expect(
    // Favoritos' guidance (track 1F words it): with nothing saved, how to save a line or stop.
    panel(page).getByText(/^(Toque na estrela|O mapa mostra os ônibus)/),
  ).toBeVisible();
  await expect(
    page.locator('.chip-status').filter({ hasText: 'Nenhuma linha no mapa' }),
  ).toBeVisible();
  await expect(mapEl(page)).toHaveAttribute('data-onibus', '0');
});

test('a favourite line: only its buses on Favoritos; opening another line swaps them', async ({
  page,
}) => {
  await page.addInitScript(setFavourites, ['9101']);
  await openApp(page);
  await networkReady(page);
  await expect(
    panel(page).getByText('No mapa: os ônibus das suas linhas favoritas.'),
  ).toBeVisible();
  await expect(mapEl(page)).toHaveAttribute('data-linhas', '9101');
  expect(Number(await mapEl(page).getAttribute('data-onibus'))).toBeGreaterThan(0);

  await openLine(page, '306');
  await expect(mapEl(page)).toHaveAttribute('data-linhas', '9102');
  await page.goBack();
  await expect(mapEl(page)).toHaveAttribute('data-linhas', '9101');
});

test.describe('production feed', () => {
  test.use({ baseURL: PROD_URL });

  test('asks the feed only for the chosen lines, and not at all with none', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/vehicles')) asked.push(new URL(r.url()).search);
    });
    await page.goto('/');
    await expect(
      page.locator('.chip-status').filter({ hasText: 'Nenhuma linha no mapa' }),
    ).toBeVisible({
      timeout: 20_000,
    });
    await page.waitForTimeout(1500);
    expect(asked, 'no live request with nothing to show').toEqual([]);

    // Line 605 of the recorded frame (public/data/network.json).
    await page.goto('/?linha=40761');
    // The line's card replaces the status chip on phones: wait for the request itself.
    await expect.poll(() => asked.length, { timeout: 20_000 }).toBeGreaterThan(0);
    for (const q of asked) expect(q).toMatch(/^\?linhas=40761&bbox=[-0-9.,]+&amostra=2$/);
    await expect(mapEl(page)).toHaveAttribute('data-linhas', '40761');

    // Regression: the whole fleet never travels. A name in Pontos and a short number in Linhas
    // ("60", a line's start) ask for nothing; a fleet number asks for that bus alone by `ids`.
    asked.length = 0;
    await page.goto('/?aba=pontos&busca=centro');
    await expect(searchBox(page)).toHaveValue('centro');
    await page.waitForTimeout(1500);
    await page.goto('/?aba=linhas&busca=60');
    await expect(searchBox(page)).toHaveValue('60');
    await page.waitForTimeout(1500);
    expect(asked, 'no live request for a name or a line number').toEqual([]);
    await page.goto('/?aba=linhas&busca=1116');
    await expect.poll(() => asked.length, { timeout: 20_000 }).toBeGreaterThan(0);
    for (const q of asked) expect(q).toBe('?ids=1116');
  });
});
