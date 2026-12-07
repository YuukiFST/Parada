/**
 * "Como chegar" at night, past the timetable (docs/como-chegar-roteador.md, 2026-12-06), on the fake
 * network (src/dev/fakes.ts), whose timetable runs 05:00 to 23:00 and whose last bus clears every
 * line by 23:25. The clock is installed at a Saturday night and keeps running.
 *
 * Stop ids and bus positions are fixed by the fakes' seeds: with `frota=1` the only bus, v1000
 * (line 101, reported), is 3.6 km along 101's ida; with `frota=16`, v1015 has no line in the feed
 * and the engine infers it on 306's volta, 1.5 km along.
 */
import type { Page } from '@playwright/test';
import { expandSheet, expect, networkReady, openApp, panel, test } from '../support/app.ts';

/** Saturday 2026-12-05 in Cuiabá (UTC-4). */
const at = (hhmm: string) => new Date(`2026-12-05T${hhmm}:00-04:00`);

async function openTrip(page: Page, clock: string, query: string): Promise<void> {
  await page.clock.install({ time: at(clock) });
  await openApp(page, query);
  await networkReady(page);
}

const options = (page: Page) => panel(page).getByRole('list', { name: 'Opções' }).getByRole('link');

test('uma viagem depois do último horário mostra a saída de amanhã e a duração da viagem', async ({
  page,
}) => {
  // 306 ida from its second stop to Centro; the fleet's only bus runs on line 101.
  await openTrip(page, '23:20', 'frota=1&de=ponto:5028&para=ponto:5038');
  const first = options(page).first();
  await expect(first).toBeVisible({ timeout: 15_000 });
  await expect(first).toContainText(/Primeira saída amanhã às 05:\d\d · programado/);
  await expect(first).toHaveAccessibleName(
    /a primeira saída é amanhã às 05:\d\d\. .*A viagem leva (de \d+ a \d+|cerca de \d+) minutos/,
  );
  // The trip's own range: both ends under 180 min, never the night's wait in it.
  const range = (await first.textContent())!.match(/(\d+)–(\d+)\s*min de viagem/);
  expect(range, 'a range "N–M min de viagem"').not.toBeNull();
  expect(Number(range![1])).toBeLessThan(180);
  expect(Number(range![2])).toBeLessThan(180);
  await expect(panel(page)).not.toContainText(/\d{3}–\d{3}\s*min/);
  await expect(
    panel(page).getByText(
      /^Pela tabela, sem mais ônibus hoje para esse trajeto\. A primeira opção amanhã sai às 05:\d\d\.$/,
    ),
  ).toBeVisible();
  // Not a live departure: no Eta anywhere on the list.
  await expect(panel(page).locator('.trip-options .eta')).toHaveCount(0);

  // The detail says when it starts and when to leave, as a planned time.
  await expandSheet(page);
  await first.click();
  await expect(panel(page).locator('.trip-facts')).toContainText(
    /^Primeira saída amanhã às 05:\d\d · \d+–\d+\s*min de viagem/,
  );
  await expect(panel(page).locator('.leave-line')).toContainText(
    /^Saia amanhã às programado para 05:\d\d para pegar o 306 · programado$/,
  );
});

test('um ônibus na rua depois da tabela com linha informada vira opção ao vivo', async ({
  page,
}) => {
  // 101 ida, boarding 1.1 km ahead of v1000, at 23:40 (no planned pass left on 101).
  await openTrip(page, '23:40', 'frota=1&de=ponto:5009&para=ponto:5013');
  const row = options(page)
    .filter({ has: page.locator('.badge', { hasText: /^101$/ }) })
    .first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.locator('.eta')).toHaveCount(1, { timeout: 15_000 });
  await expect(row).not.toContainText('programado');
  await expect(row).not.toContainText('linha provável');
  await expect(row).not.toContainText('Primeira saída');
});

test('o mesmo caso com a linha inferida dá linha provável e nenhuma previsão ao vivo', async ({
  page,
}) => {
  // 306 volta, boarding 360 m ahead of v1015 (line inferred by the engine), at 23:40.
  await openTrip(page, '23:40', 'frota=16&de=ponto:5035&para=ponto:5027');
  const row = options(page)
    .filter({ has: page.locator('.badge', { hasText: /^(linha provável )?306$/ }) })
    .first();
  await expect(row).toContainText('linha provável', { timeout: 15_000 });
  await expect(row.locator('.eta')).toHaveCount(0);
  await expect(row.locator('.trip-approx')).toHaveText(/^cerca de \d+ minutos~\d+\s*min$/);
  await expect(row).toHaveAccessibleName(/linha provável/);
});
