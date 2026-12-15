/**
 * The line view as a rider uses it (track 1B, docs/design/r4/LACUNAS-PONTOOS.md 3.a): the map keeps
 * the screen, the line's one-row card sits over it, the sheet at rest holds the live facts and the
 * Ida/Volta selector, and the timetable is one tap away. Runs on `?fake=1` (src/dev/fakes.ts): line 306's Volta carries the
 * buses whose line the engine infers, line 620 has no bus, only a timetable with no Sunday trips.
 */
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { displayText } from '../../src/core/text.ts';
import {
  expandSheet,
  expect,
  expectNamedControls,
  heading,
  isPhone,
  networkReady,
  openApp,
  panel,
  PROD_URL,
  search,
  sheetHandle,
  test,
} from '../support/app.ts';
import { vehiclesBody } from '../support/network.ts';

/** formatBusCount joins number and noun with a non-breaking space. */
const NB = String.fromCharCode(160);
/** The line's card: over the map on phones, at the top of the side panel on desktop. */
const card = (page: Page): Locator => page.locator('.map-card');
/** Live count, trip time and length of the selected direction, at the top of the sheet. */
const facts = (page: Page): Locator => page.locator('.line-facts');
const directions = (page: Page): Locator =>
  panel(page).getByRole('group', { name: 'Sentido' }).getByRole('button');

/** Linhas → type the number → open the line; waits for its card. */
async function openLine(page: Page, numero: string): Promise<void> {
  const list = await search(page, numero);
  await list
    .getByRole('link')
    .filter({ hasText: new RegExp(`^${numero}`) })
    .first()
    .click();
  await expect(card(page).locator('.badge')).toHaveText(numero);
}

async function toSnap(page: Page, word: 'recolhido' | 'pela metade'): Promise<void> {
  const g = sheetHandle(page);
  for (let i = 0; i < 3 && !(await g.getAttribute('aria-label'))?.includes(word); i++) {
    await g.focus();
    await page.keyboard.press(word === 'recolhido' ? 'ArrowDown' : 'ArrowUp');
  }
  await expect(g).toHaveAttribute('aria-label', new RegExp(word));
  await g.blur();
}

/** Waits until the sheet stops moving (snap transition, re-measured peek). */
async function settled(page: Page): Promise<void> {
  let last = '';
  for (let i = 0; i < 30; i++) {
    const now = await page
      .locator('.panel.sheet')
      .evaluate((e) => `${getComputedStyle(e).transform}|${e.getBoundingClientRect().top}`);
    if (now === last) return;
    last = now;
    await page.waitForTimeout(150);
  }
}

/** What the sheet shows above the navigation bar: its top and every visible text or control. */
function visibleSheet(): { top: number; outside: string[] } {
  const sheet = document.querySelector('.panel.sheet')!;
  const body = document.getElementById('painel')!;
  const nav = document.querySelector('body > #app > .nav');
  const fold = Math.min(
    body.getBoundingClientRect().bottom,
    nav ? nav.getBoundingClientRect().top : Infinity,
  );
  const hidden = (el: Element) =>
    !!el.closest('.sr-only, [aria-hidden="true"]') || getComputedStyle(el).visibility === 'hidden';
  const seen = (r: DOMRect) => r.height > 1 && r.width > 1 && r.top < fold - 0.5;
  const outside: string[] = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode as Text;
    const el = n.parentElement;
    if (!n.textContent?.trim() || !el || hidden(el) || el.closest('.line-dirs, .line-facts'))
      continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    if ([...range.getClientRects()].some(seen)) outside.push(n.textContent.trim().slice(0, 40));
  }
  for (const el of body.querySelectorAll('a[href], button, input, select, label'))
    if (!hidden(el) && !el.closest('.line-dirs') && seen(el.getBoundingClientRect()))
      outside.push(`${el.tagName.toLowerCase()} ${el.textContent?.trim().slice(0, 40) ?? ''}`);
  return { top: sheet.getBoundingClientRect().top, outside };
}

