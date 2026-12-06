/**
 * Ajustes as a rider uses it (docs/design/r4/LACUNAS-PONTOOS.md, §4 scenario 8): the theme lives
 * only there (owner, 2026-12-05), "Escuro" and "Grande" persist across reload, "Economia de dados"
 * changes what the app says about live positions, and "Sobre os dados" shows the network date and
 * the OpenStreetMap links.
 */
import { expect, networkReady, openApp, openTab, panel, test } from '../support/app.ts';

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

  // Back to following the system: the stored preference is cleared.
  await openTab(page, 'Ajustes');
  await panel(page)
    .getByRole('group', { name: 'Tema' })
    .getByText('Sistema', { exact: true })
    .click();
  await expect(html).not.toHaveAttribute('data-theme', /.+/);
  expect(await page.evaluate(() => localStorage.getItem('parada:tema'))).toBeNull();
});

test('"Grande" text size persists across reload', async ({ page }) => {
  await openApp(page, 'aba=ajustes');
  await networkReady(page);
  const html = page.locator('html');
  const size = panel(page).getByRole('group', { name: 'Tamanho do texto' });
  await expect(size.getByRole('radio', { name: 'Normal' })).toBeChecked();
  await size.getByText('Grande', { exact: true }).click();
  await expect(html).toHaveAttribute('style', /font-size: 112\.5%/);

  await page.reload();
  await expect(
    panel(page).getByRole('group', { name: 'Tamanho do texto' }).getByRole('radio', {
      name: 'Grande',
    }),
  ).toBeChecked();
  await expect(html).toHaveAttribute('style', /font-size: 112\.5%/);
  // A text line's height follows the root size: 16 px roles become 18 px.
  expect(
    await page
      .getByRole('heading', { level: 2, name: 'Ajustes' })
      .evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
  ).toBeCloseTo(22.5, 1);
});

test('"Economia de dados" says what it changes, here and on a live line', async ({ page }) => {
  await openApp(page, 'aba=ajustes');
  await networkReady(page);
  const saver = panel(page).getByRole('group', { name: 'Economia de dados' });
  await expect(saver.getByRole('radio', { name: 'Desligada' })).toBeChecked();
  await saver.getByText('Ligada', { exact: true }).click();
  await expect(panel(page).getByText(/As posições ao vivo chegam a cada 1\smin/)).toBeVisible();
  await expect(panel(page).getByText(/fontes de letra do aparelho/)).toBeVisible();

  // On a line with live buses, the line's card says the slower updates are on (scenario 8).
  await page.goto('/?fake=1&linha=9101');
  await networkReady(page);
  await expect(page.locator('.map-card .map-card-facts')).toContainText('atualiza a cada 1 min');
  expect(await page.evaluate(() => localStorage.getItem('parada:economia'))).toBe('1');
});

test('"Sobre os dados" shows the network date, the limits and the map credits', async ({
  page,
}) => {
  await openApp(page, 'aba=ajustes');
  await networkReady(page);
  const about = panel(page).getByRole('region', { name: 'Sobre os dados' });
  await about.scrollIntoViewIfNeeded();
  await expect(about.getByText(/Rede de \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
  await expect(about.getByText(/estimados pela distância/)).toBeVisible();
  await expect(
    about.getByRole('link', { name: '© Colaboradores do OpenStreetMap (ODbL)' }),
  ).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  await expect(about.getByRole('link', { name: 'Corrigir o mapa' })).toHaveAttribute(
    'href',
    'https://www.openstreetmap.org/fixthemap',
  );
  await expect(
    panel(page)
      .getByRole('region', { name: 'Fale com a gente' })
      .getByRole('link', { name: 'Informar um problema' }),
  ).toHaveAttribute('href', 'https://github.com/YuukiFST/Parada/issues');
  // No install prompt in the test browser: the honest instruction stands in, never a dead button.
  await expect(panel(page).getByRole('button', { name: 'Instalar na tela inicial' })).toHaveCount(
    0,
  );
});
