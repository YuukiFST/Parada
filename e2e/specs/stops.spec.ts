/**
 * Pontos as a rider uses it (docs/design/r4/LACUNAS-PONTOOS.md 3.d, scenario 5): the nearby stops
 * with their lines, the "Explorar" chips, a place and its stops, "Consultados", and what each step
 * downloads. Fake network (src/dev/fakes.ts), the real places.json, a scripted location.
 */
import type { Page } from '@playwright/test';
import { expect, networkReady, openApp, openTab, panel, searchBox, test } from '../support/app.ts';
import { scriptGeolocation } from '../support/geo.ts';

/** Beside stop "Av. Getúlio Vargas, 500", downtown Cuiabá (as in location.spec.ts). */
const GPS = { lat: -15.60108, lng: -56.0974 };

const nearList = (page: Page) => panel(page).getByRole('list', { name: 'Pontos perto de você' });
const chips = (page: Page) => panel(page).getByRole('list', { name: 'Explorar' });

/** "350 m" → 350, "1,2 km" → 1200 (the row's trailing distance). */
const metres = (s: string): number => {
  const m = /([\d.,]+)\s*(k?m)/.exec(s);
  if (!m) throw new Error(`no distance in "${s}"`);
  const n = Number(m[1]!.replace(/\./g, '').replace(',', '.'));
  return m[2] === 'km' ? n * 1000 : n;
};

async function openPontos(page: Page): Promise<void> {
  await openApp(page);
  await networkReady(page);
  await openTab(page, 'Pontos');
}

test('without location permission, Pontos says so and still offers the chips', async ({ page }) => {
  await scriptGeolocation(page, [{ error: 1, delayMs: 200 }]);
  await openPontos(page);
  await panel(page).getByRole('button', { name: 'Ver pontos perto de mim' }).click();
  await expect(panel(page).getByText('Sem permissão de localização.')).toBeVisible();
  await expect(nearList(page)).toHaveCount(0);
  await expect(chips(page).getByRole('link', { name: 'Saúde' })).toBeVisible();
});

test('with location, Pontos lists the 5 nearest stops, each with its lines as chips', async ({
  page,
}) => {
  await scriptGeolocation(page, [{ ...GPS, acc: 12, delayMs: 200 }]);
  await openPontos(page);
  await panel(page).getByRole('button', { name: 'Ver pontos perto de mim' }).click();
  const rows = nearList(page).getByRole('link');
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText('Av. Getúlio Vargas, 500');
  // The lines serving the stop, as plates, and one sentence for screen readers.
  await expect(rows.first().locator('.line-chip').first()).toBeVisible();
  await expect(rows.first()).toHaveAccessibleName(/^Av\. Getúlio Vargas, 500 Linhas? [\w ,]+/);
  await expect(panel(page).getByRole('link', { name: 'Ver todos' })).toBeVisible();
});

test('"Saúde" lists health places from the nearest, and a place opens with its stops', async ({
  page,
}) => {
  await scriptGeolocation(page, [{ ...GPS, acc: 12, delayMs: 200 }]);
  await openPontos(page);
  await panel(page).getByRole('button', { name: 'Ver pontos perto de mim' }).click();
  await expect(nearList(page).getByRole('link')).toHaveCount(5);

  await chips(page).getByRole('link', { name: 'Saúde' }).click();
  await expect(page).toHaveURL(/categoria=saude/);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Saúde' })).toBeVisible();
  await expect(panel(page).getByText(/^\d+ lugares, do mais perto ao mais longe$/)).toBeVisible();
  await expect(panel(page).getByText('Distâncias em linha reta a partir de você.')).toBeVisible();
  const places = panel(page).getByRole('list', { name: 'Saúde' }).getByRole('link');
  await expect(places.first()).toBeVisible();
  const ends = await panel(page)
    .getByRole('list', { name: 'Saúde' })
    .locator('.row-end')
    .allTextContents();
  expect(ends.length).toBeGreaterThan(10);
  const d = ends.slice(0, 20).map(metres);
  expect(d).toEqual([...d].sort((a, b) => a - b));
  // Never walking minutes on a place or its stops (LACUNAS §2.2).
  await expect(panel(page).getByText(/min a pé/)).toHaveCount(0);

  const first = places.first();
  const name = (await first.locator('.row-main > span').first().textContent())!.trim();
  await expect(first).toHaveAccessibleName(/, lugar, Saúde.*Ver pontos perto\.$/);
  await first.click();
  await expect(page).toHaveURL(/lugar=/);
  await expect(panel(page).getByRole('heading', { level: 2, name })).toBeVisible();
  const stops = panel(page)
    .getByRole('list', { name: `Pontos perto de ${name}` })
    .getByRole('link');
  await expect(stops.first()).toBeVisible();
  await expect(stops.first().locator('.line-chip').first()).toBeVisible();
  await expect(panel(page).getByText(/Distância em linha reta\.$/)).toBeVisible();
  await expect(panel(page).getByText(/© Colaboradores do OpenStreetMap/)).toBeVisible();

  await panel(page).getByRole('link', { name: 'Como chegar' }).click();
  await expect(page).toHaveURL(/para=lugar%3A/);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Como chegar' })).toBeVisible();
});

