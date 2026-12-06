/**
 * Regression (lead, 2026-12-06): the published Worker has a daily request limit, and over it
 * Cloudflare answers `/api/vehicles` with an error page (HTTP 429, or 5xx). The app must say in
 * rider words that live positions are unavailable and the timetable is shown, keep every view on
 * the timetable, ask the endpoint no faster than once a minute while it fails, and go back to its
 * normal cadence on the first success (src/state/realtimeDeps.ts, `liveUnavailable` in
 * src/state/app.ts).
 *
 * Real data on the production build and a fake clock, so a minute
 * of backoff takes no real minute. Monday 10:00 in Cuiabá, when stop 204402258 has planned trips.
 */
import type { Page, Route } from '@playwright/test';
import { expect, panel, PROD_URL, test } from '../support/app.ts';
import { vehiclesBody } from '../support/network.ts';

// The production build: real data and the real feed (the dev server's fakes never ask the endpoint,
// and its module loader stalls under a fake clock).
test.use({ baseURL: PROD_URL });

const MONDAY_10H = new Date('2026-12-07T14:00:00Z'); // UTC−4
const STOP = '204402258';
const UNAVAILABLE = 'Ao vivo fora do ar: mostrando horários';

/** The page's clock: the install time, plus real time since, plus every jump. */
let installedAt = 0;
let jumped = 0;
const pageNow = () => MONDAY_10H.getTime() + (Date.now() - installedAt) + jumped;

/** Lets the clock run `ms` in steps, so each timer the feed sets after a failure fires in turn. */
async function advance(page: Page, ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 5000) {
    await page.clock.fastForward(5000);
    jumped += 5000;
    await page.waitForTimeout(100); // the request, if any, and its answer
  }
}

test('when the live feed answers 429, the app says so, shows the timetable and asks once a minute', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: MONDAY_10H });
  installedAt = Date.now();
  jumped = 0;
  let ok = false;
  const asked: number[] = [];
  const answer = async (route: Route) => {
    asked.push(pageNow());
    if (!ok)
      return route.fulfill({
        status: 429,
        contentType: 'text/html',
        body: '<!doctype html><title>Worker exceeded resource limits</title>',
      });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: vehiclesBody(pageNow(), new URL(route.request().url()).search.slice(1)),
    });
  };
  await page.route(/\/api\/vehicles(?:\?|$)/, answer);
  await page.route(/\/api\/memoria(?:\?|$)/, (route) =>
    route.fulfill({ status: 429, contentType: 'text/html', body: '' }),
  );

  await page.goto(`/?ponto=${STOP}`);
  await expect(panel(page).getByRole('heading', { level: 2 })).toBeVisible({ timeout: 40_000 });

  // The chip says it in rider words; so do the notice and the live region.
  const chip = page.locator('.chip-status');
  await expect(chip).toHaveText(UNAVAILABLE, { timeout: 15_000 });
  await expect(page.getByText(/^As posições ao vivo estão fora do ar agora\./)).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(
    'Posições ao vivo indisponíveis agora. Mostrando os horários programados.',
  );
  // The stop keeps working on the timetable, and nothing reads as live.
  await expect(panel(page).getByText('programado').first()).toBeVisible();
  await expect(page.getByText('Ao vivo', { exact: true })).toHaveCount(0);

  // While it fails: no request before a minute has passed, then exactly one.
  const first = asked.length;
  await advance(page, 55_000);
  expect(asked.length, 'asked again before a minute').toBe(first);
  await advance(page, 45_000);
  expect(asked.length - first, 'one request in the second minute').toBe(1);
  const gap = asked.at(-1)! - asked[first - 1]!;
  expect(gap).toBeGreaterThanOrEqual(60_000);

  // The endpoint answers again: the next request succeeds and the cadence is normal at once.
  ok = true;
  await advance(page, 65_000);
  await expect(chip).not.toHaveText(UNAVAILABLE);
  await expect(page.getByText(/^As posições ao vivo estão fora do ar agora\./)).toHaveCount(0);
  const recovered = asked.length;
  await advance(page, 20_000);
  expect(asked.length, 'normal polling after the first success').toBeGreaterThan(recovered);
});
