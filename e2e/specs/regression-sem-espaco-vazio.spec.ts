/**
 * Regression (owner, 2026-12-06, real phone at 360 px): "no wasted space". With one favourite the
 * sheet stood at full height with a blank body, and the back arrow had a row to itself above the
 * title. A sheet is never taller than its content, and back, title and action share one row.
 */
import type { Page } from '@playwright/test';
import { expect, isPhone, openTab, panel, searchBox, sheetHandle, test } from '../support/app.ts';

/** Px between the panel's last text or control and the foot of its scroll area. */
const blankUnder = (page: Page) =>
  page.evaluate(() => {
    const body = document.getElementById('painel')!;
    let last = 0;
    for (const el of body.querySelectorAll('a, button, input, p, li, h2, h3')) {
      if (!el.closest('.sr-only')) last = Math.max(last, el.getBoundingClientRect().bottom);
    }
    return Math.round(body.getBoundingClientRect().bottom - last);
  });

test('a short view never leaves a blank sheet: Favoritos with 0, 1 and 2 favourites, a search with one result', async ({
  page: first,
}) => {
  test.skip(!isPhone(first), 'the sheet exists on phones only');
  test.slow(); // three favourites lists, each a fresh page
  for (const lines of [[], ['9100'], ['9100', '9101']]) {
    const page = await first.context().newPage();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(
      (f) => localStorage.setItem('parada:favoritos', f),
      JSON.stringify({ lines, stops: [] }),
    );
    const what = `${lines.length} favourites`;
    const row = panel(page).getByRole('list', { name: 'Linhas favoritas' }).getByRole('link');
    await page.goto('/?fake=1&aba=favoritos');
    await expect(row).toHaveCount(lines.length);
    // At rest the whole list shows, not only the heading.
    if (lines.length) await expect(sheetHandle(page)).toHaveAttribute('aria-label', /recolhido/);
    await expect.poll(() => blankUnder(page), what).toBeLessThanOrEqual(24);
    expect(await blankUnder(page), what).toBeGreaterThanOrEqual(0);
    // Coming from a tab at full height, as the owner did.
    await openTab(page, 'Ajustes');
    await expect(sheetHandle(page)).toHaveAttribute('aria-label', /expandido/);
    await openTab(page, 'Favoritos');
    await expect(row).toHaveCount(lines.length);
    await expect.poll(() => blankUnder(page), `${what}, from Ajustes`).toBeLessThanOrEqual(24);
    await page.close();
  }
  await first.setViewportSize({ width: 360, height: 800 });
  await first.goto('/?fake=1&aba=linhas');
  await searchBox(first).fill('620');
  await expect(panel(first).getByRole('list', { name: 'Resultados da busca' })).toBeVisible();
  // While the rider types the field stays put; once it is left, the sheet fits the result.
  const typing = (await searchBox(first).boundingBox())!.y;
  expect(typing).toBeLessThan(200);
  await searchBox(first).blur();
  await expect.poll(() => blankUnder(first), 'one search result').toBeLessThanOrEqual(24);
});

test('the back arrow shares its row with the title', async ({ page }) => {
  if (isPhone(page)) await page.setViewportSize({ width: 360, height: 800 });
  for (const query of [
    'para=ponto:5026&de=ponto:5003',
    'ponto=5026',
    'linha=9100&horarios=uteis',
  ]) {
    await page.goto(`/?fake=1&${query}`);
    const back = panel(page).locator('.view-head').getByRole('button', { name: 'Voltar' });
    await expect(back).toBeVisible();
    // Both boxes in one frame: the sheet may still be moving.
    const { b, t } = await back.evaluate((el) => {
      const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
      return { b: box(el), t: box(el.parentElement!.querySelector('.view-title')!) };
    });
    expect(b.width, query).toBeGreaterThanOrEqual(44);
    expect(b.height, query).toBeGreaterThanOrEqual(44);
    expect(t.x, query).toBeGreaterThanOrEqual(b.x + b.width - 0.5);
    expect(t.y, query).toBeGreaterThanOrEqual(b.y);
    expect(t.y, query).toBeLessThan(b.y + b.height / 2);
  }
});