test('typing "farmácia" finds pharmacies, and a place row opens the place, not the trip', async ({
  page,
}) => {
  await openPontos(page);
  await searchBox(page).fill('farmácia');
  const pharmacy = panel(page)
    .getByRole('list', { name: 'Resultados da busca' })
    .getByRole('link', { name: /, lugar, Farmácia/ })
    .first();
  await expect(pharmacy).toBeVisible({ timeout: 15_000 });
  await pharmacy.click();
  await expect(page).toHaveURL(/lugar=/);
  await expect(page).not.toHaveURL(/para=/);
  await expect(panel(page).getByRole('link', { name: 'Como chegar' })).toBeVisible();
});

test('a name with no match says so and offers the chips as the next step', async ({ page }) => {
  await openPontos(page);
  await searchBox(page).fill('zzzzqq');
  await expect(
    panel(page).getByText(/^Nenhum ponto, rua ou lugar encontrado para “zzzzqq”/),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    panel(page)
      .getByRole('list', { name: 'Ou explore por tipo de lugar' })
      .getByRole('link', { name: 'Farmácias' }),
  ).toBeVisible();
});

test('an opened stop is in "Consultados" after a reload, and "Limpar" empties it', async ({
  page,
}) => {
  await openApp(page, 'ponto=5003');
  await networkReady(page);
  const stopName = (await panel(page).getByRole('heading', { level: 2 }).textContent())!.trim();
  await openTab(page, 'Pontos');
  await page.reload();
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Pontos' })).toBeVisible();
  const recent = panel(page).getByRole('list', { name: 'Consultados' });
  await expect(recent.getByRole('link').first()).toContainText(stopName);
  await panel(page).getByRole('button', { name: 'Limpar pontos consultados' }).click();
  await expect(panel(page).getByRole('heading', { name: 'Consultados' })).toHaveCount(0);
  await page.reload();
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Pontos' })).toBeVisible();
  await expect(chips(page)).toBeVisible();
  await expect(panel(page).getByRole('heading', { name: 'Consultados' })).toHaveCount(0);
});

test('places.json is fetched only when a chip is tapped, and the chip row never widens the page', async ({
  page,
}) => {
  const placeFetches: string[] = [];
  page.on('request', (r) => {
    if (/\/data\/places(-ruas)?\.json/.test(r.url())) placeFetches.push(r.url());
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await openPontos(page);
  await expect(chips(page)).toBeVisible();
  await page.waitForTimeout(1200);
  expect(placeFetches).toEqual([]);

  // The row scrolls sideways inside itself, with no scrollbar drawn, and the page does not.
  const box = await chips(page).evaluate((el) => ({
    scrolls: el.scrollWidth > el.clientWidth,
    bar: el.offsetHeight - el.clientHeight,
    page: document.documentElement.scrollWidth - innerWidth,
  }));
  expect(box).toEqual({ scrolls: true, bar: 0, page: 0 });

  await chips(page).getByRole('link', { name: 'Mercados' }).click();
  await expect(
    panel(page).getByRole('list', { name: 'Mercados' }).getByRole('link').first(),
  ).toBeVisible();
  // Without a location: the best-known places first, and a way to sort by distance.
  await expect(panel(page).getByText('Os mais conhecidos primeiro.')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Ordenar por distância' })).toBeVisible();
  expect(placeFetches.filter((u) => u.includes('places.json'))).toHaveLength(1);
  expect(placeFetches.filter((u) => u.includes('places-ruas'))).toHaveLength(0);
});
