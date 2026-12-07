/**
 * Favoritos and saved places as a rider uses them (docs/design/r4/LACUNAS-PONTOOS.md, #26, 3.b):
 * the empty tab teaches how to add a favourite and offers the two fastest ways in; a starred line
 * and stop persist and open the app on Favoritos; a removal offers undo; recently opened lines and
 * stops are one tap away; Casa set through its own chooser is a one-tap destination in Ir para and
 * is removed from Ajustes.
 */
import { expect, heading, networkReady, openApp, openTab, panel, test } from '../support/app.ts';

const favLines = (page: Parameters<typeof panel>[0]) =>
  panel(page).getByRole('list', { name: 'Linhas favoritas' }).getByRole('link');
const favStops = (page: Parameters<typeof panel>[0]) =>
  panel(page).getByRole('list', { name: 'Pontos favoritos' }).getByRole('link');

test('favourite line and stop persist and open the app on Favoritos', async ({ page }) => {
  test.slow(); // four cold page loads
  await openApp(page, 'aba=favoritos');
  await networkReady(page);
  await expect(
    panel(page).getByText(/^Toque na estrela de uma linha ou de um ponto/),
  ).toBeVisible();
  // The two fastest ways in, as links.
  await expect(panel(page).getByRole('link', { name: 'Buscar uma linha' })).toHaveAttribute(
    'href',
    /aba=linhas/,
  );
  await expect(panel(page).getByRole('link', { name: 'Pontos perto de mim' })).toHaveAttribute(
    'href',
    /perto=1/,
  );

  await openApp(page, 'linha=9101');
  await networkReady(page);
  await page.getByRole('button', { name: 'Favoritar a linha 205' }).first().click();
  await expect(
    page.getByRole('button', { name: 'Favoritar a linha 205', pressed: true }).first(),
  ).toBeVisible();

  await openApp(page, 'ponto=5003');
  await networkReady(page);
  const stopName = (await heading(page).textContent())!.trim();
  await panel(page)
    .getByRole('button', { name: /^Favoritar (este ponto|o ponto)/ })
    .first()
    .click();

  // A fresh open with favourites lands on Favoritos (the page is on the stop view now).
  await page.goto('/?fake=1');
  await networkReady(page);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Favoritos' })).toBeVisible();
  await expect(
    panel(page).getByText('No mapa: os ônibus das suas linhas favoritas.'),
  ).toBeVisible();
  await expect(favLines(page)).toHaveCount(1);
  await expect(favLines(page).first().locator('.badge')).toHaveText('205');
  // The fake fleet runs 205: its live count, never offline words while connected.
  await expect(favLines(page).first()).toContainText(/ônibus (em operação|com|localizado)/);
  await expect(favStops(page)).toHaveCount(1);
  await expect(favStops(page).first()).toContainText(stopName);
  await expect(favStops(page).first().locator('.line-chip').first()).toBeVisible();
  const stored = await page.evaluate(() => localStorage.getItem('parada:favoritos'));
  expect(JSON.parse(stored!)).toEqual({ lines: ['9101'], stops: ['5003'] });

  // One tap from Favoritos to the line.
  await favLines(page).first().click();
  await expect(page).toHaveURL(/linha=9101/);
});

test('removing a favourite from Favoritos offers undo', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'parada:favoritos',
        JSON.stringify({ lines: ['9101', '9102'], stops: ['5003'] }),
      );
    }
  });
  await openApp(page, 'aba=favoritos');
  await networkReady(page);
  await expect(favLines(page)).toHaveCount(2);

  await panel(page).getByRole('button', { name: 'Favoritar a linha 205', pressed: true }).click();
  await expect(favLines(page)).toHaveCount(1);
  const undo = panel(page).getByRole('status').filter({ hasText: 'removida dos favoritos' });
  await expect(undo).toContainText('Linha 205 removida dos favoritos.');
  await undo.getByRole('button', { name: 'Desfazer' }).click();
  await expect(favLines(page)).toHaveCount(2);
  await expect(undo).toHaveCount(0);

  // The last stop removed: its undo still shows, and nothing else breaks.
  await panel(page)
    .getByRole('button', { name: /^Favoritar o ponto /, pressed: true })
    .click();
  await expect(favStops(page)).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: 'Desfazer' })).toBeVisible();
  await page.reload();
  await networkReady(page);
  await expect(favLines(page)).toHaveCount(2);
  await expect(favStops(page)).toHaveCount(0);
});

