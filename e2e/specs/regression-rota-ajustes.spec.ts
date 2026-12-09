/**
 * Reported: with a line or bus open, switching Claro/Escuro erases the line's route while its
 * buses stay on the map. The theme lives only in Ajustes (owner, 2026-12-05), so the rider leaves
 * the line to switch it; Ajustes and Linhas keep the last line's route drawn until another line is
 * chosen.
 */
import type { Page } from '@playwright/test';
import { expect, networkReady, openApp, openTab, panel, test } from '../support/app.ts';

type M = import('maplibre-gl').Map;

/** The open line's drawn route (selected direction) and the buses on the map. */
async function onMap(page: Page): Promise<{ route: number; buses: number }> {
  return page.evaluate(async () => {
    const m = (window as unknown as { __paradaMap?: M }).__paradaMap;
    const features = async (id: string) => {
      const src = m?.getSource(id) as import('maplibre-gl').GeoJSONSource | undefined;
      return src ? ((await src.getData()) as GeoJSON.FeatureCollection).features : [];
    };
    return {
      route: (await features('parada-route')).filter((f) => f.properties?.active === 1).length,
      buses: (await features('parada-veh')).length,
    };
  });
}

test('a route stays drawn after switching to Escuro in Ajustes and opening Linhas', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('parada:favoritos', JSON.stringify({ lines: ['9101'], stops: [] }));
  });
  await openApp(page, 'linha=9101');
  await networkReady(page);
  await expect.poll(async () => (await onMap(page)).route, { timeout: 15_000 }).toBe(1);

  await openTab(page, 'Ajustes');
  await panel(page)
    .getByRole('group', { name: 'Tema' })
    .getByText('Escuro', { exact: true })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(async () => (await onMap(page)).buses, { timeout: 10_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await onMap(page)).route, { timeout: 10_000 }).toBe(1);

  await openTab(page, 'Linhas');
  await expect.poll(async () => (await onMap(page)).route, { timeout: 10_000 }).toBe(1);
});
