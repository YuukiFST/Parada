/**
 * "Me avise" with the app closed (docs/avisos.md, ROTEIRO A3 and A5), as a rider sees it at a stop: what the
 * form says for each kind of phone, what it sends the server, and "Testar aviso". The phone's push is
 * a stand-in (a service worker registration that hands out a fake subscription) and the server is a
 * route, so the journeys run on the fake network; the real worker and server are covered by
 * specs/aviso-push.spec.ts and scripts/aviso/local.ts.
 */
import type { Page, Request } from '@playwright/test';
import { haversineM } from '../../src/core/geo.ts';
import { buildFakeNetwork } from '../../src/dev/fakes.ts';
import { expect, openApp, panel, test, toldWhenTheBusArrives } from '../support/app.ts';

/** 65 bytes, as base64url: the shape of a VAPID public key. */
const KEY = Buffer.from(Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : i * 3))).toString(
  'base64url',
);
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/e2e-device';

interface Phone {
  ua?: string;
  installed?: boolean;
  permission?: NotificationPermission;
  noPush?: boolean;
}

/** A phone for the page: its user agent, permission and push support, before any script of the app runs. */
async function phone(page: Page, p: Phone = {}): Promise<void> {
  await page.addInitScript(
    ({ p, endpoint }) => {
      const w = window as unknown as Record<string, unknown>;
      if (p.ua) Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => p.ua });
      if (p.ua) Object.defineProperty(navigator, 'standalone', { value: !!p.installed });
      let permission: NotificationPermission = p.permission ?? 'granted';
      Object.defineProperty(Notification, 'permission', { get: () => permission });
      Notification.requestPermission = () => Promise.resolve(permission);
      if (p.noPush) delete (window as { PushManager?: unknown }).PushManager;
      const listeners: ((e: unknown) => void)[] = [];
      let sub: { endpoint: string; options: { applicationServerKey: ArrayBuffer } } | null = null;
      w.subscribeCalls = [];
      const registration = {
        pushManager: {
          getSubscription: () => Promise.resolve(sub),
          subscribe: (o: { userVisibleOnly: boolean; applicationServerKey: ArrayBuffer }) => {
            (w.subscribeCalls as unknown[]).push({
              userVisibleOnly: o.userVisibleOnly,
              key: [...new Uint8Array(o.applicationServerKey)],
            });
            sub = { endpoint, options: { applicationServerKey: o.applicationServerKey } };
            return Promise.resolve(sub);
          },
        },
      };
      Object.defineProperty(navigator, 'serviceWorker', {
        value: {
          ready: Promise.resolve(registration),
          addEventListener: (_: string, fn: (e: unknown) => void) => listeners.push(fn),
          controller: null,
        },
      });
      w.fromWorker = (data: unknown) => listeners.forEach((fn) => fn({ data }));
      w.setPermission = (v: NotificationPermission) => (permission = v);
    },
    { p, endpoint: ENDPOINT },
  );
}

interface Server {
  posts: { url: string; body: Record<string, unknown> }[];
  deletes: string[];
}