test('open a line, switch direction and open a stop from its timeline', async ({ page }) => {
  test.slow();
  await openApp(page);
  await networkReady(page);
  await openLine(page, '101');
  await expect(card(page).getByRole('heading', { level: 2 })).toHaveText('Centro / CPA III');
  await expect(heading(page).first()).toHaveText('Centro / CPA III');

  // Direction switch: two options, exactly one pressed, and the URL carries the choice.
  const dirs = directions(page);
  await expect(dirs).toHaveCount(2);
  // Each option names its direction, count and destination; colour is never the only cue.
  await expect(dirs.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(dirs.nth(0)).toHaveAccessibleName(/^Ida, \d+\s+ônibus em operação.*para CPA III$/);
  await expect(dirs.nth(1)).toHaveAccessibleName(/^Volta, .*para Centro$/);
  // Each option also shows its destination.
  await expect(dirs.nth(0).locator('.line-dir-dest')).toHaveText('CPA III');
  await expect(dirs.nth(1).locator('.line-dir-dest')).toHaveText('Centro');
  await dirs.nth(1).click();
  await expect(dirs.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(dirs.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(page).toHaveURL(/[?&]sentido=9100-V(?:&|$)/);
  await dirs.nth(0).click();
  await expect(page).toHaveURL(/[?&]sentido=9100-I(?:&|$)/);

  await expandSheet(page);
  await expect(
    panel(page)
      .getByRole('region', { name: /^Em operação/ })
      .getByRole('link')
      .first(),
  ).toBeVisible();
  await expectNamedControls(page);

  // The stop timeline opens the stop (its view is track 1C's; the URL is the line's promise).
  const terminal = panel(page).locator('ol.timeline').getByRole('link').last();
  const href = (await terminal.getAttribute('href'))!;
  const stopId = /[?&]ponto=([^&]+)/.exec(href)![1]!;
  await terminal.click();
  await expect(page).toHaveURL(new RegExp(`[?&]ponto=${stopId}(?:&|$)`));
  await page.goBack();
  await expect(page).toHaveURL(/[?&]linha=9100(?:&|$)/);
  await expect(directions(page)).toHaveCount(2);
});

test('picking a bus from the list shows only that bus, and Back returns to the list', async ({
  page,
}) => {
  await openApp(page);
  await networkReady(page);
  await openLine(page, '205');
  await expandSheet(page);
  const list = panel(page).getByRole('region', { name: /^Em operação/ });
  const bus = list.getByRole('link').first();
  await expect(bus).toBeVisible();
  await bus.click();
  await expect(page).toHaveURL(/[?&]veiculo=v\d+/);
  // Owner, 2026-12-05: the line's bus list must not stay on screen once a bus is picked.
  await expect(list).toHaveCount(0);
  await page.goBack();
  await expect(panel(page).getByRole('region', { name: /^Em operação/ })).toBeAttached();
});

test('the bus list and the facts follow the selected direction', async ({ page }) => {
  await openApp(page, 'linha=9101');
  await expect(card(page)).toBeVisible();
  await expandSheet(page);
  const dirs = directions(page);
  const list = panel(page).getByRole('region', { name: /^Em operação/ });
  // A bus whose direction is confirmed shows only under that direction.
  await expect(list.getByRole('link', { name: / Ida / }).first()).toBeVisible();
  await expect(list.getByRole('link', { name: / Volta / })).toHaveCount(0);
  const idaCount = /Ida, (\d+)\s+ônibus/.exec((await dirs.nth(0).getAttribute('aria-label'))!)![1];
  await expect(facts(page)).toContainText(`${idaCount}${NB}ônibus em operação`);
  await dirs.nth(1).click();
  // This fleet's Volta buses lost their signal: listed apart, and not "em operação".
  const silent = panel(page).getByRole('region', { name: 'Sem sinal' });
  await expect(silent.getByRole('link', { name: / Volta / }).first()).toBeVisible();
  await expect(panel(page).getByRole('link', { name: /^Linha.* Ida / })).toHaveCount(0);
  await expect(facts(page)).toContainText(`${await silent.getByRole('link').count()} sem sinal`);
  await expect(facts(page)).not.toContainText('em operação');
});

test('a bus whose line the engine inferred is counted as provável, never as in operation', async ({
  page,
}) => {
  await openApp(page, 'linha=9102&sentido=9102-V');
  await expect(card(page)).toBeVisible();
  await expandSheet(page);
  const list = panel(page).getByRole('region', { name: /^Em operação/ });
  const probable = list.getByRole('link').filter({ hasText: 'linha provável' });
  await expect(probable.first()).toBeVisible();
  // Read list and counts in one frame: the fleet ticks.
  const read = async () =>
    page.evaluate(() => {
      const rows = [...document.querySelectorAll('#h-veh ~ .list > li')];
      const facts = document.querySelector('.line-facts')!.textContent!;
      const seg = document
        .querySelector('.line-dirs button[aria-pressed="true"]')!
        .getAttribute('aria-label')!;
      return {
        rows: rows.length,
        probable: rows.filter((r) => r.textContent!.includes('linha provável')).length,
        facts,
        seg,
      };
    });
  await expect.poll(async () => (await read()).probable).toBeGreaterThan(0);
  const r = await read();
  expect(r.facts).toMatch(new RegExp(`(^|\\D)${r.probable}(${NB}ônibus)? com linha provável`));
  // Every listed bus is counted once, under what is known about it.
  const said = (what: string) =>
    Number(new RegExp(`(\\d+)(?:${NB}ônibus)? ${what}`).exec(r.facts)?.[1] ?? 0);
  expect(said('em operação') + said('com sentido não confirmado')).toBe(r.rows - r.probable);
  expect(r.seg).toMatch(new RegExp(`(^|\\D)${r.probable}(${NB}ônibus)? com linha provável`));
  // Seen on the segment as "~N", apart from the live number.
  await expect(panel(page).locator('.line-dir[aria-pressed="true"] .line-dir-probable')).toHaveText(
    `~${r.probable}`,
  );
});

test('a line with no bus says so and shows the next planned departures', async ({ page }) => {
  await openApp(page, 'linha=9105');
  await expect(facts(page)).toContainText('nenhum ônibus localizado');
  await expect(facts(page).locator('.live-dot')).toHaveCount(0);
  await expandSheet(page);
  await expect(panel(page).getByRole('heading', { name: /Próximas partidas/ })).toBeVisible();
});

test('the timetable opens from the card with today selected, the next departure marked and the honest note', async ({
  page,
}) => {
  // A Wednesday at 10:00 in Cuiabá: "Dias úteis" is today.
  await page.clock.setFixedTime(new Date('2026-12-09T10:00:00-04:00'));
  await openApp(page, 'linha=9100');
  await card(page).getByRole('link', { name: 'Quadro de horários da linha 101' }).click();
  await expect(page).toHaveURL(/[?&]horarios=uteis(?:&|$)/);
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Horários' })).toBeVisible();
  const days = panel(page).getByRole('group', { name: 'Dia da semana' }).getByRole('radio');
  await expect(days).toHaveCount(3);
  await expect(days.nth(0)).toBeChecked();
  await expect(days.nth(0)).toHaveAccessibleName(/^Dias úteis \d+ saídas\s?, hoje$/);
  const times = panel(page).getByRole('list', { name: 'Saídas programadas, Dias úteis' });
  const next = times.locator('li.is-next');
  await expect(next).toHaveCount(1);
  await expect(next).toContainText('próxima');
  const nextTime = (await next.locator('.line-time').textContent())!;
  expect(nextTime >= '10:00').toBe(true);
  // Earlier departures wait behind a button; the two before the next one stay in view.
  await expect(times.locator('li.is-past')).toHaveCount(2);
  await panel(page)
    .getByRole('button', { name: /^Mostrar \d+ saídas anteriores$/ })
    .click();
  await expect(times.locator('li').first()).toHaveClass(/is-past/);
  expect(await times.locator('li.is-past').count()).toBeGreaterThan(2);
  await expect(
    panel(page).getByText(
      'Horários da tabela no primeiro ponto. Nos outros pontos, o horário é estimado pela distância.',
    ),
  ).toBeVisible();

  // Another day type: replaced in the URL (Back closes the timetable, not the day), no "próxima".
  await panel(page).getByText('Sábado', { exact: true }).click();
  await expect(page).toHaveURL(/[?&]horarios=sabado(?:&|$)/);
  await expect(panel(page).locator('li.is-next')).toHaveCount(0);
  // The direction switch keeps the timetable open.
  await directions(page).nth(1).click();
  await expect(page).toHaveURL(/[?&]sentido=9100-V(?:&|$)/);
  await expect(page).toHaveURL(/[?&]horarios=sabado(?:&|$)/);
  await expectNamedControls(page);

  await page.goBack();
  await expect(page).not.toHaveURL(/horarios=/);
  await expect(directions(page)).toHaveCount(2);
});

test('at full the sheet stays under the card, and Back from the timetable restores the snap', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the sheet exists on phones only');
  await openApp(page, 'linha=9100');
  await expect(card(page).locator('.badge')).toHaveText('101');
  await toSnap(page, 'pela metade');
  await card(page).getByRole('link', { name: 'Quadro de horários da linha 101' }).click();
  await expect(sheetHandle(page)).toHaveAttribute('aria-label', /expandido/);
  await settled(page);
  // The full sheet never covers the one-row card (owner, 2026-12-06).
  const box = (await card(page).boundingBox())!;
  const sheet = (await page.locator('.panel.sheet').boundingBox())!;
  expect(sheet.y).toBeGreaterThanOrEqual(box.y + box.height);
  // The system Back closes the timetable at the snap the rider left the line at.
  await page.goBack();
  await expect(page).not.toHaveURL(/horarios=/);
  await expect(sheetHandle(page)).toHaveAttribute('aria-label', /pela metade/);
});

test('a day with no departures stays visible, disabled, with "sem partidas"', async ({ page }) => {
  await openApp(page, 'linha=9105&horarios=sabado');
  const sunday = panel(page).getByRole('radio', { name: /^Domingo/ });
  await expect(sunday).toBeDisabled();
  await expect(sunday).toHaveAccessibleName(/sem partidas/);
});

// ------------------------------------------------------------------ the owner's complaint

const PHONES = [
  [320, 640],
  [360, 800],
  [390, 844],
] as const;

test('with a line open at rest, the sheet shows only the facts and the direction selector and the map keeps at least 70 % of the screen height', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the sheet exists on phones only');
  test.slow(); // three screens, each a fresh load
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    await page.goto('/?fake=1&linha=9100');
    await expect(card(page).locator('.badge')).toHaveText('101');
    await page.evaluate(() => document.fonts.ready);
    await toSnap(page, 'recolhido');
    await settled(page);
    // No back arrow and no large title: the card is the header, the system Back closes the line.
    await expect(card(page).getByRole('button', { name: 'Voltar' })).toHaveCount(0);
    await expect(panel(page).locator('.view-head')).toHaveCount(0);
    const s = await page.evaluate(visibleSheet);
    expect(s.outside, `${width}×${height}: only the facts and the selector show`).toEqual([]);
    expect(s.top / height, `${width}×${height}: sheet top ${s.top}px`).toBeGreaterThanOrEqual(0.7);
    await expect(directions(page).first()).toBeInViewport();
  }
});

