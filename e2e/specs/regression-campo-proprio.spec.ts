/**
 * Regression (owner, 2026-12-06, Android): "604" typed in the main search showed up in the field
 * for setting the workplace. One query signal was shared by every text field (src/state/router.ts);
 * now each field owns its query (`queryOf`/`setQuery`), and the endpoint chooser opens empty.
 * Covers the main search, the saved-place fields and the trip origin and destination fields, in
 * both orders.
 */
import type { Page } from '@playwright/test';
import { expect, networkReady, openApp, openTab, panel, searchBox, test } from '../support/app.ts';

const placeField = (page: Page) => page.getByRole('searchbox', { name: 'Buscar ponto ou lugar' });
const SHOPPING = 'lugar:s2vk66ejwne'; // Shopping Barão, data/places.json

test('a query typed in the main search does not appear in the workplace field', async ({
  page,
}) => {
  await openApp(page);
  await networkReady(page);

  // Main search → workplace field.
  await openTab(page, 'Linhas');
  await searchBox(page).fill('604');
  await openTab(page, 'Ir para');
  await panel(page).getByRole('link', { name: 'Definir trabalho' }).click();
  await expect(
    panel(page).getByRole('heading', { level: 2, name: 'Definir trabalho' }),
  ).toBeVisible();
  await expect(placeField(page)).toHaveValue('');

  // Workplace field → home field and back to the main search.
  await placeField(page).fill('ufmt');
  await page.goBack();
  await panel(page).getByRole('link', { name: 'Definir casa' }).click();
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Definir casa' })).toBeVisible();
  await expect(placeField(page)).toHaveValue('');
  await page.goBack();
  await openTab(page, 'Pontos');
  await expect(searchBox(page)).toHaveValue('');
});

test('the trip origin and destination fields each start empty and keep the main search', async ({
  page,
}) => {
  await openApp(page);
  await networkReady(page);
  // Main search → a place → its trip → the origin field.
  await openTab(page, 'Pontos');
  await searchBox(page).fill('shopping barao');
  await panel(page)
    .getByRole('link', { name: /^Shopping Barão, lugar/ })
    .click(); // the place view (track 1E), then its "Como chegar"
  await panel(page).getByRole('link', { name: 'Como chegar', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`para=${encodeURIComponent(SHOPPING)}`));
  await panel(page)
    .getByRole('button', { name: /Alterar partida\.$/ })
    .or(panel(page).getByRole('link', { name: /Alterar partida\.$/ }))
    .click();
  await expect(
    panel(page).getByRole('heading', { level: 2, name: 'Escolher partida' }),
  ).toBeVisible();
  await expect(placeField(page)).toHaveValue('');

  // Origin field → destination field.
  await placeField(page).fill('ufmt');
  await page.goBack();
  await panel(page)
    .getByRole('button', { name: /Alterar destino\.$/ })
    .or(panel(page).getByRole('link', { name: /Alterar destino\.$/ }))
    .click();
  await expect(
    panel(page).getByRole('heading', { level: 2, name: 'Escolher destino' }),
  ).toBeVisible();
  await expect(placeField(page)).toHaveValue('');

  // Destination field → back to the main search: it still holds its own text, none of theirs.
  await placeField(page).fill('alencastro');
  await page.goBack(); // the trip
  await page.goBack(); // the place
  await page.goBack(); // Pontos
  await expect(searchBox(page)).toHaveValue('shopping barao');
});
