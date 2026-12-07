/**
 * Regression (owner, 2026-12-06: no false information on screen). Real data and the real feed on
 * the production build, under a fixed clock; the live positions are one recorded frame.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expandSheet, expect, panel, PROD_URL, test } from '../support/app.ts';
import { FRAME_FILE, vehiclesBody } from '../support/network.ts';

test.use({ baseURL: PROD_URL });

const facts = (page: Page) => page.locator('.line-facts');
const at = (local: string) => new Date(`${local}-04:00`);

/** Opens `query` at Cuiabá time `local`, every position in the feed `ageSec` old. */
async function open(page: Page, query: string, local: string, ageSec = 20) {
  const now = at(local);
  await page.clock.install({ time: now });
  const t0 = Date.now();
  // The whole context: after the first load the service worker makes the requests.
  await page.context().route(/\/api\/vehicles(?:\?|$)/, (route) => {
    const t = now.getTime() + Date.now() - t0;
    const body = JSON.parse(vehiclesBody(t, new URL(route.request().url()).search.slice(1))) as {
      v: (string | number)[][];
    };
    for (const v of body.v) v[6] = -ageSec;
    return route.fulfill({ json: body });
  });
  await page.goto(`/?${query}`);
  // The timetable takes the facts' place.
  await expect(
    query.includes('horarios')
      ? panel(page).getByRole('heading', { name: 'Horários' })
      : facts(page).filter({ hasText: /ônibus (em operação|com|sem|localizado)/ }),
  ).toBeVisible();
}

/** A bus the recorded frame reports on line 205. */
const bus205 = (
  JSON.parse(readFileSync(FRAME_FILE, 'utf8')) as {
    payload: { vehicles: { id: string; route?: { id: string } }[] };
  }
).payload.vehicles.find((v) => v.route?.id === '40721')!.id;

test('a bus silent for 200 s has no next stop, no arrival and is not "em operação"', async ({
  page,
}) => {
  await open(page, 'linha=40721', '2026-12-07T10:00:00', 200);
  await expect(facts(page)).toContainText('sem sinal');
  await expect(facts(page)).not.toContainText('em operação');
  await expandSheet(page);
  await expect(panel(page).getByRole('heading', { name: 'Sem sinal' })).toBeVisible();
  await expect(panel(page).locator('.eta')).toHaveCount(0);
  await page.goto(`/?veiculo=${bus205}`);
  await expect(panel(page).getByText(/^Sem previsão: /)).toBeVisible();
  await expect(panel(page).getByText('Próximos pontos')).toHaveCount(0);
  await expect(panel(page).getByText(/Passou por/)).toHaveCount(0);
  // One silent bus is not a late feed.
  await expect(panel(page).locator('.veh-title')).toContainText('sem sinal há');
  await expect(page.getByText(/atrasad/)).toHaveCount(0);
});

test('on a holiday the weekday timetable is announced as a guide and marks no next departure', async ({
  page,
}) => {
  // Tuesday, 8 December: municipal holiday in Cuiabá, and the source still sends the weekday table.
  await open(page, 'linha=40721', '2026-12-08T10:00:00');
  await expect(
    page
      .locator('.notice')
      .filter({ hasText: /feriado/i })
      .first(),
  ).toBeVisible();
  await expandSheet(page);
  await expect(panel(page).locator('ol.timeline .planned-time').first()).toContainText('~');
  await page.goto('/?linha=40721&horarios=uteis');
  await expect(panel(page).getByRole('list', { name: /^Saídas programadas/ })).toBeVisible();
  await expect(panel(page).locator('li.is-next')).toHaveCount(0);
});

test('the stop list of a line says its clock times are estimates after the first stop', async ({
  page,
}) => {
  await open(page, 'linha=40721', '2026-12-07T10:00:00');
  await expandSheet(page);
  await expect(panel(page).getByText(/exatos só no primeiro ponto, estimados/)).toBeVisible();
});

test('the timetable after midnight names the departure still to come from yesterday', async ({
  page,
}) => {
  // Line 711's last weekday departure is at 01:00: one minute before it, on Thursday's date.
  await open(page, 'linha=40772&sentido=135&horarios=uteis', '2026-12-10T00:59:00');
  await expect(panel(page).getByText(/ainda da tabela de ontem/)).toContainText('01:00');
});