/** The server under /api/aviso: up (with its key) or down; each call is recorded. */
async function server(
  page: Page,
  opts: { up?: boolean; status?: Partial<Record<string, number>> } = {},
): Promise<Server> {
  const seen: Server = { posts: [], deletes: [] };
  const json = (status: number, body: unknown) => ({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route(/\/api\/aviso(\/teste)?(\?.*)?$/, async (route) => {
    const req: Request = route.request();
    const url = new URL(req.url());
    if (req.method() === 'GET' && !url.searchParams.has('ids'))
      return route.fulfill(
        json(200, { disponivel: opts.up !== false, chave: opts.up === false ? null : KEY }),
      );
    if (req.method() === 'GET') return route.fulfill(json(200, { disparados: [] }));
    if (req.method() === 'DELETE') {
      seen.deletes.push(url.searchParams.get('id') ?? '');
      return route.fulfill(json(200, { ok: true }));
    }
    seen.posts.push({ url: url.pathname, body: req.postDataJSON() as Record<string, unknown> });
    const status = opts.status?.[url.pathname] ?? 200;
    return route.fulfill(json(status, status === 200 ? { ok: true } : { erro: 'x' }));
  });
  return seen;
}

async function openForm(page: Page, query = 'ponto=5026&frota=120'): Promise<void> {
  await openApp(page, query);
  await panel(page).getByRole('button', { name: 'Me avise' }).click();
  await panel(page)
    .getByRole('radio', { name: /^205 para Centro/ })
    .check();
}

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const OLD_IPHONE = IPHONE.replace('17_4', '15_8');

const STATES: {
  name: string;
  phone: Phone;
  up?: boolean;
  text: RegExp;
  testButton: boolean;
}[] = [
  {
    name: 'a phone that can',
    phone: {},
    text: /^Toca quando o ônibus chega neste ponto, mesmo com o Parada fechado e a tela bloqueada, por até 2 horas\./,
    testButton: true,
  },
  {
    name: 'an iPhone not on the Home Screen',
    phone: { ua: IPHONE, installed: false },
    text: /^No iPhone, o aviso com o Parada fechado só chega com o Parada na Tela de Início/,
    testButton: false,
  },
  {
    name: 'an iPhone before iOS 16.4',
    phone: { ua: OLD_IPHONE, installed: true },
    text: /^Este iPhone usa um iOS anterior ao 16\.4/,
    testButton: false,
  },
  {
    name: 'a browser without push',
    phone: { noPush: true },
    text: /^Este navegador não recebe aviso com o Parada fechado\./,
    testButton: false,
  },
  {
    name: 'a refused permission',
    phone: { permission: 'denied' },
    text: /^As notificações do Parada estão bloqueadas neste aparelho\./,
    testButton: false,
  },
  {
    name: 'a server that is down',
    phone: {},
    up: false,
    text: /^O aviso com o Parada fechado não está disponível agora\./,
    testButton: false,
  },
];

for (const s of STATES) {
  test(`the form tells ${s.name} what the alert does (ROTEIRO A5)`, async ({ page }) => {
    await phone(page, s.phone);
    await server(page, { up: s.up });
    await openForm(page);
    await expect(panel(page).locator('.hint[data-support]')).toHaveText(s.text);
    await expect(panel(page).getByRole('button', { name: 'Testar aviso' })).toHaveCount(
      s.testButton ? 1 : 0,
    );
  });
}

/** Stop 5026 of the fake network (src/dev/fakes.ts), as its page shows it on the map. */
const STOP_5026 = '5026';

/** The point `distM` along a flat `[lng, lat, …]` stretch. */
function pointAt(trecho: number[], distM: number): { lat: number; lng: number } {
  let left = distM;
  for (let i = 2; i < trecho.length; i += 2) {
    const [lng0, lat0, lng1, lat1] = [trecho[i - 2]!, trecho[i - 1]!, trecho[i]!, trecho[i + 1]!];
    const m = haversineM(lat0, lng0, lat1, lng1);
    if (left <= m || i === trecho.length - 2) {
      const u = m === 0 ? 0 : left / m;
      return { lat: lat0 + u * (lat1 - lat0), lng: lng0 + u * (lng1 - lng0) };
    }
    left -= m;
  }
  throw new Error('empty stretch');
}

test('regression: an alert set at a stop sends a fence aimed just before that stop, not at an earlier one', async ({
  page,
}) => {
  await phone(page);
  const srv = await server(page);
  await openForm(page, `ponto=${STOP_5026}&frota=120`);
  // The form is a line and a button: no minutes to pick and no earlier stop (owner, 2026-12-10).
  await expect(panel(page).getByRole('radio', { name: /min|Por ponto/ })).toHaveCount(0);
  await expect(panel(page).getByRole('combobox')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();

  await expect(
    panel(page).getByText(/Vale por 2 horas, mesmo com o Parada fechado\./),
  ).toBeVisible();
  const alerts = panel(page).getByRole('list', { name: 'Avisos neste ponto' });
  await expect(alerts).toContainText(/Aviso: 205 para Centro, quando chegar aqui/);
  await expect(alerts).toContainText(/Vale até \d\d:\d\d, mesmo com o Parada fechado/);

  // The phone subscribed with the server's key, and the server got a fence, never a stop or a name.
  const subscribed = await page.evaluate(
    () => (window as unknown as { subscribeCalls: { key: number[] }[] }).subscribeCalls,
  );
  expect(subscribed).toHaveLength(1);
  expect(Buffer.from(subscribed[0]!.key).toString('base64url')).toBe(KEY);
  expect(srv.posts).toHaveLength(1);
  const body = srv.posts[0]!.body as {
    id: string;
    endpoint: string;
    cerca: { linha: string; trecho: number[]; alvoM: number; ateParadaM: number; d: number };
  };
  expect(Object.keys(body).sort()).toEqual(['cerca', 'endpoint', 'id']);
  expect(body.id).toMatch(/^[A-Za-z0-9]{8,64}$/);
  expect(body.endpoint).toBe('https://fcm.googleapis.com/fcm/send/e2e-device');
  expect(body.cerca.linha).toBeTruthy();
  expect([0, 1]).toContain(body.cerca.d);
  expect(body.cerca.trecho.length).toBeGreaterThanOrEqual(4);
  expect(body.cerca.trecho.length).toBeLessThanOrEqual(40);
  // 45 s of the feed's delay at 18 km/h before the stop, and that far on is the stop itself.
  expect(body.cerca.ateParadaM).toBe(225);
  const aimed = pointAt(body.cerca.trecho, body.cerca.alvoM + body.cerca.ateParadaM);
  const stop = buildFakeNetwork().stopById.get(STOP_5026)!;
  expect(haversineM(aimed.lat, aimed.lng, stop.lat, stop.lng)).toBeLessThan(150);

  // What the lock screen will show was saved for the service worker, under the same id.
  const saved = await page.evaluate(async () => {
    const hit = await (await caches.open('parada-avisos')).match('/__avisos');
    return hit ? ((await hit.json()) as { id: string; title: string; body: string }[]) : [];
  });
  expect(saved).toHaveLength(1);
  expect(saved[0]!.id).toBe(body.id);
  expect(saved[0]!.title).toBe('O 205 chegou em Rua Comandante Costa, 600');
  expect(saved[0]!.body).toBe('Linha 205 para Centro.');

  // Kept on the device: a reload (Parada closed and opened again) still shows it.
  await page.reload();
  await expect(panel(page).getByRole('list', { name: 'Avisos neste ponto' })).toContainText(
    /Vale até \d\d:\d\d/,
  );

  await panel(page)
    .getByRole('list', { name: 'Avisos neste ponto' })
    .getByRole('button', { name: /^Cancelar aviso da linha 205/ })
    .click();
  await expect.poll(() => srv.deletes).toEqual([body.id]);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const hit = await (await caches.open('parada-avisos')).match('/__avisos');
        return hit ? ((await hit.json()) as unknown[]).length : -1;
      }),
    )
    .toBe(0);
});

