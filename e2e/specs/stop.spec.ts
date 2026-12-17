/**
 * Track 1C, as a rider (docs/design/r4/LACUNAS-PONTOOS.md, §4 scenario 6 and the honesty cases of
 * scenario 3): a stop lists one row per line and direction with the next buses after it, "+1 h"
 * shifts only the timetable, "Me avise" sets and cancels an alert, which fires when a bus of the line
 * gets to the stop, worded "linha provável" when the line was inferred; offline, nothing claims "ao vivo"; at rest, a bus
 * shows its next stop with its trust and the stop it passed.
 */
import type { Page } from '@playwright/test';
import {
  expect,
  isPhone,
  openApp,
  panel,
  sheetHandle,
  test,
  expandSheet,
  toldWhenTheBusArrives,
} from '../support/app.ts';

/** The fallback path the owner chose: no notification permission, so vibration and a screen notice. */
async function denyNotifications(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (typeof Notification === 'undefined') return;
    Object.defineProperty(Notification, 'permission', { get: () => 'denied' });
    Notification.requestPermission = () => Promise.resolve('denied');
  });
}

const liveRows = (page: Page) =>
  panel(page)
    .locator('section[aria-labelledby="h-arr"]')
    .getByRole('link', { name: /Seguir no mapa\.$/ });
const plannedRows = (page: Page) =>
  panel(page)
    .locator('section[aria-labelledby="h-plan"]')
    .getByRole('link', { name: /programado para/ });
const notice = (page: Page) => page.locator('.notice-told');

/** Opens the bus, then its next stop from the resting block. */
async function stopAheadOf(page: Page, vehicle: string, frota: number): Promise<void> {
  await openApp(page, `veiculo=${vehicle}&frota=${frota}`);
  const next = panel(page).getByRole('link', { name: /^Próximo ponto: / });
  await next.click();
  await expect(page).toHaveURL(/[?&]ponto=\d+/);
}

test('a stop lists one row per line and direction, with the buses after the soonest', async ({
  page,
}) => {
  await openApp(page, 'ponto=5026&frota=120');
  await expect(liveRows(page).first()).toBeVisible();
  const labels = await liveRows(page).evaluateAll((els) =>
    els.map((e) => e.getAttribute('aria-label') ?? ''),
  );
  // One row per (line, direction, reported or inferred): the line and headsign never repeat.
  const keys = labels.map((l) =>
    /^(Linha provável|Linha) (\S+) para ([^,]+),/.exec(l)!.slice(1).join('|'),
  );
  expect(new Set(keys).size).toBe(keys.length);
  expect(labels.some((l) => l.includes('; depois '))).toBe(true);
  // The header counts the buses on the way, an inferred line apart, and the lines.
  await expect(panel(page).locator('.stop-summary')).toHaveText(
    /^Ponto\s5026\s·, \d+ a caminho\s·, (\d+ com linha provável\s·, )?2\slinhas$/,
  );
});