/** The longest line name and the longest destination in the real network, each with its line. */
function longestNames() {
  const net = JSON.parse(readFileSync('public/data/network.json', 'utf8')) as {
    l: [id: string, numero: string, nome: string][];
    t: [unknown, line: number, unknown, headsign: string][];
  };
  const line = net.l.reduce((a, b) => (b[2].length > a[2].length ? b : a));
  const t = net.t.reduce((a, b) => (b[3].length > a[3].length ? b : a));
  return {
    line: { id: line[0], name: displayText(line[2]) },
    dest: { lineId: net.l[t[1]]![0], headsign: t[3] },
  };
}

test('regression: the longest line name and destination are readable, in the card and on the selector', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the card floats over the map on phones only');
  test.slow(); // two screens, three lines each, every one a fresh load
  const longest = longestNames();
  const title = card(page).getByRole('heading', { level: 2 });
  const dest = panel(page).locator('.line-dir[aria-pressed="true"] .line-dir-dest');
  const uncut = (l: Locator) =>
    l.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight);
  for (const [width, height] of [
    [320, 568],
    [360, 640],
  ] as const) {
    await page.setViewportSize({ width, height });
    const atRest = async (what: string) => {
      const size = `${width}×${height}, ${what}`;
      await page.evaluate(() => document.fonts.ready);
      await settled(page);
      await expect(sheetHandle(page)).toHaveAttribute('aria-label', /recolhido/);
      expect(await uncut(title), `${size}: name`).toBe(true);
      await expect(title).toBeInViewport({ ratio: 1 });
      for (const seg of await directions(page).all()) {
        expect(await uncut(seg.locator('.line-dir-top')), `${size}: selector`).toBe(true);
        // Word and count share the segment's row without running into each other; a direction with
        // no bus found shows no count.
        if (!(await seg.locator('.seg-count').count())) continue;
        const [word, count] = await Promise.all([
          seg.locator('.seg-kicker').boundingBox(),
          seg.locator('.seg-count').boundingBox(),
        ]);
        expect(word!.x + word!.width, `${size}: word before count`).toBeLessThanOrEqual(count!.x);
      }
      const top = (await page.locator('.panel.sheet').boundingBox())!.y;
      // The card and the sheet never meet: map stays between them.
      const foot = (await card(page).boundingBox())!;
      expect(top - (foot.y + foot.height), `${size}: map left`).toBeGreaterThanOrEqual(height / 4);
      // The shorter handle keeps a 44 px target, at most 8 px of it over the map.
      const target = await page.evaluate((y) => {
        const on = (dy: number) =>
          !!document.elementFromPoint(innerWidth / 2, y + dy)?.closest('.grabber');
        let from = 0;
        let to = 0;
        while (on(from - 1)) from--;
        while (on(to + 1)) to++;
        return { over: -from, height: to - from + 1 };
      }, top);
      expect(target.over, `${size}: handle over the map`).toBeLessThanOrEqual(8);
      expect(target.height, `${size}: handle target`).toBeGreaterThanOrEqual(44);
    };

    await page.goto(`/?linha=${longest.line.id}`);
    await expect(title).toHaveText(longest.line.name);
    await expect(facts(page)).not.toContainText('buscando');
    await atRest('longest name');

    await page.goto(`/?linha=${longest.dest.lineId}`);
    const full = `para ${longest.dest.headsign}`;
    const all = directions(page);
    await expect(all).toHaveCount(2);
    await expect(facts(page)).not.toContainText('buscando');
    await panel(page).locator(`.line-dir[aria-label$="${full}"]`).click();
    await expect(dest).toHaveText(longest.dest.headsign);
    // Whole on screen and for assistive technology.
    expect(await uncut(dest), `${width}px: destination`).toBe(true);
    await expect(panel(page).locator('.line-dir[aria-pressed="true"]')).toHaveAccessibleName(
      new RegExp(`${full.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    );
    await atRest('longest destination');

    // The widest selector: two-digit counts of live and probable buses.
    await page.goto('/?fake=1&frota=450&linha=9102&sentido=9102-V');
    await expect(panel(page).locator('.line-dir-probable')).toHaveText(/^~\d\d$/);
    await atRest('two-digit counts');
  }
});

test('regression: with the sheet at full the line card keeps its size, the timetable takes the height, and the map never moves', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the card floats over the map on phones only');
  await page.setViewportSize({ width: 320, height: 568 });
  const { line } = longestNames();
  await page.goto(`/?linha=${line.id}`);
  const title = card(page).getByRole('heading', { level: 2 });
  await expect(title).toHaveText(line.name);
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  const open = (await card(page).boundingBox())!;
  /** Where a fixed place sits on screen. */
  const anchor = () =>
    page.evaluate(() => {
      const m = (window as unknown as { __paradaMap?: import('maplibre-gl').Map }).__paradaMap;
      const p = m && !m.isMoving() ? m.project([-56.08, -15.6]) : null;
      return p && `${Math.round(p.x)},${Math.round(p.y)}`;
    });
  let before: string | null | undefined;
  await expect
    .poll(async () => {
      const last = before;
      before = await anchor();
      return !!before && before === last;
    })
    .toBe(true);

  await card(page)
    .getByRole('link', { name: /^Quadro de horários/ })
    .click();
  await expect(sheetHandle(page)).toHaveAttribute('aria-label', /expandido/);
  // Another day than today: the whole grid, whatever the hour the test runs at.
  const weekdays = panel(page).getByRole('radio', { name: /^Dias úteis \d+ saídas/ });
  await expect(weekdays).toBeAttached();
  const today = /hoje/.test((await weekdays.locator('..').textContent())!);
  await panel(page)
    .getByText(today ? 'Sábado' : 'Dias úteis', { exact: true })
    .click();
  await settled(page);
  const full = (await card(page).boundingBox())!;
  expect(full.height).toBe(open.height);
  const sheet = (await page.locator('.panel.sheet').boundingBox())!;
  expect(sheet.y - (full.y + full.height), 'gap under the card').toBeGreaterThanOrEqual(0);
  await expect(title).toHaveText(line.name);
  await expect(card(page).locator('.badge')).toBeInViewport({ ratio: 1 });
  await expect(card(page).getByRole('button', { name: /favorit/i })).toBeInViewport({ ratio: 1 });
  // The first two rows of times are whole above the tab bar.
  await expect(page.locator('.line-times li').first()).toBeVisible();
  const rows = await page.locator('.line-times').evaluate((ol) => {
    const fold = document.getElementById('painel')!.getBoundingClientRect().bottom;
    const tops = new Set<number>();
    for (const li of ol.children) {
      const r = li.getBoundingClientRect();
      if (r.bottom <= fold + 0.5) tops.add(Math.round(r.top));
    }
    return tops.size;
  });
  expect(rows, 'whole timetable rows on screen').toBeGreaterThanOrEqual(2);
  expect(await anchor(), 'the map under the full sheet').toBe(before);

  await page.goBack();
  await expect(sheetHandle(page)).toHaveAttribute('aria-label', /recolhido/);
  await settled(page);
  expect((await card(page).boundingBox())!.height).toBe(open.height);
  await page.waitForTimeout(800); // a refit would ease for 700 ms
  expect(await anchor(), 'the map after the sheet leaves full').toBe(before);
});

test('regression: the bus card shows the longest line name and destination whole, and leaves map on screen', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the card floats over the map on phones only');
  test.slow(); // two screens, each a fresh load
  const { line, dest } = longestNames();
  // A recorded bus of line 205 (40721), with that line renamed to the longest names there are.
  await page.route(/\/data\/network\.json/, async (route) => {
    const net = JSON.parse(readFileSync('public/data/network.json', 'utf8'));
    const at = net.l.findIndex((l: string[]) => l[0] === '40721');
    net.l[at][2] = line.name;
    for (const t of net.t) if (t[1] === at) t[3] = dest.headsign;
    await route.fulfill({ json: net });
  });
  for (const [width, height] of [
    [320, 568],
    [360, 640],
  ] as const) {
    const size = `${width}×${height}`;
    await page.setViewportSize({ width, height });
    await page.goto('/?veiculo=144509');
    const title = card(page).locator('.map-card-title');
    await expect(title).toHaveText(line.name);
    const bus = panel(page).getByRole('region', { name: 'Este ônibus' });
    await expect(bus.getByRole('heading', { level: 2 })).toContainText(`para ${dest.headsign}`);
    await page.evaluate(() => document.fonts.ready);
    await settled(page);
    await expect(sheetHandle(page)).toHaveAttribute('aria-label', /recolhido/);
    const cut = await title.evaluate((e) => {
      const cs = getComputedStyle(e);
      return (
        e.scrollWidth > e.clientWidth ||
        e.scrollHeight > e.clientHeight ||
        cs.webkitLineClamp !== 'none' ||
        cs.textOverflow === 'ellipsis'
      );
    });
    expect(cut, `${size}: name cut`).toBe(false);
    await expect(title).toBeInViewport({ ratio: 1 });
    const foot = (await card(page).boundingBox())!;
    const top = (await page.locator('.panel.sheet').boundingBox())!.y;
    expect(top, `${size}: sheet under the card`).toBeGreaterThanOrEqual(foot.y + foot.height);
    await expect(bus.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
  }
});

test('regression: a scrolled sheet never hides that the positions are late or old', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'the sheet exists on phones only');
  test.slow(); // three fresh loads
  await page.setViewportSize({ width: 320, height: 568 });
  /** Recorded bus 1116 of line 205 (40721); `late`: the whole feed, `old`: only each bus's fix. */
  let feed: 'late' | 'old' | 'down' = 'late';
  await page.route(/\/api\/vehicles(?:\?|$)/, async (route) => {
    if (feed === 'down') return route.fulfill({ status: 429, body: '' });
    const body = JSON.parse(
      vehiclesBody(Date.now(), new URL(route.request().url()).search.slice(1)),
    ) as { updatedAt: number; v: (string | number)[][] };
    if (feed === 'late') body.updatedAt -= 240_000;
    else for (const v of body.v) v[6] = -110;
    return route.fulfill({ json: body });
  });
  const warnColour = () =>
    page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.className = 'warn-text';
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    });
  /** At full and scrolled to the end, `words` stay whole on screen in the warning colour. */
  const scrolledSays = async (words: string) => {
    await page.evaluate(() => document.fonts.ready);
    await expandSheet(page);
    await settled(page);
    await panel(page).evaluate((e) => e.scrollTo(0, e.scrollHeight));
    const warn = panel(page).locator('.warn-text').filter({ hasText: words }).first();
    await expect(warn).toBeInViewport({ ratio: 1 });
    await expect(warn).toHaveCSS('color', await warnColour());
  };

  await page.goto('/?linha=40721');
  await expect(facts(page)).toContainText('posições atrasadas');
  await scrolledSays('posições atrasadas');

  feed = 'old';
  await page.goto('/?veiculo=144509');
  await expect(panel(page).locator('.veh-title')).toContainText('posição antiga');
  await scrolledSays('posição antiga');

  feed = 'down';
  await page.goto('/?linha=40721');
  await expect(facts(page)).toContainText('posições indisponíveis');
  await scrolledSays('posições indisponíveis');
});

test('a line opens with the sheet at rest', async ({ page }) => {
  test.skip(!isPhone(page), 'the sheet exists on phones only');
  // Track 1A's snap rule (docs/design/r4/CONTRATOS.md, "Still to land in the shell step").
  await openApp(page);
  await networkReady(page);
  await openLine(page, '101');
  await expect(sheetHandle(page)).toHaveAttribute('aria-label', /recolhido/);
});

// ------------------------------------------------------------------ screenshots (on request)

test('screenshots for review', async ({ page }) => {
  test.skip(!process.env.SHOTS || !isPhone(page), 'SHOTS=1 on the phone project');
  test.setTimeout(180_000);
  const dir = 'docs/design/r4/depois';
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 800 });
    const shot = async (name: string, query: string, snap: 'recolhido' | 'pela metade' | null) => {
      await page.goto(`/?fake=1&${query}`);
      await expect(card(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (snap) await toSnap(page, snap);
      else await expandSheet(page);
      await settled(page);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${dir}/1b-${name}-${scheme}.png` });
    };
    await shot('linha-repouso', 'linha=9100', 'recolhido');
    await shot('linha-metade', 'linha=9100', 'pela metade');
    await shot('linha-provavel', 'linha=9102&sentido=9102-V', 'pela metade');
    await shot('linha-sem-onibus', 'linha=9105', 'pela metade');
    await shot('horarios', 'linha=9100&horarios=uteis', null);
    await page.setViewportSize({ width: 320, height: 640 });
    await shot('linha-320', 'linha=9100', 'recolhido');
    await page.setViewportSize({ width: 360, height: 800 });
  }
});

