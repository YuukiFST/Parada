/**
 * The suite's `test`: every context is network-isolated (support/network.ts) before any page opens,
 * plus the helpers the journeys share. Selectors are the roles and names the app already exposes;
 * no `data-testid` is needed so far.
 */
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { isolateNetwork } from './network.ts';

export const PROD_URL = 'http://127.0.0.1:4181';
/** The production build served under a subpath (BASE_PATH=/sub/). */
export const SUB_URL = 'http://127.0.0.1:4182/sub/';

export const test = base.extend<{ isolated: void }>({
  isolated: [
    async ({ context }, use) => {
      await isolateNetwork(context);
      await use();
    },
    { auto: true },
  ],
});
export { expect };

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 900;

/**
 * Runs the installed fake clock (`page.clock.install` before opening) until `where` says `what`: the
 * fake buses take minutes to get to a stop. It has no wait of its own, only the test's (`test.slow()`):
 * each 10 s step costs 5 to 8 s of real time on a loaded machine, and a fixed 90 s cut the wait short
 * while the alert was already ringing.
 */
export async function toldWhenTheBusArrives(
  page: Page,
  where: Locator,
  what: RegExp,
): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(10_000);
    await expect(where).toContainText(what, { timeout: 200 });
  }).toPass({ timeout: 0, intervals: [50] });
}

/** The panel: a bottom sheet (`region`) on phones, a side panel (`complementary`) on desktop. */
export const panel = (page: Page): Locator => page.getByLabel('Painel', { exact: true });
/** The field of Linhas ("Buscar linha ou carro") or Pontos ("Buscar ponto, rua ou lugar"). */
export const searchBox = (page: Page): Locator =>
  page.getByRole('searchbox', { name: /^Buscar (linha ou carro|ponto, rua ou lugar)$/ });
export const tabBar = (page: Page): Locator =>
  page.getByRole('navigation', { name: 'Navegação principal' });
