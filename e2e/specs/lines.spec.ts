/**
 * Linhas, the lines browser (track 1D; docs/design/r4/LACUNAS-PONTOOS.md 3.c, scenario 4), driven
 * as a rider. The real network (137 lines, public/data) is used where the order and the search
 * matter; the fake one where a favourite needs live buses. /api/vehicles is answered from the
 * recorded frame (support/network.ts), so a request would be seen here, never sent upstream.
 */
import type { Page } from '@playwright/test';
import {
  expect,
  heading,
  isPhone,
  openTab,
  panel,
  searchBox,
  tabBar,
  test,
} from '../support/app.ts';

const allLines = (page: Page) =>
  panel(page)
    .getByRole('region', { name: /^Todas as linhas/ })
    .getByRole('listitem');
const results = (page: Page) => panel(page).getByRole('list', { name: 'Resultados da busca' });
const plates = async (page: Page, list = results(page)) =>
  (await list.locator('.badge').allTextContents()).map((t) => t.trim());

/** Opens Linhas on the real network and counts every /api/vehicles request from then on. */
async function openRealLines(page: Page): Promise<{ vehicleRequests: () => number }> {
  let n = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.endsWith('/api/vehicles')) n++;
  });
  await page.goto('/?aba=linhas');
  await expect(
    panel(page).getByRole('heading', { level: 3, name: /^Todas as linhas/ }),
  ).toBeVisible({ timeout: 30_000 });
  return { vehicleRequests: () => n };
}

test('with no favourite, Linhas lists every line in number order and asks for no bus', async ({
  page,
}) => {
  const { vehicleRequests } = await openRealLines(page);
  const count = Number(
    await panel(page)
      .getByRole('heading', { name: /^Todas as linhas/ })
      .locator('.count')
      .textContent(),
  );
  expect(count).toBeGreaterThan(100);
  await expect(allLines(page)).toHaveCount(count);
  await expect(panel(page).getByRole('heading', { name: 'Favoritas' })).toHaveCount(0);

  // Natural order: 007 before 017 before 101, every number before the lettered ones (A02…).
  const nums = await plates(page, panel(page).getByRole('region', { name: /^Todas as linhas/ }));
  const natural = [...nums].sort((a, b) =>
    a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }),
  );
  expect(nums).toEqual(natural);
  expect(nums.indexOf('604')).toBeLessThan(nums.indexOf('A07'));
  expect(nums.indexOf('055')).toBeLessThan(nums.indexOf('101'));

  // Today's span from the timetable (the dashed "programado" box), or the honest wording.
  await expect(
    allLines(page).filter({ hasText: /\d{2}:\d{2}|sem horário cadastrado|sem saída hoje/ }),
  ).not.toHaveCount(0);
  await expect(panel(page).getByText('fora do horário')).toHaveCount(0);
  // No live count on a line that is not a favourite (its buses are not polled).
  await expect(panel(page).getByText(/em operação/)).toHaveCount(0);

  // Scrolling the whole list and filtering by name never asks for buses.
  await allLines(page).last().scrollIntoViewIfNeeded();
  await searchBox(page).fill('gramado');
  await expect(results(page).locator('.badge').first()).toHaveText('604');
  await searchBox(page).fill('');
  await expect(allLines(page)).toHaveCount(count);
  expect(vehicleRequests()).toBe(0);
});

