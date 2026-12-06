/**
 * Regression: a trip planned from an approximate location (docs/localizacao.md, "Adoção pelos
 * arquivos de viagem"). The origin "Sua localização" says how loose it is and offers the manual
 * path; once the rider sets the spot by hand the origin is named as theirs, never as the device's.
 */
import type { Locator, Page } from '@playwright/test';
import { expandSheet, expect, networkReady, openApp, panel, test } from '../support/app.ts';
import { scriptGeolocation } from '../support/geo.ts';

/** By line 205's west end on the fake network (as in trip.spec.ts), reported ±600 m. */
const LOOSE = { lat: -15.61004, lng: -56.13471, acc: 600, delayMs: 300 };
const SHOPPING = 's2vk66ejwne'; // Shopping Barão

const origin = (page: Page): Locator => panel(page).getByRole('link', { name: /^Partida: / });

test('a trip from a ±600 m fix says approximate, and a hand-set origin is named as chosen', async ({
  page,
}) => {
  await scriptGeolocation(page, [LOOSE]);
  await openApp(page, `para=lugar%3A${SHOPPING}`);
  await networkReady(page);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Como chegar' })).toBeVisible();

  await expect(origin(page)).toHaveAccessibleName('Partida: Sua localização. Alterar partida.');
  await expect(panel(page).getByText('Localização aproximada, ±600 m.')).toBeVisible();
  const adjust = panel(page).getByRole('button', { name: 'Ajustar no mapa' });
  await expect(adjust).toBeVisible();
  // Options are still planned from the loose fix, with ranges.
  await expect(
    panel(page).getByRole('list', { name: 'Opções' }).getByRole('link').first(),
  ).toBeVisible({ timeout: 15_000 });

  await adjust.click();
  const confirm = page.getByRole('button', { name: 'Usar este local' });
  await expect(confirm).toBeFocused();
  await confirm.click();
  await expandSheet(page);
  await expect(panel(page).getByText('Local escolhido por você.')).toBeVisible();
  await expect(panel(page).getByText(/Localização aproximada/)).toHaveCount(0);
  // The plan follows the hand-set spot (refreshing if the panel offers it) and names it so.
  const refresh = panel(page).getByRole('button', { name: 'Atualizar opções' });
  if (await refresh.isVisible()) await refresh.click();
  await expect(origin(page)).toHaveAccessibleName(
    'Partida: Local escolhido por você. Alterar partida.',
  );
  expect(decodeURIComponent(page.url())).not.toMatch(/-1[56]\.\d{2}|-5[46]\.\d{2}/);
});
