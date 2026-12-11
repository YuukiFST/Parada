/**
 * The trip detail's leave line (docs/design/r4/LACUNAS-PONTOOS.md, 3.e item 2 and
 * scenario 7): at a fixed 23:40 with buses past the timetable, a same-night option exists, and the
 * leave line reads "Saia em" only for a live bus whose line was reported. Fake network and seeds
 * as in trip-night.spec.ts.
 */
import type { Page } from '@playwright/test';
import { expandSheet, expect, networkReady, openApp, panel, test } from '../support/app.ts';

async function openOption(page: Page, query: string, line: string): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-05T23:40:00-04:00') });
  await openApp(page, query);
  await networkReady(page);
  const row = panel(page)
    .getByRole('list', { name: 'Opções' })
    .getByRole('link')
    .filter({ has: page.locator('.badge', { hasText: new RegExp(`^(linha provável )?${line}$`) }) })
    .first();
  // The same-night option appears once the line's buses land (one re-plan).
  await expect(row).not.toContainText('Primeira saída', { timeout: 15_000 });
  await expect(row.locator('.eta, .trip-approx')).toHaveCount(1, { timeout: 15_000 });
  await expandSheet(page);
  await row.click();
  await expect(panel(page).getByRole('list', { name: 'Passo a passo' })).toBeVisible();
}

// The owner's rule (2026-12-10): no time-based alert unless recordings prove it rings at the right
// moment; the leave-time one did not (docs/avaliacao-previsoes.md, "Hora de sair").
test('linha informada ao vivo: "Saia em N min", sem aviso de hora de sair', async ({ page }) => {
  await openOption(page, 'frota=1&de=ponto:5009&para=ponto:5013', '101');
  const line = panel(page).locator('.leave-line');
  await expect(line).toHaveText(/^Saia em \d+\s*min para pegar o 101 · ao vivo$/);
  // Standing at the stop, the rider is never told to leave later than the bus may come: "Saia em"
  // goes by the early end of the range beside it, not its middle.
  const [leaveIn, earliest] = await panel(page).evaluate((el) => [
    Number(/em (\d+)/.exec(el.querySelector('.leave-line')!.textContent)![1]),
    Number(/^\d+/.exec(el.querySelector('.steps .eta-value')!.textContent)![0]),
  ]);
  expect(leaveIn).toBeLessThanOrEqual(earliest!);

  await expect(panel(page).getByRole('button', { name: /avis/i })).toHaveCount(0);
});

test('linha provável: nunca "Saia em", nunca aviso', async ({ page }) => {
  await openOption(page, 'frota=16&de=ponto:5035&para=ponto:5027', '306');
  const line = panel(page).locator('.leave-line');
  await expect(line).toHaveText(/^Saia por volta de \d\d:\d\d para pegar o 306 · linha provável$/);
  await expect(panel(page)).not.toContainText('Saia em');
  await expect(panel(page).getByRole('button', { name: /avis/i })).toHaveCount(0);
  await expect(panel(page).locator('.trip-facts')).toContainText('linha provável');
  await expect(panel(page).locator('.steps .eta')).toHaveCount(0);
  await expect(
    panel(page).getByText(/^Depois do último horário: um ônibus com linha provável/),
  ).toBeVisible();
});