test('search tolerates accents, case, spaces and partial numbers, and opens a line in one tap', async ({
  page,
}) => {
  const { vehicleRequests } = await openRealLines(page);
  // "60" filters to the lines numbered 60x, in order, and downloads no bus (regression: typing a
  // digit used to fetch the whole fleet).
  await searchBox(page).pressSequentially('60');
  const sixty = await plates(page);
  expect(sixty.length).toBeGreaterThan(1);
  expect(sixty.every((n) => n.startsWith('60'))).toBe(true);
  await page.waitForTimeout(1500);
  expect(vehicleRequests(), 'typing "60" asks the feed for nothing').toBe(0);
  // Leading zeros optional: "7" finds 007 first.
  await searchBox(page).fill('7');
  await expect(results(page).locator('.badge').first()).toHaveText('007');
  // Spaces and case inside a number: "a 07" finds both A07.
  await searchBox(page).fill(' a 07 ');
  expect((await plates(page)).slice(0, 2)).toEqual(['A07', 'A07']);
  // The two A07 rows say where each goes.
  await expect(results(page).getByRole('listitem').first()).toContainText('⇄');
  // Accents and case: the same lines for "coxipo" and "COXIPÓ".
  await searchBox(page).fill('coxipo');
  const plain = await plates(page);
  expect(plain.length).toBeGreaterThan(0);
  await searchBox(page).fill('COXIPÓ');
  expect(await plates(page)).toEqual(plain);
  // Part of a name, words in any position: "jd gram".
  await searchBox(page).fill('jd gram');
  await expect(results(page).locator('.badge').first()).toHaveText('604');

  // One tap from the result to the line.
  await searchBox(page).fill('604');
  await results(page).getByRole('link').first().click();
  await expect(heading(page)).toHaveText(/Gramado/i);
});

test('a query with no line says so and carries it to Pontos', async ({ page }) => {
  await openRealLines(page);
  await searchBox(page).fill('zzzz');
  await expect(panel(page).getByText(/^Nenhuma linha encontrada para “zzzz”/)).toBeVisible();
  await panel(page).getByRole('link', { name: 'Buscar “zzzz” em Pontos' }).click();
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Pontos' })).toBeVisible();
  await expect(page).toHaveURL(/busca=zzzz/);
  await expect(searchBox(page)).toHaveValue('zzzz');
});

test('a favourite shows its live count; other rows never do', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('parada:favoritos', JSON.stringify({ lines: ['9100'], stops: [] })),
  );
  await page.goto('/?fake=1&aba=linhas');
  const favs = panel(page).getByRole('region', { name: 'Favoritas' });
  await expect(favs.getByRole('listitem')).toHaveCount(1);
  await expect(favs.locator('.badge')).toHaveText('101');
  await expect(favs.getByText(/^\d+\sônibus em operação$/)).toBeVisible({ timeout: 30_000 });
  await expect(favs.locator('.live-dot')).toHaveCount(1);
  await expect(allLines(page).getByText(/em operação/)).toHaveCount(0);

  // The star is a toggle with a constant name.
  const star = allLines(page)
    .filter({ has: page.locator('.badge', { hasText: /^205$/ }) })
    .getByRole('button', { name: 'Favoritar a linha 205' });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(favs.getByRole('listitem')).toHaveCount(2);
});

test('a line opened is in "Recentes" after a reload, and "Limpar" empties it', async ({ page }) => {
  await page.goto('/?fake=1&aba=linhas');
  await allLines(page)
    .filter({ has: page.locator('.badge', { hasText: /^407$/ }) })
    .getByRole('link')
    .click();
  await expect(heading(page)).toBeVisible();
  await page.reload();
  await openTab(page, 'Linhas');
  const recent = panel(page).getByRole('region', { name: 'Recentes' });
  await expect(recent.locator('.badge')).toHaveText(['407']);
  await recent.getByRole('button', { name: 'Limpar linhas recentes' }).click();
  await expect(panel(page).getByRole('region', { name: 'Recentes' })).toHaveCount(0);
});

test('at 320 px every name starts on one text column and nothing scrolls sideways', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'phone width only');
  await page.setViewportSize({ width: 320, height: 640 });
  await openRealLines(page);
  await expect(tabBar(page)).toBeVisible();
  const lefts = await panel(page)
    .locator('.lines-all .row-main')
    .evaluateAll((els) =>
      els.slice(0, 60).map((e) => Math.round(e.getBoundingClientRect().left * 2) / 2),
    );
  expect(new Set(lefts).size).toBe(1);
  const overflow = await page.locator('.panel-body').evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
