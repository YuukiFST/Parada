/**
 * The iPhone has no install command for a site (PARA-73): Ajustes shows "Instalar na Tela de Início",
 * which opens the taps for the browser the rider is in, and carries the favourites by a 1-hour cookie.
 */
import type { Page } from '@playwright/test';
import { expect, openApp, openTab, panel, test } from '../support/app.ts';

const SAFARI = (v: number) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${v}.0 Mobile/15E148 Safari/604.1`;
const CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1';
const INSTAGRAM =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0';

async function asIphone(page: Page, ua: string, standalone = false): Promise<void> {
  await page.addInitScript(
    ([u, s]) => {
      Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => u });
      Object.defineProperty(navigator, 'standalone', { get: () => s });
    },
    [ua, standalone] as const,
  );
}

const button = (page: Page) =>
  panel(page).getByRole('button', { name: 'Instalar na Tela de Início' });
const steps = (page: Page) => panel(page).locator('.ios-install-step');

const CASES: [string, string, string[]][] = [
  [
    'Safari 27',
    SAFARI(27),
    ['menu da página', 'Compartilhar', 'Adicionar à Tela de Início', 'Adicionar'],
  ],
  ['Safari 26', SAFARI(26), ['Mais', 'Compartilhar', 'Adicionar à Tela de Início', 'Adicionar']],
  ['Safari 18', SAFARI(18), ['Compartilhar', 'Adicionar à Tela de Início', 'Adicionar']],
  ['Chrome', CHROME, ['Compartilhar', 'Adicionar à Tela de Início', 'Adicionar']],
];

for (const [name, ua, taps] of CASES) {
  test(`${name} on an iPhone is told the taps of that browser`, async ({ page }) => {
    await asIphone(page, ua);
    await openApp(page);
    await openTab(page, 'Ajustes');
    await button(page).click();
    await expect(steps(page)).toHaveCount(taps.length);
    for (const [i, t] of taps.entries()) await expect(steps(page).nth(i)).toContainText(t);
  });
}

test('a browser inside another app is sent to Safari, with no button', async ({ page }) => {
  await asIphone(page, INSTAGRAM);
  await openApp(page);
  await openTab(page, 'Ajustes');
  await expect(panel(page).getByText('Abra esta página no Safari')).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

test('on the Home Screen the install button never shows', async ({ page }) => {
  await asIphone(page, SAFARI(27), true);
  await openApp(page);
  await openTab(page, 'Ajustes');
  await expect(button(page)).toHaveCount(0);
});

test('favourites go to the installed app by a 1-hour cookie', async ({ page, context }) => {
  await asIphone(page, SAFARI(27));
  await openApp(page);
  await page.evaluate(() =>
    localStorage.setItem('parada:favoritos', JSON.stringify({ lines: ['205'], stops: ['5026'] })),
  );
  await page.reload();
  await openTab(page, 'Ajustes');
  await button(page).click();
  const cookie = (await context.cookies()).find((c) => c.name === 'parada_fav');
  expect(decodeURIComponent(cookie?.value ?? '')).toBe('{"lines":["205"],"stops":["5026"]}');

  // The installed copy starts with its own storage empty and the cookie still there.
  const installed = await context.newPage();
  await asIphone(installed, SAFARI(27), true);
  await installed.addInitScript(() => localStorage.removeItem('parada:favoritos'));
  await openApp(installed);
  const stored = await installed.evaluate(() => localStorage.getItem('parada:favoritos'));
  expect(JSON.parse(stored ?? '{}')).toEqual({ lines: ['205'], stops: ['5026'] });
  expect((await context.cookies()).find((c) => c.name === 'parada_fav')).toBeUndefined();
});