export type TabName = 'Linhas' | 'Pontos' | 'Ir para' | 'Favoritos' | 'Ajustes';
/** Taps a tab of the bar and waits for its title. */
export async function openTab(page: Page, name: TabName): Promise<void> {
  await tabBar(page).getByRole('link', { name, exact: true }).click();
  await expect(panel(page).getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
}
export const heading = (page: Page): Locator => panel(page).getByRole('heading', { level: 2 });
/** In the panel, or in the card over the map for the line and vehicle views (on phones, the top bar). */
export const backButton = (page: Page): Locator =>
  page
    .locator('#painel, .map-card')
    .getByRole('button', { name: 'Voltar', exact: true })
    .filter({ visible: true })
    .first();
export const sheetHandle = (page: Page): Locator =>
  page.getByRole('button', { name: /^Painel .*Toque para alternar o tamanho\.$/ });

/**
 * Opens the app on the fake dataset. `query` is appended to `?fake=1`; the app keeps `fake` in the URL
 * as it navigates, so `page.reload()` stays on the fakes.
 */
export async function openApp(page: Page, query = ''): Promise<void> {
  await page.goto(`/?fake=1${query ? `&${query}` : ''}`);
  await expect(panel(page)).toBeVisible();
}

/** Waits until the fake network is in (the search box is shown before it, the home sections after). */
export async function networkReady(page: Page): Promise<void> {
  await expect(panel(page).getByText('Carregando linhas…')).toHaveCount(0);
}

/** On phones, raises the sheet to full height with the handle's own keyboard control. */
export async function expandSheet(page: Page): Promise<void> {
  if (!isPhone(page)) return;
  const grab = sheetHandle(page);
  for (let i = 0; i < 3 && !(await grab.getAttribute('aria-label'))?.includes('expandido'); i++) {
    await grab.focus();
    await page.keyboard.press('ArrowUp');
  }
  await expect(grab).toHaveAttribute('aria-label', /expandido/);
  await grab.blur();
}

/**
 * Types `text` in the tab where a rider looks for it: Linhas for a line or fleet number (starts
 * with a digit), Pontos for a stop, street or place. Switches tab only when needed, so the field
 * keeps what was typed before.
 */
export async function search(page: Page, text: string): Promise<Locator> {
  const tab: TabName = /^\d/.test(text.trim()) ? 'Linhas' : 'Pontos';
  const link = tabBar(page).getByRole('link', { name: tab, exact: true });
  const here =
    (await link.getAttribute('aria-current')) === 'page' && (await searchBox(page).count()) > 0;
  if (!here) await openTab(page, tab);
  await searchBox(page).fill(text);
  const list = panel(page).getByRole('list', { name: 'Resultados da busca' });
  await expect(list).toBeVisible();
  return list;
}

/** Search → open line `numero` (first result whose badge is the number). */
export async function openLine(page: Page, numero: string): Promise<void> {
  const list = await search(page, numero);
  await list
    .getByRole('link')
    .filter({ hasText: new RegExp(`^${numero}`) })
    .first()
    .click();
  await expect(page).toHaveURL(/linha=/);
  // The plate is in the card over the map (on phones in the top bar, outside the panel).
  await expect(page.locator('.map-card .badge').first()).toHaveText(numero);
}

// ------------------------------------------------------------------ accessibility

const CONTROL_ROLES =
  'button|link|searchbox|textbox|combobox|checkbox|radio|switch|slider|tab|menuitem|option';
const CONTROL_LINE = new RegExp(`^\\s*- (${CONTROL_ROLES})\\b(.*)$`);

/**
 * Every interactive control in the accessibility tree has a non-empty accessible name. Read from one
 * ARIA snapshot (the browser's own name computation), so a list re-rendering on the next tick cannot
 * detach an element mid-check. Returns the number of controls seen.
 */
export async function expectNamedControls(page: Page): Promise<number> {
  const tree = await page.locator('body').ariaSnapshot();
  let controls = 0;
  const unnamed: string[] = [];
  for (const line of tree.split('\n')) {
    const m = CONTROL_LINE.exec(line);
    if (!m) continue;
    controls++;
    // Named: `- button "Voltar"` or `- button /regex/`. Unnamed: `- button`, `- button:`, `- button [pressed]`.
    if (!/^\s*["/]/.test(m[2] ?? '')) unnamed.push(line.trim());
  }
  expect(unnamed, `controls without an accessible name:\n${unnamed.join('\n')}`).toEqual([]);
  return controls;
}

export interface FocusStop {
  label: string;
  inPanel: boolean;
  visibleRing: boolean;
  domIndex: number;
}

/** Presses Tab (or Shift+Tab) `n` times and describes each element that received focus. */
export async function tabWalk(page: Page, n: number, shift = false): Promise<FocusStop[]> {
  const out: FocusStop[] = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab');
    out.push(
      await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body)
          return { label: 'body', inPanel: false, visibleRing: true, domIndex: -1 };
        const hasRing = (e: Element, pseudo?: string) => {
          const cs = getComputedStyle(e, pseudo);
          return (
            (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) ||
            (!!cs.boxShadow && cs.boxShadow !== 'none')
          );
        };
        // A panel icon button draws its ring on its 32 px press fill, `::before` (DESIGN → Alignment).
        // A text field draws its ring on its wrapper (the search field's `.search`).
        const wrapper = el.parentElement;
        const ring =
          hasRing(el) ||
          hasRing(el, '::before') ||
          (!!wrapper && wrapper.matches(':focus-within') && hasRing(wrapper));
        const all = [...document.querySelectorAll('*')];
        return {
          label: `${el.tagName.toLowerCase()}[${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}]`,
          inPanel: !!el.closest('.panel'),
          visibleRing: ring && (el.matches(':focus-visible') || el.matches('input, textarea')),
          domIndex: all.indexOf(el),
        };
      }),
    );
  }
  return out;
}
