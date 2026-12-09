/**
 * Regression (owner, 2026-12-06: no false information on screen). A bare number of minutes far ahead,
 * or right after the app opens, promised a precision the engine does not have: past 2 min the
 * screen shows the measured range, and "Me avise" goes by its early end.
 * Production build and the real engine with nothing saved, fed one recorded frame: a phone that
 * has just opened the app.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expandSheet, expect, isPhone, panel, PROD_URL, test } from '../support/app.ts';
import { FRAME_FILE, vehiclesBody } from '../support/network.ts';

test.use({ baseURL: PROD_URL });

/** A bus the recorded frame reports on line 205. */
const bus205 = (
  JSON.parse(readFileSync(FRAME_FILE, 'utf8')) as {
    payload: { vehicles: { id: string; route?: { id: string } }[] };
  }
).payload.vehicles.find((v) => v.route?.id === '40721')!.id;

/** Opens the bus with only it in the feed, its position 20 s old. */
async function openBus(page: Page): Promise<void> {
  const now = new Date('2026-12-05T12:13:00-04:00').getTime();
  await page.clock.install({ time: now });
  const t0 = Date.now();
  await page.context().route(/\/api\/vehicles(?:\?|$)/, (route) => {
    const t = now + Date.now() - t0;
    const body = JSON.parse(vehiclesBody(t, new URL(route.request().url()).search.slice(1))) as {
      v: (string | number)[][];
    };
    body.v = body.v.filter((v) => v[0] === bus205);
    for (const v of body.v) v[6] = -20;
    return route.fulfill({ json: body });
  });
  await page.goto(`/?veiculo=${bus205}`);
  await expandSheet(page);
  await expect(nextStops(page).first()).toBeVisible();
}

const nextStops = (page: Page) =>
  panel(page).locator('section[aria-labelledby="h-next"]').getByRole('link');

test('a just-opened app shows one number up to 2 min and a range beyond, seen and spoken', async ({
  page,
}) => {
  if (isPhone(page)) await page.setViewportSize({ width: 320, height: 568 });
  await openBus(page);
  const etas = await nextStops(page)
    .locator('.eta')
    .evaluateAll((els) =>
      els.map((el) => ({
        shown: el.querySelector('.eta-value')!.textContent,
        spoken: el.querySelector('.sr-only')!.textContent.replace(/\s/g, ' '),
        lines: Math.round(el.getBoundingClientRect().height / 32),
        overflow: el.getBoundingClientRect().right - document.documentElement.clientWidth,
      })),
    );
  const single = etas.filter((e) => /^(agora|\d+)$/.test(e.shown));
  const ranges = etas.filter((e) => !single.includes(e));
  expect(single.length, 'near stops').toBeGreaterThan(0);
  expect(ranges.length, 'far stops').toBeGreaterThan(0);
  for (const e of single) expect(e.shown).toMatch(/^(agora|1|2)$/);
  for (const e of ranges) {
    const [, low, high] = /^(\d+) a (\d+)$/.exec(e.shown) ?? [];
    expect(Number(high), e.shown).toBeGreaterThan(Number(low));
    expect(e.spoken).toMatch(new RegExp(`^em ${low} a ${high} minutos, previsão aproximada`));
  }
  for (const e of etas) {
    expect(e.lines, e.shown).toBe(1);
    expect(e.overflow, e.shown).toBeLessThanOrEqual(0);
  }
});

test('"Me avise" at 5 min fires when the range starts at 5 min, not when its middle does', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'denied' });
    Notification.requestPermission = () => Promise.resolve('denied');
  });
  await openBus(page);
  await nextStops(page)
    .filter({ hasText: /\D5 a \d+/ })
    .first()
    .click();
  await expect(page).toHaveURL(/[?&]ponto=\d+/);
  await panel(page).getByRole('button', { name: 'Me avise' }).click();
  await panel(page)
    .getByRole('radio', { name: /^205 para / })
    .first()
    .check();
  // "Por ponto" is the default now; this regression is about the 5 min lead.
  await panel(page).getByRole('radio', { name: '5 min' }).check();
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  await expect(page.locator('.notice-told')).toContainText(
    /O 205 deve chegar em [45]\sa\s\d+\smin\./,
  );
});
