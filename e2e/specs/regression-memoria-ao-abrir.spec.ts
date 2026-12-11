/**
 * Regression (owner's report, 2026-12-10: a tapped bus's line showed no bus while PontoOS showed
 * it): the collector learns lines all day, so the app asks `/api/memoria` again when the rider opens
 * a line, stop or bus, not only once an hour: at most once every 5 minutes, and never with
 * "Economia de dados" (src/realtime/feed.ts).
 *
 * Real data on the production build and a fake clock; the live endpoints are stand-ins.
 */
import type { Page } from '@playwright/test';
import { expect, openLine, PROD_URL, test } from '../support/app.ts';
import { vehiclesBody } from '../support/network.ts';

test.use({ baseURL: PROD_URL });

const MONDAY_10H = new Date('2026-12-07T14:00:00Z'); // UTC−4

/** Counts the app's requests for the line memory. */
async function serveLive(page: Page): Promise<{ memory: number }> {
  const asked = { memory: 0 };
  await page.route(/\/api\/vehicles(?:\?|$)/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: vehiclesBody(MONDAY_10H.getTime(), new URL(route.request().url()).search.slice(1)),
    }),
  );
  await page.route(/\/api\/memoria(?:\?|$)/, (route) => {
    asked.memory++;
    return route.fulfill({
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({ t: MONDAY_10H.getTime() / 1000, m: {} }),
    });
  });
  return asked;
}

/** Lets a request the last tap may have started reach the route handler. */
const settle = (page: Page) => page.waitForTimeout(1000);

async function reopenLine(page: Page): Promise<void> {
  await page.goBack();
  await openLine(page, '205');
  await settle(page);
}

test('opening a line asks for the line memory again after 5 minutes, not before', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: MONDAY_10H });
  const asked = await serveLive(page);
  await page.goto('/');
  await openLine(page, '205');
  await settle(page);
  expect(asked.memory, 'first line opened').toBe(1);

  await reopenLine(page);
  expect(asked.memory, 'opened again at once').toBe(1);

  await page.clock.fastForward('06:00');
  await settle(page);
  expect(asked.memory, 'time alone asks nothing').toBe(1);

  await reopenLine(page);
  expect(asked.memory, 'opened again after 6 minutes').toBe(2);
});

test('with Economia de dados, opening a line never asks for the line memory', async ({ page }) => {
  await page.clock.install({ time: MONDAY_10H });
  await page.addInitScript(() => localStorage.setItem('parada:economia', '1'));
  const asked = await serveLive(page);
  await page.goto('/');
  await openLine(page, '205');
  await page.clock.fastForward('06:00');
  await reopenLine(page);
  expect(asked.memory).toBe(0);
});