test('line 604: its card is one 56 px row, and a tapped bus tells where it is and what comes next', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'measured on the phone the plan names');
  await page.setViewportSize({ width: 360, height: 721 });
  // A Wednesday morning, so the timetable has departures; the recorded frame is the feed.
  const start = new Date('2026-12-09T10:00:00-04:00');
  await page.clock.install({ time: start });
  const t0 = Date.now();
  await page.context().route(/\/api\/vehicles(?:\?|$)/, (route) =>
    route.fulfill({
      body: vehiclesBody(
        start.getTime() + Date.now() - t0,
        new URL(route.request().url()).search.slice(1),
      ),
      contentType: 'application/json',
    }),
  );
  await page.goto(`${PROD_URL}/?linha=40760`);
  const title = card(page).locator('.map-card-title');
  await expect(title).toHaveText(/Gramado/i);
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  expect((await card(page).boundingBox())!.height).toBeLessThanOrEqual(56);
  expect(
    await title.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight),
    'name whole',
  ).toBe(true);

  await expandSheet(page);
  // Fleet number 4128 (feed id 144833): the panel names it by its line, never that number.
  await panel(page).locator('a[href*="veiculo=144833"]').click();
  const bus = panel(page).getByRole('region', { name: 'Este ônibus' });
  await expect(bus.getByRole('heading', { level: 2 })).toHaveText(/^Linha\s604 /);
  await settled(page);
  expect((await card(page).boundingBox())!.height, 'the card does not change').toBeLessThanOrEqual(
    56,
  );
  const foot = (await card(page).boundingBox())!;
  const sheet = (await page.locator('.panel.sheet').boundingBox())!;
  // 334 px since the panel names the bus's line in one row of its own (owner, 2026-12-11: "Eu
  // cliquei em um onibus mas não falou qual era a linha"), worth the 12 px of map.
  expect(sheet.y - (foot.y + foot.height), 'map left free').toBeGreaterThanOrEqual(334);

  for (const text of [
    /Próximo ponto/,
    /Passou por /,
    /Velocidade/,
    /Percurso\s*\d+\s%/,
    /Intervalo/,
  ])
    await expect(bus).toContainText(text);
  await expect(bus.getByRole('link', { name: /^Próximo ponto: .*previsão/ })).toBeInViewport();
  await expect(bus.locator('.veh-age')).toContainText('há');
  await expect(bus.locator('[data-peek-end]')).toBeInViewport({ ratio: 1 });

  await expandSheet(page);
  for (const text of [
    /Perto de/,
    /Próxima (volta|ida)\D*\d\d:\d\d.*programado/,
    /Empresa\s*\S/,
    /Última posição\s*\d\d:\d\d/,
    /Próximos pontos/,
  ])
    await expect(bus).toContainText(text);
});
