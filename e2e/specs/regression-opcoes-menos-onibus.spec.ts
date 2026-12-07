/**
 * Which options "Como chegar" lists (owner, 2026-12-06; docs/como-chegar-roteador.md): every way
 * with the fewest buses, none with more, least walking first in steps of 100 m. On the production build with the real
 * network and timetable, a Monday morning clock and no live feed, so every time is the timetable's.
 */
import type { Page } from '@playwright/test';
import { expandSheet, expect, panel, PROD_URL, test } from '../support/app.ts';

test.use({ baseURL: PROD_URL });

const rows = (page: Page) =>
  panel(page).getByRole('list', { name: 'Opções' }).getByRole('listitem');

async function openTrip(page: Page, hhmm: string, query: string): Promise<void> {
  await page.clock.install({ time: new Date(`2026-12-07T${hhmm}:00-04:00`) });
  await page.route(/\/api\/vehicles/, (r) => r.abort());
  await page.goto(`/?${query}`);
  await expect(rows(page).first()).toBeVisible({ timeout: 20_000 });
  await expandSheet(page);
}

/** The row's line numbers ("604>311"), total walk in metres and meta line. */
async function read(page: Page) {
  const all = await rows(page).evaluateAll((els) =>
    els.map((el) => ({
      lines: [...el.querySelectorAll('.badge')].map((b) => b.textContent!.trim()).join('>'),
      text: (el.querySelector('.meta')?.textContent ?? '').replace(/\s/g, ' '),
    })),
  );
  return all.map((r) => {
    const m = /([\d,]+) (k?m) a pé/.exec(r.text);
    return { ...r, walkM: m ? Number(m[1]!.replace(',', '.')) * (m[2] === 'km' ? 1000 : 1) : 0 };
  });
}

function expectRangesAndWalkOrder(list: Awaited<ReturnType<typeof read>>): void {
  for (const r of list) expect(r.text).toMatch(/(\d+–\d+|~\d+) min|~\d\d:\d\d/);
  const steps = list.map((r) => Math.floor(r.walkM / 100));
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
}

test('várias linhas diretas com caminhadas diferentes, sem opção com baldeação', async ({
  page,
}) => {
  // Av. Historiador Rubens de Mendonça, 1383 to IFMT (R. Zulmira Canavarros, 95).
  await openTrip(page, '08:00', 'de=-15.58761,-56.08311&para=-15.59262,-56.0984');
  const list = (await read(page)).filter((r) => r.lines);
  const lines = list.map((r) => r.lines);
  expect(lines).toEqual(expect.arrayContaining(['308', '311', '340']));
  // 370 m and 350 m are the same step: the one that arrives sooner is first.
  expect(lines.slice(0, 2)).toEqual(['308', '311']);
  expect(lines.filter((l) => l.includes('>'))).toEqual([]);
  expectRangesAndWalkOrder(list);

  // Line 311 gets there by staying aboard past its end point, which no source confirms: the row
  // and the steps say so.
  const through = rows(page).nth(1);
  const note = 'Passa do ponto final, não confirmado: confirme com o motorista';
  await expect(through).toContainText(note);
  await expect(rows(page).first()).not.toContainText('ponto final');
  await through.getByRole('link').click();
  await expect(panel(page).getByText(/^Continuação não confirmada: /)).toBeVisible();
});

test('sem linha direta, lista todas as combinações de dois ônibus, e 604 com 311 entre elas', async ({
  page,
}) => {
  const asked: number[] = [];
  page.on('request', (r) => {
    const linhas = new URL(r.url()).searchParams.get('linhas');
    if (linhas) asked.push(linhas.split(',').length);
  });
  // Two stops: Coophema to Bosque da Saúde.
  await openTrip(page, '07:00', 'de=ponto:204355450&para=ponto:207429873');
  // Only the first rows are drawn, and only their first lines are asked live.
  await expect(rows(page)).toHaveCount(10);
  const firstLines = new Set((await read(page)).map((r) => r.lines.split('>')[0]));
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  expect(Math.max(...asked)).toBeLessThanOrEqual(firstLines.size);
  // More rows than the first batch: scrolling to the end brings the rest.
  await expect(async () => {
    await rows(page).last().scrollIntoViewIfNeeded();
    expect(await rows(page).count()).toBeGreaterThan(15);
  }).toPass();
  const list = await read(page);
  expect(list.map((r) => r.lines)).toContain('604>311');
  for (const r of list) expect(r.lines.split('>')).toHaveLength(2);
  expectRangesAndWalkOrder(list);
});
