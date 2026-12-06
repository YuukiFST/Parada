import type { Page } from '@playwright/test';
import {
  expandSheet,
  expect,
  isPhone,
  networkReady,
  openApp,
  openLine,
  openTab,
  panel,
  searchBox,
  tabWalk,
  test,
  type FocusStop,
} from '../support/app.ts';

function expectRingsAndOrder(stops: FocusStop[]) {
  const real = stops.filter((s) => s.domIndex >= 0);
  for (const s of real) expect(s.visibleRing, `focus ring not visible on ${s.label}`).toBe(true);
  // Tab order follows document order (no positive tabindex, nothing reordered by CSS) until it wraps.
  const wrap = real.findIndex((s, i) => i > 0 && s.domIndex <= real[i - 1]!.domIndex);
  const pass = wrap === -1 ? real : real.slice(0, wrap);
  expect(pass.length).toBeGreaterThan(3);
  for (let i = 1; i < pass.length; i++)
    expect(pass[i]!.domIndex).toBeGreaterThan(pass[i - 1]!.domIndex);
}

const firstInLine = (page: Page) =>
  isPhone(page)
    ? panel(page).getByRole('group', { name: 'Sentido' }).getByRole('button').first()
    : panel(page).getByRole('button', { name: 'Voltar', exact: true });

test('focus is visible and follows document order on home and in a line', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  expect(await page.locator('[tabindex]:not([tabindex="-1"]):not([tabindex="0"])').count()).toBe(0);
  expectRingsAndOrder(await tabWalk(page, 12));

  await openLine(page, '101');
  await expandSheet(page);
  await page
    .locator('body')
    .click({ position: { x: 1, y: 1 }, force: true })
    .catch(() => {});
  // Desktop: the card's back button opens the panel's order; phones have no back arrow in the line
  // card (owner, 2026-12-06), so the walk starts on the direction selector.
  await firstInLine(page).focus();
  const stops = await tabWalk(page, 10);
  expect(stops.every((s) => s.inPanel)).toBe(true);
  expectRingsAndOrder(stops);
});

test('the panel is no keyboard trap: Tab and Shift+Tab both leave it', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  await openLine(page, '205');
  await expandSheet(page);
  const inside = await panel(page)
    .locator('button, a[href], input')
    .filter({ visible: true })
    .count();
  const back = firstInLine(page);

  await back.focus();
  const forward = await tabWalk(page, inside + 8);
  expect(
    forward.some((s) => !s.inPanel),
    `Tab never left the panel:\n${forward.map((s) => s.label).join('\n')}`,
  ).toBe(true);

  await back.focus();
  const backward = await tabWalk(page, inside + 8, true);
  expect(
    backward.some((s) => !s.inPanel),
    'Shift+Tab never left the panel',
  ).toBe(true);

  if (isPhone(page)) {
    // The sheet handle is keyboard operable: arrows change the snap without trapping focus.
    const grab = page.getByRole('button', { name: /Toque para alternar o tamanho/ });
    await grab.focus();
    await page.keyboard.press('ArrowDown');
    await expect(grab).toHaveAttribute('aria-label', /pela metade/);
    await page.keyboard.press('ArrowUp');
    await expect(grab).toHaveAttribute('aria-label', /expandido/);
    await page.keyboard.press('Tab');
    await expect(grab).not.toBeFocused();
  }
});

test('"/" focuses the open tab\'s search field and Esc goes back', async ({ page }) => {
  await openApp(page);
  await networkReady(page);
  await openTab(page, 'Linhas');
  const field = searchBox(page);
  await page.locator('body').click({ position: { x: 1, y: 1 }, force: true });
  await expect(field).not.toBeFocused();
  await page.keyboard.press('/');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(''); // the "/" is not typed
  await page.keyboard.type('407');
  await panel(page)
    .getByRole('list', { name: 'Resultados da busca' })
    .getByRole('link')
    .first()
    .click();
  await expect(page).toHaveURL(/linha=/);

  await page.keyboard.press('Escape'); // → Linhas, with the query
  await expect(page).toHaveURL(/aba=linhas/);
  await expect(field).toHaveValue('407');
  // In a field with text, Esc belongs to the field: no navigation.
  await field.focus();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/aba=linhas/);
  // On a tab's first entry, Esc does not leave the tab.
  await field.fill('');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/aba=linhas/);
  await expect(field).toBeVisible();
});
