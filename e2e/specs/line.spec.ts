import {
  backButton,
  expandSheet,
  expect,
  expectNamedControls,
  heading,
  networkReady,
  openApp,
  openLine,
  panel,
  test,
} from '../support/app.ts';

test('open a line, switch direction, open a stop from it, follow a vehicle from an arrival', async ({
  page,
}) => {
  await openApp(page);
  await networkReady(page);
  await openLine(page, '101');
  await expect(heading(page)).toHaveText('Centro / CPA III');

  // Direction switch: two options, exactly one pressed, and the URL carries the choice.
  const dirs = panel(page).getByRole('group', { name: 'Sentido' }).getByRole('button');
  await expect(dirs).toHaveCount(2);
  // Each option names its direction and destination; the colour is never the only cue.
  await expect(dirs.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(dirs.nth(0)).toContainText(/Ida.*para CPA III/);
  await expect(dirs.nth(1)).toContainText(/Volta.*para Centro/);
  await dirs.nth(1).click();
  await expect(dirs.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(dirs.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(page).toHaveURL(/[?&]sentido=9100-V(?:&|$)/);
  await dirs.nth(0).click();
  await expect(page).toHaveURL(/[?&]sentido=9100-I(?:&|$)/);

  // Vehicles of the line come from the fake feed.
  // The header already says how many; the section lists them (r2 audit F3 removed its count).
  await expect(
    panel(page)
      .getByRole('region', { name: /^Em operação/ })
      .getByRole('link')
      .first(),
  ).toBeVisible();
  await expandSheet(page);
  await expectNamedControls(page);

  // The terminal of this direction: every bus on the direction is still before it.
  const stops = panel(page).locator('ol.timeline').getByRole('link');
  const terminal = stops.last();
  const stopName = (await terminal.locator('.row-main').textContent())!.trim();
  await terminal.click();
  await expect(heading(page)).toHaveText(stopName);
  await expect(panel(page).getByText(/^Ponto \d+$/)).toBeVisible();

  const arrival = panel(page)
    .getByRole('link', { name: /^Linha 101 para .*\bcarro \d+\b.*Seguir no mapa\.$/ })
    .first();
  await expect(arrival).toBeVisible();
  await expectNamedControls(page);
  const label = (await arrival.getAttribute('aria-label'))!;
  const carro = /carro (\d+)/.exec(label)![1]!;
  await arrival.click();
  await expect(panel(page).getByText(`Carro ${carro}`, { exact: true })).toBeVisible();
  await expect(panel(page).locator('.view-head .badge')).toHaveText('101');
  await expect(page).toHaveURL(/[?&]veiculo=v\d+/);
  await expectNamedControls(page);
  await expect(backButton(page)).toBeVisible();
});

test('picking a bus from the list shows only that bus, and Back returns to the list', async ({
  page,
}) => {
  await openApp(page);
  await networkReady(page);
  await openLine(page, '205');
  const list = panel(page).getByRole('region', { name: /^Em operação/ });
  const bus = list.getByRole('link').first();
  await expect(bus).toBeVisible();
  const carro = /(\d{4,})/.exec((await bus.textContent())!)![1]!;
  await bus.click();
  await expect(page).toHaveURL(/[?&]veiculo=v\d+/);
  // Owner, 2026-12-05: the line's bus list must not stay on screen once a bus is picked.
  await expect(list).toHaveCount(0);
  await expect(panel(page).getByText(`Carro ${carro}`, { exact: true })).toBeVisible();
  await expect(heading(page)).toBeFocused();
  await page.goBack();
  await expect(panel(page).getByRole('region', { name: /^Em operação/ })).toBeVisible();
});

test('the bus list follows the selected direction', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  await openLine(page, '205');
  const dirs = panel(page).getByRole('group', { name: 'Sentido' }).getByRole('button');
  const list = panel(page).getByRole('region', { name: /^Em operação/ });
  // A bus whose direction is confirmed shows only under that direction.
  await expect(list.getByRole('link', { name: / Ida / }).first()).toBeVisible();
  await expect(list.getByRole('link', { name: / Volta / })).toHaveCount(0);
  await dirs.nth(1).click();
  await expect(list.getByRole('link', { name: / Volta / }).first()).toBeVisible();
  await expect(list.getByRole('link', { name: / Ida / })).toHaveCount(0);
});