test('regression: an alert saved in minutes or at an earlier stop is cancelled, on the server too', async ({
  page,
}) => {
  await phone(page);
  const srv = await server(page);
  await page.addInitScript(() => {
    const old = { stopId: '5026', lineId: '9101', trajetoId: '9101-I', createdAt: Date.now() };
    localStorage.setItem(
      'parada:avisos',
      JSON.stringify([
        { ...old, id: 'antigominutos', trigger: 'minutos', leadMin: 5, server: true },
        { ...old, id: 'antigoponto', trigger: 'ponto', triggerStopId: '5020', leadMin: 5 },
      ]),
    );
  });
  await openApp(page, 'ponto=5026&frota=120');
  await expect.poll(() => srv.deletes).toEqual(['antigominutos']);
  await expect(panel(page).getByRole('list', { name: 'Avisos neste ponto' })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('parada:avisos'))).toBe('[]');
  await expect(page.getByText('Aviso cancelado')).toBeVisible();
});

test('regression: a server that refuses leaves the alert working with Parada open, and says so', async ({
  page,
}) => {
  test.slow();
  await page.clock.install();
  await phone(page);
  await server(page, { status: { '/api/aviso': 503 } });
  await openForm(page);
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  await expect(
    panel(page).getByText(/Com o Parada fechado ele não chega agora; com o Parada aberto, sim\./),
  ).toBeVisible();
  await toldWhenTheBusArrives(
    page,
    panel(page).getByRole('list', { name: 'Avisos neste ponto' }),
    /Avisado às \d\d:\d\d/,
  );
});

