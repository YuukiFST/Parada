/**
 * What the phone's service worker shows when the server's empty push arrives with Parada closed
 * (docs/avisos.md, ROTEIRO A3): the text the app saved, worded by what the server says fired, and a
 * notification always, because Safari revokes a subscription whose push shows nothing.
 * Production build only: the fakes and the service worker never coexist (see playwright.config.ts).
 */
import type { BrowserContext, Page, Worker } from '@playwright/test';
import { expect, PROD_URL, test } from '../support/app.ts';

test.use({ baseURL: PROD_URL });

interface Saved {
  id: string;
  title: string;
  body: string;
  titleProbable: string;
  bodyProbable: string;
  url: string;
}

const A: Saved = {
  id: 'alertaA',
  title: 'O 205 chegou em Rua Comandante Costa, 600',
  body: 'Linha 205 para Centro.',
  titleProbable: 'Linha provável: o 205 chegou em Rua Comandante Costa, 600',
  bodyProbable: 'Linha 205 para Centro.',
  url: './?ponto=5026',
};
const B: Saved = {
  ...A,
  id: 'alertaB',
  title: 'O 306 chegou em Rua Comandante Costa, 600',
  url: './?ponto=1',
};

async function controlled(page: Page, context: BrowserContext): Promise<Worker> {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const worker = context.serviceWorkers().find((w) => w.url().endsWith('sw.js'));
  if (!worker) throw new Error('no service worker');
  // Headless Chromium refuses a worker's notifications whatever the page was granted, so the worker's
  // calls to the system are recorded instead: what it asks the phone to show is what the rider reads.
  await worker.evaluate(() => {
    const w = self as unknown as { __shown: unknown[] };
    w.__shown = [];
    self.registration.showNotification = (title, o) => {
      const { body, tag, icon, badge, data } = o as NotificationOptions & { badge?: string };
      w.__shown.push({ title, body, tag, url: (data as { url: string }).url, icon, badge });
      return Promise.resolve();
    };
  });
  return worker;
}

/** The app's logo and its bus badge, on every notification (captain, 2026-12-10). */
const ART = {
  icon: 'icons/icon-192-1d342980.png',
  badge: expect.stringMatching(/^icons\/badge-96-[0-9a-f]{8}\.png$/) as string,
};

async function save(page: Page, list: Saved[]): Promise<void> {
  await page.evaluate(async (list) => {
    await (await caches.open('parada-avisos')).put('/__avisos', new Response(JSON.stringify(list)));
  }, list);
}

/** The server's answer to "which of these fired"; a status says it did not answer. */
async function serverSays(
  context: BrowserContext,
  answer: { id: string; provavel?: boolean }[] | number,
): Promise<void> {
  await context.route(/\/api\/aviso\?ids=/, (route) =>
    typeof answer === 'number'
      ? route.fulfill({ status: answer, body: '' })
      : route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ disparados: answer }),
        }),
  );
}

async function push(worker: Worker): Promise<void> {
  await worker.evaluate(() => {
    self.dispatchEvent(new PushEvent('push'));
  });
}

const shown = (worker: Worker) =>
  worker.evaluate(() => (self as unknown as { __shown: unknown[] }).__shown);

test('a push shows the saved text of the alert the server says fired, and only that one', async ({
  page,
  context,
}) => {
  const worker = await controlled(page, context);
  await save(page, [A, B]);
  await serverSays(context, [{ id: 'alertaB' }]);
  await push(worker);
  await expect
    .poll(() => shown(worker))
    .toEqual([{ title: B.title, body: B.body, tag: 'alertaB', url: './?ponto=1', ...ART }]);
  // The shown alert is forgotten, the other still waits for its bus. The worker writes the list after
  // the notification is up, so the list is waited for and not read once.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const hit = await (await caches.open('parada-avisos')).match('/__avisos');
        return hit ? ((await hit.json()) as { id: string }[]).map((a) => a.id) : [];
      }),
    )
    .toEqual(['alertaA']);
});

test('a push for a bus whose line was only inferred shows "Linha provável"', async ({
  page,
  context,
}) => {
  const worker = await controlled(page, context);
  await save(page, [A]);
  await serverSays(context, [{ id: 'alertaA', provavel: true }]);
  await push(worker);
  await expect
    .poll(() => shown(worker))
    .toEqual([
      {
        title: A.titleProbable,
        body: A.bodyProbable,
        tag: 'alertaA',
        url: './?ponto=5026',
        ...ART,
      },
    ]);
});

test('regression: the badge a notification names is a 96 px PNG the app serves', async ({
  page,
  context,
}) => {
  const worker = await controlled(page, context);
  await serverSays(context, 503);
  await push(worker);
  await expect.poll(async () => (await shown(worker)).length).toBe(1);
  const badge = ((await shown(worker)) as { badge: string }[])[0]!.badge;
  const res = await page.request.get(`/${badge}`);
  expect(res.headers()['content-type']).toBe('image/png');
  const png = await res.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([96, 96]);
});

test('regression: a push the server cannot explain still shows a notification', async ({
  page,
  context,
}) => {
  const worker = await controlled(page, context);
  // With an alert saved, the phone still cannot say it was that one, or that the line was reported.
  await save(page, [A]);
  await serverSays(context, 503);
  await push(worker);
  await expect
    .poll(() => shown(worker))
    .toEqual([
      {
        title: 'Parada',
        body: 'Um aviso seu pode ter chegado. Abra o Parada para ver os ônibus.',
        tag: 'parada-aviso-geral',
        url: './',
        ...ART,
      },
    ]);
});
