/**
 * Regression (owner, 2026-12-15: "Os usuarios não vão saber o numero do carro, então eles nunca
 * serão capazes de saber o numero do carro para descobrir a linha deles."): Linhas offered
 * "Buscar linha ou carro" and listed buses under "Carros" by their fleet number. The field now
 * searches lines only, and a fleet number finds no bus.
 */
import { expect, networkReady, openApp, panel, searchBox, test } from '../support/app.ts';

test('Linhas searches lines only: a fleet number lists no bus', async ({ page }) => {
  // Fleet numbers 10100 and up are the fake buses (src/dev/fakes.ts); 10107 is no line's number.
  await openApp(page, 'aba=linhas');
  await networkReady(page);
  await expect(page.getByRole('searchbox', { name: 'Buscar linha', exact: true })).toBeVisible();
  for (const q of ['10107', 'Carro 10107']) {
    await searchBox(page).fill(q);
    await expect(panel(page).getByText(`Nenhuma linha encontrada para “${q}”.`)).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Carros' })).toHaveCount(0);
    await expect(panel(page).locator('a[href*="veiculo="]')).toHaveCount(0);
  }
});
