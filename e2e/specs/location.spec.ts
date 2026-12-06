/**
 * The rider's own location, driven through a scripted `navigator.geolocation` (support/geo.ts) on
 * the fake network (src/dev/fakes.ts). Each journey asserts what the rider sees: the dot and its
 * accuracy circle, the words in Perto or over the map, and the stops listed.
 * Service and thresholds: docs/localizacao.md.
 */
import type { Locator, Page } from '@playwright/test';
import { expect, networkReady, openApp, openTab, panel, test } from '../support/app.ts';
import { emit, geoCalls, scriptGeolocation, type FixStep } from '../support/geo.ts';

const M_PER_DEG = 111_195;
/** Stop "Av. Getúlio Vargas, 500" of the fake network; the GPS fix lands 9 m from it. */
const GPS = { lat: -15.60108, lng: -56.0974 };
const GPS_STOP = 'Av. Getúlio Vargas, 500';
/** 1.8 km north: what a coarse network fix reports; its nearest stop is another one. */
const COARSE = { lat: GPS.lat + 1800 / M_PER_DEG, lng: GPS.lng };
const COARSE_STOP = 'Av. do CPA, 1550';
/** Two consecutive stops of trajeto 9100-I, 380 m apart: the walk crosses their midpoint. */
const A = { lat: -15.554516334564525, lng: -56.06863585548728, nome: 'Av. Beira Rio, 200' };
const B = {
  lat: -15.551259554687359,
  lng: -56.0675616912578,
  nome: 'Rua Presidente Marques, 1450',
};
/** Rondonópolis, 210 km away: outside Cuiabá and Várzea Grande. */
const ELSEWHERE = { lat: -16.4673, lng: -54.6372 };

const nearList = (page: Page): Locator =>
  panel(page).getByRole('list', { name: 'Pontos perto de você' });
const firstStop = (page: Page): Locator => nearList(page).getByRole('link').first();
const dot = (page: Page): Locator => page.getByRole('img', { name: /^Sua localização/ });
const circle = (page: Page): Locator => page.locator('.loc-dot .loc-acc');
const locateControl = (page: Page): Locator =>
  page.getByRole('button', { name: 'Mostrar minha localização' });

/** Pontos → "Ver pontos perto de mim": the stops near the rider (the retired Perto tab's job). */
async function openPerto(page: Page): Promise<void> {
  await openApp(page);
  await networkReady(page);
  await openTab(page, 'Pontos');
  await panel(page).getByRole('button', { name: 'Ver pontos perto de mim' }).click();
}

