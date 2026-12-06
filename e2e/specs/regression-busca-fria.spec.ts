/**
 * Regression (2026-12-05): a cold `?busca=` link (shared, or a reload) never focuses the search
 * field, which is what loaded the places index, so the results stayed on "Buscando lugares…" and
 * never listed a place.
 */
import { expect, openApp, panel, test } from '../support/app.ts';

test('a cold ?busca= link lists places, not an endless "Buscando lugares…"', async ({ page }) => {
  await openApp(page, 'busca=goiabeiras');
  const results = panel(page).getByRole('list', { name: 'Resultados da busca' });
  await expect(results.getByText('Goiabeiras Shopping')).toBeVisible({ timeout: 15_000 });
  await expect(panel(page).getByText('Buscando lugares…')).toHaveCount(0);
});
