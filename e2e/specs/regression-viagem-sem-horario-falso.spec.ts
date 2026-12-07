/**
 * Regression (owner, 2026-12-06: no false information on screen), for "Como chegar". Production
 * build, real network and timetable, a fixed clock and no live feed.
 */
import type { Page } from '@playwright/test';
import { expandSheet, expect, panel, PROD_URL, test } from '../support/app.ts';

test.use({ baseURL: PROD_URL });

const options = (page: Page) => panel(page).getByRole('list', { name: 'Opções' }).getByRole('link');

async function openTrip(page: Page, local: string, from: string, to: string): Promise<void> {
  await page.clock.install({ time: new Date(`${local}:00-04:00`) });
  await page.route(/\/api\/vehicles/, (r) => r.abort());
  await page.goto(`/?de=ponto:${from}&para=ponto:${to}`);
  await expect(options(page).first()).toBeVisible({ timeout: 20_000 });
  await expandSheet(page);
}

const hrefs = (page: Page) =>
  options(page).evaluateAll((els) => els.map((a) => decodeURIComponent(a.getAttribute('href')!)));

test('a trip never boards at a stop registered off the path', async ({ page }) => {
  // Line 311 lists stop 204355775 away from its path: the rider is sent to the next one.
  await openTrip(page, '2026-12-07T10:00', '204355775', '204353578');
  const list = await hrefs(page);
  expect(list.some((h) => /opcao=12~\d+~/.test(h))).toBe(true);
  expect(list.filter((h) => h.includes('12~204355775~'))).toEqual([]);
});

test('a line whose trip duration is unknown is not offered with an arrival', async ({ page }) => {
  // Line 958 (trajeto 261) joins these two stops, but its table has no duration.
  await openTrip(page, '2026-12-07T10:00', '532313691', '204355503');
  expect((await hrefs(page)).filter((h) => /[=+]261~/.test(h))).toEqual([]);
});

test("after midnight, the last bus of yesterday's table is still offered", async ({ page }) => {
  // Line 711 leaves at 01:00 on the weekday table: Wednesday's, read on Thursday at 00:30.
  await openTrip(page, '2026-12-10T00:30', '204401909', '207428280');
  await expect(options(page).first()).toContainText('01:00');
  await expect(panel(page).getByText(/^Pela tabela, sem/)).toHaveCount(0);
});

test('on a holiday, a trip on the timetable carries the notice and "~"', async ({ page }) => {
  const notice = panel(page).getByText(/^Feriado em Cuiabá hoje/);
  await openTrip(page, '2026-12-08T10:00', '204401909', '207428280');
  await expect(notice).toBeVisible();
  await expect(options(page).first().locator('.planned-time')).toContainText('~');
  await expect(options(page).first()).toHaveAccessibleName(/programado para cerca de \d\d:\d\d/);
});

test('the evening before a holiday, tomorrow\'s first bus carries the notice and "~"', async ({
  page,
}) => {
  // Coophema to Bosque da Saúde: nothing left on Monday night.
  await openTrip(page, '2026-12-07T23:50', '204355450', '207429873');
  await expect(panel(page).getByText(/^Feriado em Cuiabá amanhã/)).toBeVisible();
  await expect(options(page).first()).toContainText(/Primeira saída amanhã às ~\d\d:\d\d/);
  await options(page).first().click();
  await expect(panel(page).getByText(/^Feriado em Cuiabá amanhã/)).toBeVisible();
  await expect(panel(page).locator('.leave-line .planned-time')).toContainText('~');
});
