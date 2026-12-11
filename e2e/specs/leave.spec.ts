/**
 * The trip detail's leave line (docs/design/r4/LACUNAS-PONTOOS.md, 3.e item 2 and
 * scenario 7): at a fixed 23:40 with buses past the timetable, a same-night option exists, and the
 * detail gives no time to leave from a bus on the road. Fake network and seeds as in
 * trip-night.spec.ts.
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

// The owner's rule (2026-12-11): no time to leave from a live bus, as text or alert, unless
// recordings prove it right; they did not (docs/avaliacao-previsoes.md, "Hora de sair").
test('linha informada ao vivo: nem "Saia em N min", nem aviso de hora de sair', async ({
  page,
}) => {
  await openOption(page, 'frota=1&de=ponto:5009&para=ponto:5013', '101');
  // The live bus is on screen, so a leave time would have what to rest on.
  await expect(panel(page).locator('.steps .eta-value')).toHaveCount(1);
  await expect(panel(page)).not.toContainText(/Saia/);
  await expect(panel(page).getByRole('button', { name: /avis/i })).toHaveCount(0);
});

// The same rule for a bus whose line is only inferred. Such a bus is offered only when the
// timetable has none for the trip, so no planned time takes its place.
test('linha provável: nenhuma hora de saída, nem aviso', async ({ page }) => {
  await openOption(page, 'frota=16&de=ponto:5035&para=ponto:5027', '306');
  // The inferred-line bus is on screen, so a leave time would have what to rest on.
  await expect(panel(page).locator('.steps .trip-approx')).toHaveCount(1);
  await expect(panel(page)).not.toContainText(/Saia/);
  await expect(panel(page).locator('.leave-line')).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: /avis/i })).toHaveCount(0);
  await expect(panel(page).locator('.trip-facts')).toContainText('linha provável');
  await expect(panel(page).locator('.steps .eta')).toHaveCount(0);
  await expect(
    panel(page).getByText(/^Depois do último horário: um ônibus com linha provável/),
  ).toBeVisible();
});