async function centre(l: Locator): Promise<{ x: number; y: number }> {
  const b = await l.boundingBox();
  if (!b) throw new Error('not rendered');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
const diameter = async (l: Locator) => (await l.boundingBox())?.width ?? 0;

/** The position never reaches the address bar. */
async function expectNoPositionInUrl(page: Page): Promise<void> {
  expect(decodeURIComponent(page.url())).not.toMatch(/-1[56]\.\d{2}|-5[46]\.\d{2}/);
}

test('the permission prompt is not asked on load, only from a location control', async ({
  page,
}) => {
  await scriptGeolocation(page, [{ ...GPS, acc: 12, delayMs: 200 }]);
  await openApp(page);
  await networkReady(page);
  await page.waitForTimeout(1500);
  expect(await geoCalls(page)).toHaveLength(0);
  await expect(page.getByText('Procurando sua localização…')).toHaveCount(0);

  await locateControl(page).click();
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±15 m');
  const calls = await geoCalls(page);
  expect(calls).toHaveLength(1);
  // GPS on, never a cached position.
  expect(calls[0]).toMatchObject({
    kind: 'watch',
    options: { enableHighAccuracy: true, maximumAge: 0 },
  });
});

test('a coarse network fix 1.8 km off, then a 12 m GPS fix: ends on the GPS fix', async ({
  page,
}) => {
  await scriptGeolocation(page, [
    { ...COARSE, acc: 300, delayMs: 300 },
    { ...GPS, acc: 12, delayMs: 4000 },
  ]);
  await openPerto(page);
  // First the network's guess, said to be approximate, its distances rounded.
  await expect(panel(page).getByText('Localização aproximada, ±300 m.')).toBeVisible();
  await expect(firstStop(page)).toContainText(COARSE_STOP);
  await expect(firstStop(page)).toContainText('~');
  await expect(panel(page).getByRole('button', { name: 'Ajustar no mapa' })).toBeVisible();
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±300 m');
  const coarseCircle = await diameter(circle(page));
  expect(coarseCircle).toBeGreaterThan(150);

  // Then the GPS fix: the list, the dot and the circle follow it.
  await expect(firstStop(page)).toContainText(GPS_STOP, { timeout: 8000 });
  await expect(firstStop(page)).not.toContainText('~');
  await expect(panel(page).getByText(/Localização aproximada/)).toHaveCount(0);
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±15 m');
  expect(await diameter(circle(page))).toBeLessThan(40);
  await expectNoPositionInUrl(page);
});

test('a good fix followed by a worse one keeps the good one', async ({ page }) => {
  await scriptGeolocation(page, [
    { ...GPS, acc: 10, delayMs: 300 },
    // 60 m away, inside its own 150 m circle: no sign the rider moved.
    { lat: GPS.lat + 60 / M_PER_DEG, lng: GPS.lng, acc: 150, delayMs: 2000 },
  ]);
  await openPerto(page);
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±10 m');
  await expect(firstStop(page)).toContainText(GPS_STOP);
  const before = await centre(dot(page));
  await page.waitForTimeout(2800);
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±10 m');
  await expect(panel(page).getByText(/Localização aproximada/)).toHaveCount(0);
  const after = await centre(dot(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
});

test('a rider walking past the midpoint of two stops is followed', async ({ page }) => {
  // 10 fixes, 1 s and 1.4 m apart (walking pace), from 7 m before the midpoint to 7 m after.
  const at = (f: number): FixStep => ({
    lat: A.lat + (B.lat - A.lat) * f,
    lng: A.lng + (B.lng - A.lng) * f,
    acc: 8,
    speed: 1.4,
    heading: 18,
  });
  const f0 = 0.5 - 7 / 380;
  const fStep = 14 / 380 / 9;
  await scriptGeolocation(page, [{ ...at(f0), delayMs: 300 }]);
  await openPerto(page);
  await expect(firstStop(page)).toContainText(A.nome);
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±10 m');
  // The camera has framed the first fix; the rider leaves the map alone from here.
  await page.waitForTimeout(800);
  const start = await centre(dot(page));
  for (let i = 1; i < 10; i++) {
    await page.waitForTimeout(1000);
    await emit(page, at(f0 + i * fStep));
  }
  await expect(firstStop(page)).toContainText(B.nome);
  const end = await centre(dot(page));
  expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeGreaterThan(5);
  // Moving at walking pace with a tight fix: the facing direction shows.
  await expect(page.locator('.loc-dot[data-heading="yes"] .loc-cone')).toBeVisible();
});

test('an impossible jump is rejected', async ({ page }) => {
  await scriptGeolocation(page, [{ ...GPS, acc: 10, delayMs: 300 }]);
  await openPerto(page);
  await expect(firstStop(page)).toContainText(GPS_STOP);
  const before = await centre(dot(page));
  // 5 km south one second later, with a tight radius: no bus does 18 000 km/h.
  await page.waitForTimeout(1000);
  await emit(page, { lat: GPS.lat - 5000 / M_PER_DEG, lng: GPS.lng, acc: 15 });
  await page.waitForTimeout(800);
  await emit(page, { ...GPS, acc: 10 });
  await page.waitForTimeout(500);
  await expect(firstStop(page)).toContainText(GPS_STOP);
  const after = await centre(dot(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
});

test('a stale cached fix is ignored', async ({ page }) => {
  // Ten minutes old, from elsewhere in town: the browser's cache, not where the rider is now.
  await scriptGeolocation(page, [{ ...COARSE, acc: 20, ageMs: 600_000, delayMs: 200 }]);
  await openPerto(page);
  await page.waitForTimeout(1200);
  await expect(panel(page).getByText('Procurando sua localização…')).toBeVisible();
  await expect(nearList(page)).toHaveCount(0);
  await expect(dot(page)).toHaveCount(0);
  await emit(page, { ...GPS, acc: 12 });
  await expect(firstStop(page)).toContainText(GPS_STOP);
});

test('an 800 m fix says approximate and offers the manual path', async ({ page }) => {
  await scriptGeolocation(page, [{ ...GPS, acc: 800, delayMs: 300 }]);
  await openPerto(page);
  await expect(panel(page).getByText('Localização aproximada, ±800 m.')).toBeVisible();
  await expect(firstStop(page)).toContainText('~');
  expect(await diameter(circle(page))).toBeGreaterThan(200);
  // "Ajustar no mapa": the dot sits at the map's centre; confirming makes it the rider's.
  await panel(page).getByRole('button', { name: 'Ajustar no mapa' }).click();
  await expect(page.getByText('Mova o mapa até o ponto ficar onde você está.')).toBeVisible();
  await expect(dot(page)).toHaveAccessibleName('Sua localização: mova o mapa para ajustar');
  const confirm = page.getByRole('button', { name: 'Usar este local' });
  await expect(confirm).toBeFocused();
  await confirm.click();
  await expect(panel(page).getByText('Local escolhido por você.')).toBeVisible();
  await expect(dot(page)).toHaveAccessibleName('Sua localização, escolhida por você');
  await expect(firstStop(page)).not.toContainText('~');
});

test('a fix in another city says outside the area', async ({ page }) => {
  await scriptGeolocation(page, [{ ...ELSEWHERE, acc: 20, delayMs: 300 }]);
  await openPerto(page);
  await expect(
    panel(page).getByText('Sua localização ficou fora de Cuiabá e Várzea Grande.'),
  ).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Ajustar no mapa' })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  await expect(dot(page)).toHaveCount(0);
});

for (const [code, title] of [
  [1, 'Sem permissão de localização.'],
  [2, 'Não foi possível obter sua localização.'],
  [3, 'A localização demorou demais.'],
] as const) {
  test(`error ${code}: "${title}" with a way forward`, async ({ page }) => {
    await scriptGeolocation(page, [{ error: code, delayMs: 300 }]);
    await openPerto(page);
    await expect(panel(page).getByText(title)).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Ajustar no mapa' })).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(nearList(page)).toHaveCount(0);
  });
}

test('dragging the dot sets the position by hand; the device location comes back on request', async ({
  page,
}) => {
  await scriptGeolocation(page, [{ ...GPS, acc: 12, delayMs: 200 }]);
  await openApp(page);
  await networkReady(page);
  await locateControl(page).click();
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±15 m');
  await page.waitForTimeout(800); // the camera settles on the fix
  const from = await centre(dot(page));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y - 30, { steps: 8 });
  await page.mouse.move(from.x + 80, from.y - 60, { steps: 8 });
  await page.mouse.up();
  await expect(dot(page)).toHaveAccessibleName('Sua localização, escolhida por você');
  // The card over the map says so (Início's list says it too).
  const card = page.getByRole('status').filter({ hasText: 'Local escolhido por você.' });
  await expect(card.first()).toBeVisible();
  const to = await centre(dot(page));
  expect(Math.hypot(to.x - from.x - 80, to.y - from.y + 60)).toBeLessThan(4);
  await expectNoPositionInUrl(page);

  await page.getByRole('button', { name: 'Usar localização do aparelho' }).first().click();
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±15 m');
  await expect(page.getByText('Local escolhido por você.')).toHaveCount(0);
  await expectNoPositionInUrl(page);
});
