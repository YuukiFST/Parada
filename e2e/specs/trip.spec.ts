/**
 * "Como chegar" on the fake network (src/dev/fakes.ts) with a fixed fake location: the rider stands
 * by line 205's west end and goes to Shopping Barão (a real place from data/places.json, near the
 * fake lines' common terminal in the centre). Offline planning runs on the production build.
 */
import type { Locator, Page } from '@playwright/test';
import {
  expandSheet,
  expect,
  networkReady,
  openApp,
  panel,
  PROD_URL,
  openTab,
  searchBox,
  test,
} from '../support/app.ts';

const ORIGIN = { latitude: -15.61004, longitude: -56.13471, accuracy: 20 };
const SHOPPING = 's2vk66ejwne'; // Shopping Barão

async function withLocation(page: Page): Promise<void> {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation(ORIGIN);
}

const options = (page: Page): Locator =>
  panel(page).getByRole('list', { name: 'Opções' }).getByRole('link');

async function isFocused(l: Locator): Promise<boolean> {
  return l.evaluate((el) => el === document.activeElement).catch(() => false);
}

/** Presses Tab until `target` has focus (keyboard only). */
async function tabTo(page: Page, target: Locator, max = 80): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await isFocused(target)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${String(target)}`);
}

test('searching a place lists the options, and an option opens its steps', async ({ page }) => {
  await withLocation(page);
  await openApp(page);
  await networkReady(page);
  await openTab(page, 'Pontos');
  await searchBox(page).fill('shopping barao');
  const place = panel(page).getByRole('link', { name: /^Shopping Barão, lugar, Shopping/ });
  await expect(place).toBeVisible();
  await place.click(); // the place view (track 1E), then its "Como chegar"
  await panel(page).getByRole('link', { name: 'Como chegar', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`para=lugar%3A${SHOPPING}`));
  await expect(page).not.toHaveURL(/de=/);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Como chegar' })).toBeVisible();
  await expect(options(page).first()).toBeVisible({ timeout: 15_000 });
  // Each bus option names its boarding stop and a duration range, never a bare number.
  const first = options(page).first();
  await expect(first).toHaveAccessibleName(
    /^(Opção 1: linha \w+ para .+ Total (de \d+ a \d+|cerca de \d+) minutos|A pé: )/,
  );
  await expect(
    panel(page).getByText(/^Tempos estimados com as posições ao vivo e a tabela de horários\./),
  ).toBeVisible();

  await expandSheet(page);
  await first.click();
  await expect(page).toHaveURL(/opcao=/);
  await expect(
    panel(page).getByRole('heading', { level: 2, name: /^Até Shopping Barão/ }),
  ).toBeVisible();
  const steps = panel(page).getByRole('list', { name: 'Passo a passo' });
  await expect(steps).toBeVisible();
  await expect(steps.getByText(/^Chegada estimada entre \d\d:\d\d e \d\d:\d\d\.$/)).toBeVisible();
  // Reloading restores the same option.
  const url = page.url();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(panel(page).getByRole('list', { name: 'Passo a passo' })).toBeVisible({
    timeout: 15_000,
  });
});

test('location denied: the origin is picked on the map', async ({ page }) => {
  await page.context().clearPermissions();
  await page.addInitScript(() => {
    // A denied prompt, as the browser reports it.
    navigator.geolocation.getCurrentPosition = (_ok, err) =>
      err?.({
        code: 1,
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
        message: '',
      } as GeolocationPositionError);
  });
  await openApp(page, `para=lugar:${SHOPPING}`);
  await networkReady(page);
  await expect(
    panel(page).getByText(
      'Sem permissão de localização. Escolha de onde sair pela busca ou no mapa.',
    ),
  ).toBeVisible({ timeout: 15_000 });
  await expect(panel(page).getByRole('link', { name: 'Buscar partida' })).toBeVisible();
  await panel(page).getByRole('button', { name: 'Escolher no mapa' }).click();
  const confirm = panel(page).getByRole('button', { name: 'Confirmar este local' });
  await expect(confirm).toBeFocused();
  await confirm.click();
  await expect(page).toHaveURL(/de=-?\d+\.\d+%2C-?\d+\.\d+/);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Como chegar' })).toBeVisible();
});

test('a destination filters Perto, and clearing it restores the view', async ({ page }) => {
  await withLocation(page);
  await openApp(page, `aba=perto&para=lugar:${SHOPPING}`);
  await networkReady(page);
  const bar = panel(page).getByRole('link', { name: /^Para Shopping Barão/ });
  await expect(bar).toBeVisible({ timeout: 15_000 });
  await expect(
    panel(page)
      .getByRole('heading', { name: 'Pontos que levam até lá' })
      .or(panel(page).getByText('Nenhum ponto perto de você tem linha direta até lá.')),
  ).toBeVisible();
  const clear = panel(page).getByRole('button', { name: 'Limpar destino' });
  const box = await clear.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await clear.click();
  await expect(page).not.toHaveURL(/para=/);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Perto de você' })).toBeFocused();
  await expect(panel(page).getByRole('list', { name: 'Pontos perto de você' })).toBeVisible();
});

test('keyboard only: search a place, open the list and an option, and come back', async ({
  page,
}) => {
  await withLocation(page);
  await openApp(page, 'aba=pontos');
  await networkReady(page);
  await searchBox(page).focus();
  await page.keyboard.type('shopping barao');
  const place = panel(page).getByRole('link', { name: /^Shopping Barão, lugar/ });
  await expect(place).toBeVisible();
  await tabTo(page, place);
  await page.keyboard.press('Enter'); // the place view (track 1E), then its "Como chegar"
  const go = panel(page).getByRole('link', { name: 'Como chegar', exact: true });
  await expect(go).toBeVisible();
  await tabTo(page, go);
  await page.keyboard.press('Enter');
  const listHeading = panel(page).getByRole('heading', { level: 2, name: 'Como chegar' });
  await expect(listHeading).toBeFocused();
  const option = options(page).first();
  await expect(option).toBeVisible({ timeout: 15_000 });
  await tabTo(page, option);
  const href = await option.getAttribute('href');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { level: 2, name: /^Até / })).toBeFocused();
  await tabTo(page, panel(page).getByRole('button', { name: 'Acompanhar viagem' }));
  const more = panel(page)
    .getByRole('button', { name: /^Mostrar os \d+ pontos?$/ })
    .first();
  await tabTo(page, more);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('button', { name: 'Esconder os pontos' })).toBeVisible();
  await page.goBack();
  await expect(panel(page).locator(`a[href="${href}"]`)).toBeFocused();
});

test.describe('offline', () => {
  test.use({ baseURL: PROD_URL });
  test('plans from the cache with timetable times only', async ({ page, context }) => {
    // Two real stops: Centro (R. Treze de Junho) to UFMT, so no location is needed.
    const trip = '/?para=ponto:204353348&de=ponto:204355152';
    await page.goto('/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.goto(trip);
    await expect(options(page).first()).toBeVisible({ timeout: 20_000 });
    // The trip chunk and the data are cached once used.
    await expect
      .poll(() => page.evaluate(async () => (await caches.keys()).includes('parada-trip')), {
        timeout: 15_000,
      })
      .toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(options(page).first()).toBeVisible({ timeout: 20_000 });
    await expect(
      panel(page).getByText(
        'Sem conexão: as opções usam os horários programados. As previsões ao vivo voltam com a internet.',
      ),
    ).toBeVisible();
    await expect(panel(page).locator('.trip-options .eta')).toHaveCount(0);
    await expect(panel(page).locator('.footnote')).toHaveText(
      /^Tempos estimados com a tabela de horários, sem posições ao vivo\./,
    );
  });
});
