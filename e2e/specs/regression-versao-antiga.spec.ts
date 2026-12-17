/**
 * Regression (owner, 2026-12-06, real phone): after a deploy the phone kept showing the previous
 * version, served by the old precache. The page now reloads once by itself when the new service
 * worker takes over (src/state/swUpdate.ts). Later "deploys" of the production build are
 * published by changing index.html and its revision in sw.js.
 *
 * In a browser of its own: the suite's request routing makes Chromium swap an unchanged worker on
 * every visit. The basemap host does not resolve there, and the test's server has no live feed.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, isPhone, panel, searchBox, test } from '../support/app.ts';
import { MAP_ORIGIN } from '../support/network.ts';
import { serveBuild } from '../support/static.ts';

const DIST = 'e2e/.dist';

/** Kept across a reload, as on a phone: a page that reloads while hidden comes back hidden. */
const HIDDEN_KEY = 'teste:oculto';

const setVisibility = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate(
    ([s, key]) => {
      if (s === 'hidden') sessionStorage.setItem(key, '1');
      else sessionStorage.removeItem(key);
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    },
    [state, HIDDEN_KEY] as const,
  );

/** The open page learns of the deploy and its new worker takes over. */
const takeOver = (page: Page) =>
  page.evaluate(async () => {
    const changed = new Promise((r) =>
      navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }),
    );
    await (await navigator.serviceWorker.ready).update();
    await changed;
  });

test('a returning rider gets the new version without reloading, never mid-typing or twice', async ({
  page: suite,
  playwright,
}) => {
  test.skip(!isPhone(suite), 'one project is enough: nothing here depends on the layout');
  test.slow();
  const html = readFileSync(`${DIST}/index.html`, 'utf8');
  const sw = readFileSync(`${DIST}/sw.js`, 'utf8');
  const revision =
    /url:\s*"index\.html",\s*revision:\s*"(\w+)"|revision:\s*"(\w+)",\s*url:\s*"index\.html"/.exec(
      sw,
    );
  const rev = (revision?.[1] ?? revision?.[2])!;
  expect(rev, 'index.html is precached with a revision').toBeTruthy();
  const files = new Map<string, string>();
  const deploy = (n: number) => {
    files.set('/index.html', html.replace('<head>', `<head><meta name="deploy" content="${n}">`));
    files.set('/sw.js', sw.replace(rev, `deploy${n}`));
  };
  const browser = await playwright.chromium.launch({
    args: [`--host-resolver-rules=MAP ${new URL(MAP_ORIGIN).hostname} ~NOTFOUND`],
  });
  const page = await browser.newPage();
  await page.addInitScript((key) => {
    if (sessionStorage.getItem(key))
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
  }, HIDDEN_KEY);
  const deployed = page.locator('meta[name="deploy"]');
  const server = await serveBuild(DIST, files);
  let loads = 0;
  page.on('load', () => loads++);
  try {
    deploy(1);
    await page.goto(server.url);
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    await page.waitForTimeout(500);
    expect(loads, 'the first visit is not an update').toBe(1);

    // Opened after a deploy: the old version first, then one reload by itself.
    deploy(2);
    await page.goto(server.url);
    await expect(deployed).toHaveAttribute('content', '2', { timeout: 15_000 });
    await expect(panel(page)).toBeVisible();
    await expect.poll(() => loads, 'the visit and one reload').toBe(3);

    // No loop: the page that reload brought does not reload under the rider. It tells them, and
    // switches when they leave.
    deploy(3);
    await takeOver(page);
    await expect(page.getByText('Versão nova do Parada')).toBeVisible();
    expect(loads).toBe(3);
    await setVisibility(page, 'hidden');
    await expect(deployed).toHaveAttribute('content', '3');
    await expect.poll(() => loads).toBe(4);

    // That reload happened out of sight: another deploy waits for the rider's return.
    deploy(4);
    await takeOver(page);
    await page.waitForTimeout(500);
    expect(loads).toBe(4);
    await setVisibility(page, 'visible');
    await expect(deployed).toHaveAttribute('content', '4');
    await expect.poll(() => loads).toBe(5);

    // Left open in the recent apps after updating itself (2026-12-17): that page never checked for
    // a version again, so every later return kept the old one without a word.
    await setVisibility(page, 'hidden');
    await page.waitForFunction(() => performance.now() > 5500);
    deploy(5);
    await setVisibility(page, 'visible');
    await expect(deployed).toHaveAttribute('content', '5', { timeout: 15_000 });
    await expect.poll(() => loads).toBe(6);

    // In use for over 5 s: the new version waits until the rider leaves, and leaves a field alone.
    await page.goto(server.url);
    await expect(deployed).toHaveAttribute('content', '5');
    await page.waitForFunction(() => performance.now() > 5500);
    deploy(6);
    await takeOver(page);
    await searchBox(page).fill('60');
    await setVisibility(page, 'hidden');
    await page.waitForTimeout(500);
    expect(loads).toBe(7);
    await setVisibility(page, 'visible');
    await searchBox(page).blur();
    await setVisibility(page, 'hidden');
    await expect(deployed).toHaveAttribute('content', '6');
    await expect.poll(() => loads).toBe(8);
    await setVisibility(page, 'visible');

    // Back from recent apps (owner, 2026-12-11, no alert arrived): a page kept alive for over 5 s
    // asks for the version when it returns, and switches before the rider acts.
    await page.goto(server.url);
    await expect(deployed).toHaveAttribute('content', '6');
    await page.waitForFunction(() => performance.now() > 5500);
    deploy(7);
    await setVisibility(page, 'visible');
    await expect(deployed).toHaveAttribute('content', '7', { timeout: 15_000 });
    await expect.poll(() => loads).toBe(10);

    // A download that outlasts the 5 s after the return (14 s on the owner's phone): the rider is
    // told, nothing reloads under their hands, and the switch comes when they leave.
    await page.goto(server.url);
    await expect(deployed).toHaveAttribute('content', '7');
    await page.waitForFunction(() => performance.now() > 5500);
    await setVisibility(page, 'visible');
    await page.waitForTimeout(5500);
    deploy(8);
    await takeOver(page);
    await expect(page.getByText('Versão nova do Parada')).toBeVisible();
    expect(loads).toBe(11);
    await setVisibility(page, 'hidden');
    await expect(deployed).toHaveAttribute('content', '8');
    await expect.poll(() => loads).toBe(12);
  } finally {
    await browser.close();
    server.close();
  }
});
