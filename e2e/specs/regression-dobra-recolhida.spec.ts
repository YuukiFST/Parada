/**
 * Regression (owner, 2026-12-06, Android Brave, 360 px, dark): at the sheet's resting height on the
 * first screen, the top half of the "Favoritos" title showed, cut where the sheet ends above the
 * navigation bar. The peek was a fixed 176 px while the hint above the title wrapped to two lines.
 * Now every snap ends on a content boundary measured from the view (src/ui/Panel.tsx,
 * docs/DESIGN.md → Layout). Checked at 320, 360 and 390 px wide and two heights, light and dark, on
 * every tab and on the line, stop and vehicle views, at peek and at half: no visible text line or
 * control crosses the sheet's visible bottom edge.
 */
import type { Page } from '@playwright/test';
import { expect, isPhone, test } from '../support/app.ts';

const FAVS = JSON.stringify({ lines: ['9100', '9101'], stops: ['5003'] });

interface Screen {
  name: string;
  query: string;
  favs?: boolean;
}
const SCREENS: Screen[] = [
  { name: 'abertura sem favoritos (Linhas)', query: '' },
  { name: 'abertura com favoritos (Favoritos)', query: '', favs: true },
  { name: 'Linhas', query: 'aba=linhas' },
  { name: 'Pontos', query: 'aba=pontos' },
  { name: 'Ir para', query: 'aba=ir' },
  { name: 'Favoritos vazio', query: 'aba=favoritos' },
  { name: 'Ajustes', query: 'aba=ajustes' },
  { name: 'linha', query: 'linha=9100' },
  { name: 'linha sem ônibus', query: 'linha=9105' },
  { name: 'ponto', query: 'ponto=5003' },
  { name: 'veículo', query: 'veiculo=v1000' },
];

const grab = (page: Page) =>
  page.getByRole('button', { name: /^Painel .*Toque para alternar o tamanho\.$/ });

async function toSnap(page: Page, word: 'recolhido' | 'pela metade'): Promise<void> {
  const g = grab(page);
  for (let i = 0; i < 3 && !(await g.getAttribute('aria-label'))?.includes(word); i++) {
    await g.focus();
    await page.keyboard.press(word === 'recolhido' ? 'ArrowDown' : 'ArrowUp');
  }
  await expect(g).toHaveAttribute('aria-label', new RegExp(word));
  await g.blur();
}

/** Waits until the sheet stops moving (snap transitions and a re-measured peek). */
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

/** Text lines and controls in the panel that cross its visible bottom edge. */
function cutByFold(): string[] {
  const body = document.getElementById('painel')!;
  const nav = document.querySelector('body > #app > .nav');
  const bottom = Math.min(
    body.getBoundingClientRect().bottom,
    nav ? nav.getBoundingClientRect().top : Infinity,
  );
  const hidden = (el: Element) =>
    !!el.closest('.sr-only, [aria-hidden="true"]') || getComputedStyle(el).visibility === 'hidden';
  const crosses = (r: DOMRect) => r.height > 1 && r.top < bottom - 0.5 && r.bottom > bottom + 0.5;
  const out: string[] = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode as Text;
    const text = n.textContent?.trim();
    if (!text || !n.parentElement || hidden(n.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects())
      if (crosses(r))
        out.push(`text "${text.slice(0, 40)}" ${r.top.toFixed(1)}–${r.bottom.toFixed(1)}`);
  }
  for (const el of body.querySelectorAll('a[href], button, input, select, label')) {
    if (hidden(el)) continue;
    const r = el.getBoundingClientRect();
    if (crosses(r))
      out.push(
        `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}" ${r.top.toFixed(1)}–${r.bottom.toFixed(1)}`,
      );
  }
  return out.map((s) => `${s} (fold ${bottom.toFixed(1)})`);
}

test('at the resting height no text line or control is cut by the navigation bar', async ({
  page: first,
}) => {
  test.skip(!isPhone(first), 'the sheet and its snaps exist on phones only');
  test.setTimeout(600_000);
  const ctx = first.context();
  const misses: string[] = [];
  for (const favs of [false, true]) {
    const page = await ctx.newPage();
    await page.addInitScript(
      (f) => (f ? localStorage.setItem('parada:favoritos', f) : localStorage.clear()),
      favs ? FAVS : '',
    );
    for (const s of SCREENS.filter((x) => !!x.favs === favs)) {
      for (const [width, height] of [
        [320, 640],
        [360, 640],
        [360, 800],
        [390, 844],
        [320, 568],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: width === 360 ? 'dark' : 'light' });
        await page.goto(`/?fake=1${s.query ? `&${s.query}` : ''}`);
        await page
          .getByLabel('Painel', { exact: true })
          .getByRole('heading', { level: 2 })
          .first()
          .waitFor();
        await page.evaluate(() => document.fonts.ready);
        // A bus has two heights: its upper one is the full sheet, whose content scrolls.
        const snaps = s.query?.startsWith('veiculo')
          ? (['recolhido'] as const)
          : (['recolhido', 'pela metade'] as const);
        for (const snap of snaps) {
          await toSnap(page, snap);
          await settled(page);
          for (const m of await page.evaluate(cutByFold))
            misses.push(`${s.name} ${width}×${height} ${snap}: ${m}`);
        }
      }
    }
    await page.close();
  }
  expect(misses).toEqual([]);
});
