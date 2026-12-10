/**
 * Regression: tapping "Mostrar minha localização" moved the camera to the position held from before,
 * ahead of the device's answer, and left it there when the current fix came.
 * Every fix is sent with `emit` (support/geo.ts), so the test decides when the GPS answers; the
 * camera is read from the dev build's `window.__paradaMap`.
 */
import type { Page } from '@playwright/test';
import { expect, isPhone, networkReady, openApp, test } from '../support/app.ts';
import { emit, geoCalls, scriptGeolocation } from '../support/geo.ts';

const M_PER_DEG = 111_195;
/** Where the rider was on the first tap (next to stop "Av. Getúlio Vargas, 500" of the fake network). */
const OLD = { lat: -15.60108, lng: -56.0974 };

type Cam = { lat: number; lng: number; zoom: number };

const locate = (page: Page) => page.getByRole('button', { name: 'Mostrar minha localização' });
const dot = (page: Page) => page.getByRole('img', { name: /^Sua localização/ });
const north = (m: number) => ({ lat: OLD.lat + m / M_PER_DEG, lng: OLD.lng });

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = (b.lat - a.lat) * M_PER_DEG;
  const dLng = (b.lng - a.lng) * M_PER_DEG * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

async function camera(page: Page): Promise<Cam> {
  return page.evaluate(() => {
    const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
    const c = m.getCenter();
    return { lat: c.lat, lng: c.lng, zoom: m.getZoom() };
  });
}

/** Waits for a camera that has not moved for 600 ms. */
async function settled(page: Page): Promise<Cam> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<boolean>((done) => {
              const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map })
                .__paradaMap;
              if (m.isMoving()) return done(false);
              const c0 = m.getCenter().toArray().join() + m.getZoom();
              setTimeout(
                () => done(!m.isMoving() && m.getCenter().toArray().join() + m.getZoom() === c0),
                600,
              );
            }),
        ),
      { timeout: 20_000, intervals: [100] },
    )
    .toBe(true);
  return camera(page);
}

async function open(page: Page): Promise<void> {
  await page.clock.install();
  await scriptGeolocation(page, []);
  await openApp(page);
  await networkReady(page);
  await page.waitForFunction(() => !!(window as { __paradaMap?: unknown }).__paradaMap);
}

/** First tap, answered at OLD with radius `acc`; the camera frames it. */
async function firstLocate(page: Page, acc: number): Promise<void> {
  await open(page);
  await locate(page).click();
  await expect.poll(async () => (await geoCalls(page)).length).toBe(1);
  await emit(page, { ...OLD, acc });
  await expect(dot(page)).toBeVisible();
  const c = await settled(page);
  expect(metres(c, OLD)).toBeLessThan(5);
}

/**
 * The rider drags the map to look around: a gesture of their own, which ends the camera's follow
 * (the "Afastar" button and the mouse wheel do not, see the report).
 */
async function lookAround(page: Page): Promise<void> {
  const box = (await page.locator('.maplibregl-canvas').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 3;
  if (isPhone(page)) {
    // A finger, not a mouse: the phone project has touch.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, dx: number, dy: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y: y + dy }],
      });
    await touch('touchStart', 0, 0);
    for (let i = 1; i <= 16; i++) {
      await touch('touchMove', (120 * i) / 16, (180 * i) / 16);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(200);
    await touch('touchEnd', 120, 180);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 90, { steps: 8 });
    await page.mouse.move(x + 120, y + 180, { steps: 8 });
    await page.mouse.up();
  }
  const c = await settled(page);
  expect(metres(c, OLD)).toBeGreaterThan(100);
}

/** Second tap; the GPS has not answered 1.5 s later. Expected: the camera has not moved. */
async function secondTapBeforeAnyFix(page: Page): Promise<void> {
  const before = await settled(page);
  await locate(page).click();
  await expect.poll(async () => (await geoCalls(page)).length).toBe(2);
  await page.waitForTimeout(1500);
  const waiting = await camera(page);
  expect
    .soft(
      { movedM: Math.round(metres(waiting, before)), zoom: +waiting.zoom.toFixed(2) },
      'camera before the current fix arrived',
    )
    .toEqual({ movedM: 0, zoom: +before.zoom.toFixed(2) });
}

test('tocar de novo depois de um minuto não aproxima a posição antiga e acompanha a atual', async ({
  page,
}) => {
  const NEW = north(2000); // after a 2 km bus ride
  await firstLocate(page, 10);
  await lookAround(page);
  // More than 60 s after the fix at OLD: locationWatch.start() then drops it.
  await page.clock.fastForward(62_000);
  await secondTapBeforeAnyFix(page);

  await emit(page, { ...NEW, acc: 10 });
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±10 m');
  const after = await settled(page);
  expect(
    Math.round(metres(after, NEW)),
    `camera centre to the current fix, m (to the old one: ${Math.round(metres(after, OLD))} m)`,
  ).toBeLessThan(30);
});

test('tocar de novo parado volta à posição quando o aparelho a confirma', async ({ page }) => {
  await firstLocate(page, 10);
  await lookAround(page);
  await secondTapBeforeAnyFix(page);

  // Standing still: the device reports the very same position again.
  await emit(page, { ...OLD, acc: 10 });
  await expect.poll(async () => metres(await camera(page), OLD)).toBeLessThan(30);
});

test('primeiro toque: posição da rede 1,8 km fora e depois o GPS, a câmera termina no GPS', async ({
  page,
}) => {
  const COARSE = north(1800);
  await open(page);
  await locate(page).click();
  await expect.poll(async () => (await geoCalls(page)).length).toBe(1);
  await emit(page, { ...COARSE, acc: 300 });
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±300 m');
  await settled(page);
  await page.waitForTimeout(3000);
  await emit(page, { ...OLD, acc: 12 });
  await expect(dot(page)).toHaveAccessibleName('Sua localização, ±15 m');
  const after = await settled(page);
  expect(
    Math.round(metres(after, OLD)),
    `camera centre to the GPS fix, m (to the network one: ${Math.round(metres(after, COARSE))} m)`,
  ).toBeLessThan(30);
});
