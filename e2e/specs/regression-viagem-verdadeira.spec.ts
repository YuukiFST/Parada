/**
 * Regression (owner, 2026-12-06: no false information on screen). "Como chegar" on real data, at a
 * fixed clock with no bus on the road: it names the stop screen's own times, warns about lines
 * registered wrong, and Favoritos counts buses as the line view does.
 */
import type { Page } from '@playwright/test';
import { expandSheet, expect, panel, PROD_URL, test } from '../support/app.ts';
import { vehiclesBody } from '../support/network.ts';

test.use({ baseURL: PROD_URL });

/** Opens `query` on Monday, 7 December, at 10:00, with the recorded fleet or an empty one. */
async function open(page: Page, query: string, fleet: boolean) {
  const now = new Date('2026-12-07T10:00:00-04:00').getTime();
  await page.clock.install({ time: now });
  const t0 = Date.now();
  await page.context().route(/\/api\/vehicles(?:\?|$)/, (route) => {
    const t = now + Date.now() - t0;
    const body = JSON.parse(vehiclesBody(t, new URL(route.request().url()).search.slice(1))) as {
      v: (string | number)[][];
    };
    if (!fleet) body.v = [];
    for (const v of body.v) v[6] = -20;
    return route.fulfill({ json: body });
  });
  await page.goto(`/?${query}`);
}

const options = (page: Page) => panel(page).getByRole('list', { name: 'Opções' }).getByRole('link');

test('the trip and the stop screen give the same planned time for the same bus', async ({
  page,
}) => {
  // Line 800 from Três Barras: its 10:00 trip is shorter than the line's median one.
  await open(page, 'de=-15.55300,-56.09500&para=-15.59600,-56.09680', false);
  const row = options(page)
    .filter({ has: page.locator('.badge', { hasText: /^800$/ }) })
    .first();
  const planned = await row.locator('.planned-time').innerText();
  const stop = /~(\d+)~/.exec(decodeURIComponent((await row.getAttribute('href'))!))![1]!;
  await page.goto(`/?ponto=${stop}`);
  await expandSheet(page);
  await expect(
    panel(page)
      .getByRole('link')
      .filter({ has: page.locator('.badge', { hasText: /^800$/ }) })
      .filter({ hasText: planned })
      .first(),
  ).toBeVisible();
});

test('a trip on a line registered with the wrong path says so, in the list and the steps', async ({
  page,
}) => {
  await open(page, 'de=ponto:204354934&para=ponto:204354660', false);
  const row = options(page).filter({ hasText: 'Trajeto da linha 853 pode estar errado' }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click();
  await expect(
    panel(page).getByText(/^O trajeto da linha 853 pode estar errado no cadastro/),
  ).toBeVisible();
});

test('Favoritos and the line view count the same buses in the same words', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('parada:favoritos', JSON.stringify({ lines: ['40721'], stops: [] })),
  );
  const counts = (text: string) =>
    ['em operação', 'com sentido não confirmado'].map((what) =>
      Number(new RegExp(`([0-9]+)[^0-9]{1,8}${what}`).exec(text)?.[1] ?? 0),
    );
  await open(page, 'aba=favoritos', true);
  const fav = panel(page)
    .getByRole('link')
    .filter({ hasText: /ônibus (em operação|com)/ });
  await expect(fav.first()).toBeVisible();
  const [running, unconfirmed] = counts(await fav.first().innerText());
  expect(running! + unconfirmed!).toBeGreaterThan(0);
  await expect(fav.first()).not.toContainText('ao vivo');
  await page.goto('/?linha=40721');
  // The facts settle after the first positions and after each tap.
  const facts = page.locator('.line-facts');
  const directions = panel(page).getByRole('group', { name: 'Sentido' }).getByRole('button');
  await expect(async () => {
    const perDirection: number[][] = [];
    for (const i of [0, 1]) {
      await directions.nth(i).click();
      await expect(directions.nth(i)).toHaveAttribute('aria-pressed', 'true');
      perDirection.push(counts(await facts.innerText()));
    }
    expect(perDirection[0]![0]! + perDirection[1]![0]!).toBe(running);
    expect(perDirection.map((c) => c[1])).toEqual([unconfirmed, unconfirmed]);
  }).toPass({ timeout: 15_000 });
});
