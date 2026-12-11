/**
 * Regression (owner, 2026-12-11: "Eu cliquei em um onibus mas não falou qual era a linha"): the bus
 * panel said "Carro 2184 / Ida para Est Alencastro" and named the line only in the card over the
 * map. The panel itself now says the line, worded "Linha provável" when the engine inferred it and
 * "Sem linha informada" when there is none.
 */
import { expect, openApp, panel, test } from '../support/app.ts';

const header = (page: import('@playwright/test').Page) =>
  panel(page).getByRole('region', { name: 'Este ônibus' }).getByRole('heading', { level: 2 });

test('the bus panel names the bus’s line, probable line or lack of one', async ({ page }) => {
  // v1000 is a normal bus on 101, v1015 an inferred one on 306, v1007 one without a line
  // (src/dev/fakes.ts, SCENARIO_BY_SLOT).
  await openApp(page, 'veiculo=v1000');
  await expect(header(page)).toContainText('Linha 101 · Centro / CPA III');

  await openApp(page, 'veiculo=v1015');
  await expect(header(page)).toContainText('Linha provável 306 · Coxipó / Centro');

  await openApp(page, 'veiculo=v1007');
  await expect(header(page)).toContainText('Sem linha informada');
  await expect(header(page)).not.toContainText('Linha ');
});
