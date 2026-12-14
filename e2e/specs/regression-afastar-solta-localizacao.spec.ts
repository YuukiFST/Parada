/**
 * Regression: after "Mostrar minha localização", zooming out with "Afastar" or the mouse wheel did
 * not end the camera's follow, so the next fix of the refining window zoomed back to the dot.
 * Every fix is sent with `emit` (support/geo.ts); the camera is read from the dev build's
 * `window.__paradaMap`.
 */
import type { Page } from '@playwright/test';
import { expect, isPhone, networkReady, openApp, test } from '../support/app.ts';
import { emit, geoCalls, scriptGeolocation } from '../support/geo.ts';

/** Next to stop "Av. Getúlio Vargas, 500" of the fake network. */
const HERE = { lat: -15.60108, lng: -56.0974 };

const zoom = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap.getZoom(),
  );

/** Waits for a camera that has not moved for 600 ms and returns its zoom. */
async function settledZoom(page: Page): Promise<number> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<boolean>((done) => {
              const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map })
                .__paradaMap;
              if (m.isMoving()) return done(false);
              const z = m.getZoom();
              setTimeout(() => done(!m.isMoving() && m.getZoom() === z), 600);
            }),
        ),
      { timeout: 20_000, intervals: [100] },
    )
    .toBe(true);
  return zoom(page);
}

/** First tap, answered indoors (±60 m): the camera frames the dot and the refining stays open. */
async function locateIndoors(page: Page): Promise<void> {
  await page.clock.install();
  await scriptGeolocation(page, []);
  await openApp(page);
  await networkReady(page);
  await page.waitForFunction(() => !!(window as { __paradaMap?: unknown }).__paradaMap);
  await page.getByRole('button', { name: 'Mostrar minha localização' }).click();
  await expect.poll(async () => (await geoCalls(page)).length).toBe(1);
  await emit(page, { ...HERE, acc: 60 });
  expect(await settledZoom(page)).toBeCloseTo(16, 1);
}

/** The refining goes on: a better fix, then the 20 s window closes. The zoom the rider chose stays. */
async function refiningEndsKeeping(page: Page, chosen: number): Promise<void> {
  await emit(page, { ...HERE, acc: 40 });
  await expect(page.getByRole('img', { name: 'Sua localização, ±40 m' })).toBeVisible();
  expect(await settledZoom(page)).toBeCloseTo(chosen, 1);
  await page.clock.fastForward(21_000);
  expect(await settledZoom(page)).toBeCloseTo(chosen, 1);
}

test('afastar pelo botão depois de Minha localização não volta a aproximar', async ({ page }) => {
  await locateIndoors(page);
  const out = page.getByRole('button', { name: 'Afastar' });
  for (let i = 0; i < 3; i++) {
    await out.click();
    await settledZoom(page);
  }
  const chosen = await zoom(page);
  expect(chosen).toBeLessThan(14);
  await refiningEndsKeeping(page, chosen);
});

test('afastar com a roda do mouse depois de Minha localização não volta a aproximar', async ({
  page,
}) => {
  test.skip(isPhone(page), 'a phone has no mouse wheel');
  await locateIndoors(page);
  const box = (await page.locator('.maplibregl-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  // One notch at a time, as a mouse sends them: MapLibre then zooms with no originalEvent on its
  // movestart (a burst of small deltas, a trackpad, carries one).
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(200);
  }
  const chosen = await settledZoom(page);
  expect(chosen).toBeLessThan(15);
  await refiningEndsKeeping(page, chosen);
});
