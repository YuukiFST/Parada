/**
 * Regression (2026-12-05, "after selecting a bus, the bus-chooser screen still shows"): a tap on a
 * bus took the first bus in a 32 px box, not the one under the finger. In a line view a dim bus of
 * the other direction a few pixels away won, so tapping the line's own bus switched the direction
 * and left the "Em operação" list on screen instead of opening the bus.
 */
import type { Page } from '@playwright/test';
import { expect, openApp, panel, test } from '../support/app.ts';

interface Bus {
  id: string;
  dim: number;
  x: number;
  y: number;
}

/** Buses drawn on the map, in page pixels (reads the dev server's MapLibre instance). */
function busesOnMap(page: Page): Promise<Bus[]> {
  return page.evaluate(async () => {
    interface Feature {
      properties: { id: string; dim: number };
      geometry: { coordinates: [number, number] };
    }
    interface MapLike {
      getCanvas(): HTMLCanvasElement;
      project(c: [number, number]): { x: number; y: number };
      queryRenderedFeatures(o: { layers: string[] }): Feature[];
    }
    const w = window as unknown as { __map?: MapLike };
    if (!w.__map) {
      const url = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .find((n) => /deps\/maplibre-gl\.js/.test(n));
      if (!url) return [];
      const ml = await import(url);
      const M = (ml.default ?? ml).Map;
      await new Promise<void>((done) => {
        const orig = M.prototype.triggerRepaint;
        M.prototype.triggerRepaint = function (this: MapLike) {
          w.__map = this;
          M.prototype.triggerRepaint = orig;
          done();
          return orig.call(this);
        };
        window.dispatchEvent(new Event('resize'));
        setTimeout(done, 3000);
      });
    }
    const map = w.__map;
    if (!map) return [];
    const r = map.getCanvas().getBoundingClientRect();
    return map.queryRenderedFeatures({ layers: ['parada-veh'] }).map((f) => {
      const pt = map.project(f.geometry.coordinates);
      return { id: f.properties.id, dim: f.properties.dim, x: r.left + pt.x, y: r.top + pt.y };
    });
  });
}

test('tapping the open line’s bus beside a dim one opens that bus', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 900, 'needs the map beside the panel');
  await openApp(page, 'linha=9100');
  await panel(page).locator('section[aria-labelledby="h-veh"] a').first().waitFor();
  await page.waitForTimeout(1500);
  const buses = await busesOnMap(page);
  const pair = buses
    .filter((b) => !b.dim)
    .find((b) => buses.some((d) => d.dim && Math.hypot(d.x - b.x, d.y - b.y) < 22));
  test.skip(!pair, 'no bus of this direction drawn beside one of the other direction');
  await page.mouse.click(pair!.x, pair!.y);
  await expect(page).toHaveURL(new RegExp(`veiculo=${pair!.id}`));
  await expect(panel(page).getByRole('heading', { name: 'Em operação' })).toHaveCount(0);
});
