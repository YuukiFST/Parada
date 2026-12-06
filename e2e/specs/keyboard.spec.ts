import {
  expandSheet,
  expect,
  isPhone,
  networkReady,
  openApp,
  openLine,
  panel,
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
  await panel(page).getByRole('button', { name: 'Voltar', exact: true }).focus();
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
  const back = panel(page).getByRole('button', { name: 'Voltar', exact: true });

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