test('"+1 h" shifts only the timetable and is kept in the URL', async ({ page }) => {
  await openApp(page, 'ponto=5026&frota=120');
  await expect(liveRows(page).first()).toBeVisible();
  const live = await liveRows(page).count();
  const later = panel(page).getByRole('navigation', { name: 'Mais tarde' });
  await expect(later.getByRole('link', { name: 'Agora' })).toHaveAttribute('aria-current', 'true');
  await later.getByRole('link', { name: 'Daqui a 1 hora' }).click();
  await expect(page).toHaveURL(/[?&]a_partir=\d\d(%3A|:)\d\d/);
  await expect(later.getByRole('link', { name: 'Daqui a 1 hora' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(panel(page).getByText(/^Horários programados a partir das \d\d:\d\d/)).toBeVisible();
  await expect(plannedRows(page).first()).toBeVisible();
  // The live rows are still now's: a live bus is never projected an hour ahead.
  expect(await liveRows(page).count()).toBe(live);
  await later.getByRole('link', { name: 'Agora' }).click();
  await expect(page).not.toHaveURL(/a_partir=/);
});

test('an alert shows its row and cancels', async ({ page }) => {
  await denyNotifications(page);
  await openApp(page, 'ponto=5026&frota=120');
  await panel(page).getByRole('button', { name: 'Me avise' }).click();
  await expect(
    panel(page).getByText(/^As notificações do Parada estão bloqueadas neste aparelho\./),
  ).toBeVisible();
  const line = panel(page).getByRole('radio', { name: /^205 para Várzea Grande/ });
  await line.check();
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  const alerts = panel(page).getByRole('list', { name: 'Avisos neste ponto' });
  await expect(alerts).toContainText(/Aviso: 205 para Várzea Grande, quando chegar aqui/);
  await alerts.getByRole('button', { name: /^Cancelar aviso da linha 205/ }).click();
  await expect(alerts).toHaveCount(0);
});

test('an alert fires when a bus whose line was reported gets to the stop', async ({ page }) => {
  test.slow();
  await page.clock.install();
  await denyNotifications(page);
  // The only bus on the road, and the second stop ahead of it: the alert is set while it is still
  // short of the stop. A farther stop takes more fake time than the wait allows on a loaded machine.
  await openApp(page, 'veiculo=v1000&frota=1');
  await expandSheet(page);
  await panel(page).locator('section[aria-labelledby="h-next"]').getByRole('link').nth(1).click();
  await expect(page).toHaveURL(/[?&]ponto=\d+/);
  await panel(page).getByRole('button', { name: 'Me avise' }).click();
  await panel(page)
    .getByRole('radio', { name: /^101 para .* Ida$/ })
    .check();
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  const row = panel(page).getByRole('list', { name: 'Avisos neste ponto' });
  await page.clock.runFor(5_000);
  await expect(row).not.toContainText('Avisado');
  await expect(page.getByText(/O 101 chegou em/)).toHaveCount(0);
  // No permission: the screen notice (and vibration) carry it.
  await toldWhenTheBusArrives(page, notice(page), /O 101 chegou em .+ Linha 101 para /);
  await expect(row).toContainText(/Avisado às \d\d:\d\d/);
});

test('an alert set at a stop fires while the rider is on another tab', async ({ page }) => {
  test.slow();
  await page.clock.install();
  await denyNotifications(page);
  await stopAheadOf(page, 'v1000', 40);
  const stopId = new URL(page.url()).searchParams.get('ponto')!;
  await panel(page).getByRole('button', { name: 'Me avise' }).click();
  const trajetoId = await panel(page)
    .getByRole('radio', { name: /^101 para .* Ida$/ })
    .inputValue();
  // The alert as the form stores it, then a fresh load on Ajustes: the rider is elsewhere in the
  // app (and the session's alert survived the reload).
  await page.evaluate(
    ([stop, trajeto]) =>
      localStorage.setItem(
        'parada:avisos',
        JSON.stringify([
          {
            id: `fake${stop}${trajeto}`.replace(/\W/g, ''),
            stopId: stop,
            lineId: trajeto.replace(/-[IV]$/, ''), // fake trajeto ids are <line>-I, <line>-V
            trajetoId: trajeto,
            trigger: 'chegada',
            createdAt: Date.now(),
          },
        ]),
      ),
    [stopId, trajetoId] as const,
  );
  await openApp(page, 'aba=ajustes&frota=40');
  await expect(page).toHaveURL(/aba=ajustes/);
  await toldWhenTheBusArrives(page, notice(page), /O 101 chegou em /);
  // Fetched for the alert, never drawn: Ajustes shows no bus on the map.
  await expect(page.locator('.maplibregl-map')).toHaveAttribute('data-onibus', '0');
});

test('regression: an alert on an inferred line fires worded "linha provável"', async ({ page }) => {
  test.slow();
  await page.clock.install();
  await denyNotifications(page);
  // With 16 buses, the only bus with a line on 306's Volta is v1015, whose line the engine infers.
  await stopAheadOf(page, 'v1015', 16);
  const row = liveRows(page).filter({ hasText: 'linha provável' }).first();
  await expect(row).toHaveAttribute('aria-label', /^Linha provável 306 para /);
  await expect(panel(page).locator('.stop-summary')).toContainText(/\d+ com linha provável/);
  await panel(page).getByRole('button', { name: 'Me avise' }).click();
  await panel(page)
    .getByRole('radio', { name: /^306 para .* Volta$/ })
    .check();
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  // The only bus coming has an inferred line: the alert fires when it gets here, and says so.
  await toldWhenTheBusArrives(page, notice(page), /^Linha provável: o 306 chegou em /);
  await expect(panel(page).getByRole('list', { name: 'Avisos neste ponto' })).toContainText(
    /Avisado às \d\d:\d\d/,
  );
});

test('offline, the stop and the bus never say "ao vivo"', async ({ page, context }) => {
  await openApp(page, 'ponto=5026&frota=120');
  await expect(liveRows(page).first()).toBeVisible();
  await expect(panel(page).locator('.tag-live')).toHaveText('ao vivo');
  await context.setOffline(true);
  await expect(panel(page).locator('.tag-offline')).toHaveText('sem conexão');
  await expect(panel(page).locator('.tag-live')).toHaveCount(0);
  await expect(panel(page).locator('.stop-summary')).toContainText('na última atualização');
  await context.setOffline(false);

  // A bus opened while online, then the connection drops: the card names the cause, not "ao vivo".
  await liveRows(page).first().click();
  const bus = panel(page).getByRole('region', { name: 'Este ônibus' });
  await expect(bus.locator('.live-dot')).toHaveCount(1);
  await context.setOffline(true);
  await expect(bus.getByRole('heading', { level: 2 })).toContainText(
    'sem conexão: posição da última atualização',
  );
  await expect(bus.locator('.live-dot')).toHaveCount(0);
});

test('at rest, a bus shows its direction, next stop with its trust and the stop it passed', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the resting height exists on phones only');
  await openApp(page, 'veiculo=v1000');
  const rest = panel(page).getByRole('region', { name: 'Este ônibus' });
  await expect(rest.getByRole('heading', { level: 2 })).toHaveText(
    /^Linha \S+ · .+ (Ida|Volta) para /,
  );
  const handle = sheetHandle(page);
  for (let i = 0; i < 3 && !(await handle.getAttribute('aria-label'))?.includes('recolhido'); i++) {
    await handle.focus();
    await page.keyboard.press('ArrowDown');
  }
  await expect(handle).toHaveAttribute('aria-label', /recolhido/);
  await expect(
    rest.getByRole('link', {
      name: /^Próximo ponto: .*, previsão (confiável|aproximada|incerta)\./,
    }),
  ).toBeVisible();
  await expect(rest).toContainText(/Passou por .+/);
  // Everything down to speed, route and interval is above the tab bar at rest.
  const box = await rest.locator('[data-peek-end]').boundingBox();
  const nav = await page.getByRole('navigation', { name: 'Navegação principal' }).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(nav!.y + 0.5);
});

test('regression: the arrivals come before "Como chegar aqui" and "Me avise", and a stop opens with its first arrival visible', async ({
  page,
}) => {
  test.slow(); // up to four screens, each a fresh load
  const sizes = isPhone(page)
    ? ([
        [320, 568],
        [360, 640],
        [360, 800],
        [390, 844],
      ] as const)
    : ([[1280, 800]] as const);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await openApp(page, 'ponto=5026&frota=450');
    const first = liveRows(page).first();
    await expect(first).toBeInViewport();
    // Whole above the panel's visible foot, once the sheet settles at its opening height.
    await expect
      .poll(
        () =>
          first.evaluate(
            (row) =>
              document.getElementById('painel')!.getBoundingClientRect().bottom -
              row.getBoundingClientRect().bottom,
          ),
        { message: `${width}×${height}: room under the first arrival` },
      )
      .toBeGreaterThanOrEqual(-0.5);
    if (isPhone(page)) await expect(sheetHandle(page)).toHaveAttribute('aria-label', /pela metade/);
    for (const action of [
      panel(page).getByRole('link', { name: 'Como chegar aqui' }),
      panel(page).getByRole('button', { name: 'Me avise' }),
    ]) {
      const order = await action.evaluate((el) => {
        const row = document.querySelector('section[aria-labelledby="h-arr"] a.arrival')!;
        return {
          follows: !!(row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
          gap: el.getBoundingClientRect().top - row.getBoundingClientRect().bottom,
        };
      });
      expect(order.follows).toBe(true);
      expect(order.gap).toBeGreaterThanOrEqual(0);
    }
  }
});

test('with permission and a Notification constructor that throws (phones), the alert is shown by the service worker and opens the stop', async ({
  page,
}) => {
  test.slow();
  await page.clock.install();
  await page.addInitScript(() => {
    const w = window as unknown as {
      shown: { title: string; data: { url: string }; icon: string; badge: string }[];
    };
    w.shown = [];
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    window.Notification = Object.assign(
      function () {
        throw new TypeError("Failed to construct 'Notification': Illegal constructor");
      } as unknown as typeof Notification,
      { permission: 'granted', requestPermission: () => Promise.resolve('granted') },
    );
    const fake = {
      showNotification: (title: string, o: NotificationOptions & { badge: string }) => {
        const data = o.data as { url: string };
        w.shown.push({ title, data, icon: o.icon!, badge: o.badge });
        return Promise.resolve();
      },
    };
    // Only `ready` is faked; the real container stays for the app's own update watch.
    Object.defineProperty(ServiceWorkerContainer.prototype, 'ready', {
      get: () => Promise.resolve(fake),
      configurable: true,
    });
  });
  await stopAheadOf(page, 'v1000', 40);
  const stopId = new URL(page.url()).searchParams.get('ponto')!;
  await panel(page).getByRole('button', { name: 'Me avise' }).click();
  await panel(page)
    .getByRole('radio', { name: /^101 para .* Ida$/ })
    .check();
  await panel(page).getByRole('button', { name: 'Ativar aviso' }).click();
  await expect(async () => {
    await page.clock.runFor(10_000);
    expect(
      await page.evaluate(() => (window as unknown as { shown: unknown[] }).shown.length),
    ).toBe(1);
  }).toPass({ timeout: 0, intervals: [50] });
  const shown = await page.evaluate(
    () =>
      (
        window as unknown as {
          shown: { title: string; data: { url: string }; icon: string; badge: string }[];
        }
      ).shown[0]!,
  );
  expect(shown.title).toMatch(/^O 101 chegou em /);
  // Every notification carries the app's logo and the bus badge (owner, 2026-12-10).
  expect(shown.icon).toBe('icons/icon-192-1d342980.png');
  expect(shown.badge).toMatch(/^icons\/badge-96-[0-9a-f]{8}\.png$/);
  expect(shown.data.url).toContain(`ponto=${stopId}`);
  await expect(notice(page)).toHaveCount(0);
});

test('a line with a live bus on the way also says the timetable hour after it', async ({
  page,
}) => {
  // The hour after the live bus, never in place of it.
  await openApp(page, 'ponto=5026&frota=120');
  // A line the feed reported: an inferred one gets no hour.
  const row = liveRows(page)
    .and(page.getByRole('link', { name: /^Linha (?!provável)/ }))
    .first();
  await expect(row).toHaveAttribute(
    'aria-label',
    /; depois, programado para (cerca de )?\d\d:\d\d( de amanhã)?\. Seguir no mapa\.$/,
  );
  await expect(row.locator('.planned')).toContainText(/\d\d:\d\d.*programado/);
  await expect(row.locator(':scope > .eta')).toHaveCount(1);
});