test('recently opened lines and stops are one tap away and can be cleared', async ({ page }) => {
  await openApp(page, 'linha=9102');
  await networkReady(page);
  await expect(page.getByText('Coxipó / Centro').first()).toBeVisible();
  await openApp(page, 'ponto=5003');
  await networkReady(page);
  const stopName = (await heading(page).textContent())!.trim();

  await openTab(page, 'Favoritos');
  const recent = panel(page).getByRole('list', { name: 'Vistos por último' }).getByRole('link');
  await expect(recent).toHaveCount(2);
  await expect(recent.nth(0).locator('.badge')).toHaveText('306');
  await expect(recent.nth(1)).toContainText(stopName);
  await recent.nth(0).click();
  await expect(page).toHaveURL(/linha=9102/);
  await page.goBack();
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Favoritos' })).toBeVisible();

  await panel(page).getByRole('button', { name: 'Limpar vistos por último' }).click();
  await expect(panel(page).getByRole('list', { name: 'Vistos por último' })).toHaveCount(0);
  await page.reload();
  await networkReady(page);
  await expect(panel(page).getByRole('list', { name: 'Vistos por último' })).toHaveCount(0);
});

test('Casa set from Ir para is a one-tap destination and is removed in Ajustes', async ({
  page,
}) => {
  await openApp(page, 'aba=ir');
  await networkReady(page);
  // Destination field first; the origin defaults to the rider's location.
  await expect(panel(page).getByRole('link', { name: 'Buscar destino' })).toBeVisible();
  await expect(panel(page).getByRole('link', { name: /^Partida: sua localização/ })).toBeVisible();

  await panel(page)
    .getByRole('link', { name: /^Definir casa/ })
    .click();
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Definir casa' })).toBeVisible();
  const field = page.getByRole('searchbox', { name: 'Buscar ponto ou lugar' });
  await expect(field).toHaveValue('');
  await field.fill('Barão de Melgaço');
  // The places load after the stops and reorder the list; the count is announced once they are in.
  await expect(page.getByRole('status').filter({ hasText: /^\d+\sresultados?/ })).toHaveCount(1);
  const result = panel(page)
    .getByRole('list', { name: 'Resultados' })
    .getByRole('button')
    .filter({ hasText: 'Barão de Melgaço' })
    .filter({ hasNotText: 'Escolher no mapa' })
    .first();
  const name = (await result.locator('[translate="no"]').first().textContent())!.trim();
  await result.click();

  await expect(panel(page).getByRole('heading', { level: 2, name: 'Ir para' })).toBeVisible();
  const casa = panel(page).getByRole('list', { name: 'Lugares salvos' }).getByRole('link').first();
  await expect(casa).toContainText('Casa');
  await expect(casa).toContainText(name);
  await casa.click();
  // The saved place stays a token: never its coordinates in the URL.
  await expect(page).toHaveURL(/para=casa/);
  expect(page.url()).not.toMatch(/-15\.\d|-56\.\d/);

  await openTab(page, 'Ajustes');
  const places = panel(page).getByRole('region', { name: 'Lugares salvos' });
  await expect(places.getByRole('link', { name: new RegExp(`^Casa: ${name}`) })).toBeVisible();
  await places.getByRole('button', { name: 'Remover casa' }).click();
  await expect(places.getByRole('link', { name: 'Definir casa' })).toBeVisible();
  expect(
    JSON.parse((await page.evaluate(() => localStorage.getItem('parada:lugares')))!),
  ).not.toHaveProperty('casa');
});