test('regression: an alert the server did not take says so in its row, and is registered again on its own', async ({
  page,
}) => {
  await page.clock.install();
  await phone(page);
  const status: Partial<Record<string, number>> = { '/api/aviso': 500 };
  const srv = await server(page, { status });
  await openForm(page);
  // Time stops before the alert is set: the automatic try runs only when the test says so.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  const alerts = panel(page).getByRole('list', { name: 'Avisos neste ponto' });
  // Never the quiet "Só com o Parada aberto" of before: the reason, in the warning colour, and a way out.
  await expect(alerts).toContainText(
    /O registro no servidor falhou\. Só com o Parada aberto, até \d\d:\d\d/,
  );
  await expect(alerts.locator('.warn-text')).toContainText('Só com o Parada aberto');
  await expect(alerts.getByRole('button', { name: /^Tentar de novo registrar/ })).toBeVisible();
  status['/api/aviso'] = 200;
  await page.clock.fastForward(4_000);
  await expect(alerts).toContainText(/Vale até \d\d:\d\d, mesmo com o Parada fechado/);
  await expect(alerts.getByRole('button', { name: /^Tentar de novo registrar/ })).toHaveCount(0);
  const posts = srv.posts.filter((p) => p.url === '/api/aviso');
  expect(posts).toHaveLength(2);
  expect(posts[1]!.body.id).toBe(posts[0]!.body.id);
});

test('regression: "Tentar de novo" registers an alert the server did not take', async ({
  page,
}) => {
  await page.clock.install();
  await phone(page);
  const status: Partial<Record<string, number>> = { '/api/aviso': 500 };
  await server(page, { status });
  await openForm(page);
  // Time stops before the alert is set: the automatic try runs only when the test says so.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  const alerts = panel(page).getByRole('list', { name: 'Avisos neste ponto' });
  const retry = alerts.getByRole('button', { name: /^Tentar de novo registrar/ });
  await expect(retry).toBeVisible();
  status['/api/aviso'] = 200;
  await retry.click();
  await expect(alerts).toContainText(/Vale até \d\d:\d\d, mesmo com o Parada fechado/);
});

test('regression: an alert set while the server does not answer is registered when it is back', async ({
  page,
}) => {
  await page.clock.install();
  await phone(page);
  const opts = { up: false };
  const srv = await server(page, opts);
  await openForm(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  const alerts = panel(page).getByRole('list', { name: 'Avisos neste ponto' });
  const down = alerts.getByText(/Servidor de avisos fora do ar\. Só com o Parada aberto/);
  await expect(down).toBeVisible();
  // The first new try fails too; the round goes on to the second.
  const asked = page.waitForResponse((r) => r.url().endsWith('/api/aviso'));
  await page.clock.fastForward(3_500);
  await asked;
  await expect(down).toBeVisible();
  opts.up = true;
  await page.clock.fastForward(11_000);
  await expect(alerts).toContainText(/Vale até \d\d:\d\d, mesmo com o Parada fechado/);
  expect(srv.posts).toHaveLength(1);
});

test('"Testar aviso" asks the server for a push and says when it arrived', async ({ page }) => {
  await phone(page);
  const srv = await server(page);
  await openForm(page);
  await panel(page).getByRole('button', { name: 'Testar aviso' }).click();
  await expect(panel(page).getByRole('status').filter({ hasText: 'Enviado.' })).toBeVisible();
  const test = srv.posts.find((p) => p.url === '/api/aviso/teste')!;
  expect(test.body.endpoint).toBe(ENDPOINT);
  const id = test.body.id as string;
  expect(id).toMatch(/^t[A-Za-z0-9]+$/);
  // The service worker shows the notification and tells the page which alert it was.
  await page.evaluate(
    (id) =>
      (window as never as { fromWorker(d: unknown): void }).fromWorker({
        type: 'aviso-mostrado',
        ids: [id],
      }),
    id,
  );
  await expect(panel(page).getByRole('status').filter({ hasText: 'O aviso chegou' })).toBeVisible();
});

test('"Testar aviso" says when nothing arrives', async ({ page }) => {
  await page.clock.install();
  await phone(page);
  await server(page);
  await openForm(page);
  await panel(page).getByRole('button', { name: 'Testar aviso' }).click();
  await expect(panel(page).getByRole('status').filter({ hasText: 'Enviado.' })).toBeVisible();
  await page.clock.fastForward(21_000);
  await expect(
    panel(page).getByRole('status').filter({ hasText: 'Nada chegou em 20 segundos.' }),
  ).toBeVisible();
});

test('"Testar aviso" says to wait when the server answers too fast', async ({ page }) => {
  await phone(page);
  await server(page, { status: { '/api/aviso/teste': 429 } });
  await openForm(page);
  await panel(page).getByRole('button', { name: 'Testar aviso' }).click();
  await expect(
    panel(page).getByRole('status').filter({ hasText: 'Espere um instante' }),
  ).toBeVisible();
});
