/**
 * Track 1G (map). Regressions for what the map draws and where the camera puts it, read from the
 * dev build's map (`window.__paradaMap`, set only under `import.meta.env.DEV` in
 * src/map/controller.ts) and the overlays' own boxes.
 */
import type { Page } from '@playwright/test';
import { expect, isPhone, openApp, test } from '../support/app.ts';

type Box = { top: number; bottom: number; left: number; right: number };
type Pt = { x: number; y: number };

/**
 * Waits for the map to draw its subject (a source with features: the line's stops, or bus
 * `busId`) and then for a camera that has stopped moving for 600 ms.
 */
async function mapSettled(page: Page, busId?: string): Promise<void> {
  await page.waitForFunction(() => !!(window as { __paradaMap?: unknown }).__paradaMap);
  // `waitForFunction` takes a returned Promise as truthy at once: poll through `evaluate`, which
  // awaits it.
  await expect
    .poll(
      () =>
        page.evaluate(async (id) => {
          const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
          const src = m.getSource(id ? 'parada-veh' : 'parada-route-stops') as
            import('maplibre-gl').GeoJSONSource | undefined;
          if (!src) return false;
          const fc = (await src.getData()) as GeoJSON.FeatureCollection;
          return id ? fc.features.some((f) => f.properties?.id === id) : fc.features.length > 0;
        }, busId),
      { timeout: 20_000, intervals: [200] },
    )
    .toBe(true);
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<boolean>((done) => {
              const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map })
                .__paradaMap;
              if (!m.isStyleLoaded() || m.isMoving()) return done(false);
              const c0 = m.getCenter().toArray().join() + m.getZoom();
              setTimeout(
                () => done(!m.isMoving() && m.getCenter().toArray().join() + m.getZoom() === c0),
                600,
              );
            }),
        ),
      { timeout: 20_000, intervals: [100] },
    )
    .toBe(true);
}

/**
 * The map area the overlays leave free on a phone: under the top card (or the status chip when
 * no card is shown) and above the sheet, inside the screen's width.
 */
async function freeArea(page: Page): Promise<Box> {
  return page.evaluate(() => {
    const vis = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const top =
      vis(document.querySelector('.map-card')) ?? vis(document.querySelector('.chip-status'));
    // The sheet's top edge is its handle's (the scroll area starts under it).
    const sheet = vis(document.querySelector('.grabber')?.parentElement ?? null);
    return {
      top: top ? top.bottom : 0,
      bottom: sheet ? sheet.top : innerHeight,
      left: 0,
      right: innerWidth,
    };
  });
}

/** Screen points of the selected direction's route (features with `active` 1). */
async function selectedRoutePoints(page: Page): Promise<Pt[]> {
  return page.evaluate(async () => {
    const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
    const src = m.getSource('parada-route') as import('maplibre-gl').GeoJSONSource;
    const fc = (await src.getData()) as GeoJSON.FeatureCollection<GeoJSON.LineString>;
    const out: { x: number; y: number }[] = [];
    for (const f of fc.features)
      if (f.properties?.active === 1)
        for (const c of f.geometry.coordinates) {
          const p = m.project(c as [number, number]);
          out.push({ x: p.x, y: p.y });
        }
    return out;
  });
}

async function vehicleFeatures(page: Page): Promise<Record<string, unknown>[]> {
  return page.evaluate(async () => {
    const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
    const src = m.getSource('parada-veh') as import('maplibre-gl').GeoJSONSource;
    const fc = (await src.getData()) as GeoJSON.FeatureCollection;
    return fc.features.map((f) => f.properties ?? {});
  });
}

const setPrefs = (p: Record<string, unknown>) =>
  localStorage.setItem('parada:ajustes', JSON.stringify({ v: 1, ...p }));

for (const size of [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`with a line open the whole selected direction is inside the area left free by the card and the selector (${size.width}x${size.height})`, async ({
    page,
  }) => {
    test.skip(!isPhone(page), 'phone layout');
    await page.setViewportSize(size);
    await openApp(page, 'linha=9101');
    // The view's chunk may arrive after the map framed the line: the card's padding refits it.
    await expect(page.locator('.map-card')).toBeVisible();
    await mapSettled(page);
    const free = await freeArea(page);
    const pts = await selectedRoutePoints(page);
    expect(pts.length).toBeGreaterThan(1);
    const xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y);
    const box = {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    };
    expect(box.left).toBeGreaterThanOrEqual(free.left);
    expect(box.right).toBeLessThanOrEqual(free.right);
    expect(box.top).toBeGreaterThanOrEqual(free.top);
    expect(box.bottom).toBeLessThanOrEqual(free.bottom);
    // Centred in the free area on the axis that limits the fit (the other one is centred too,
    // up to the 8 px between the card and the map padding).
    const cy = (box.top + box.bottom) / 2,
      fy = (free.top + free.bottom) / 2;
    const cx = (box.left + box.right) / 2,
      fx = (free.left + free.right) / 2;
    expect(Math.abs(cy - fy)).toBeLessThanOrEqual(12);
    expect(Math.abs(cx - fx)).toBeLessThanOrEqual(12);
  });
}

test('an inferred-line bus is drawn as provável', async ({ page }) => {
  // v1015 has no line in the feed; the engine infers 306 (9102), direction volta (src/dev/fakes.ts).
  await openApp(page, 'linha=9102&sentido=9102-V');
  await mapSettled(page, 'v1015');
  await expect
    .poll(async () => (await vehicleFeatures(page)).find((f) => f.id === 'v1015'))
    .toBeTruthy();
  const feats = await vehicleFeatures(page);
  const inferred = feats.find((f) => f.id === 'v1015')!;
  expect(inferred.p).toBe(1);
  expect(String(inferred.i)).toMatch(/-p$/);
  // A reported line is never drawn with the dashed provável outline.
  for (const f of feats.filter((x) => x.p === 0)) expect(String(f.i)).not.toMatch(/-p$/);
});

test('the open line draws its first and last stop at every zoom and its other stops only when zoomed in', async ({
  page,
}) => {
  await openApp(page, 'linha=9101');
  await mapSettled(page);
  const r = await page.evaluate(async () => {
    const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
    const src = m.getSource('parada-route-stops') as import('maplibre-gl').GeoJSONSource;
    const fc = (await src.getData()) as GeoJSON.FeatureCollection;
    return {
      ends: fc.features.filter((f) => f.properties?.end === 1).length,
      endsMin: m.getLayer('parada-route-ends')?.minzoom ?? 0,
      stopsMin: m.getLayer('parada-route-stops')?.minzoom ?? 0,
    };
  });
  expect(r.ends).toBe(2);
  expect(r.endsMin).toBe(0);
  expect(r.stopsMin).toBeGreaterThanOrEqual(12);
});

test('with "Pontos no mapa" off only terminals are drawn, and with "Mostrar o outro sentido" off the other direction is not drawn', async ({
  page,
}) => {
  await page.addInitScript(setPrefs, { stopsOnMap: false, otherDirection: false });
  await openApp(page, 'linha=9101');
  await mapSettled(page);
  const r = await page.evaluate(() => {
    const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
    return {
      stopsFilter: JSON.stringify(m.getFilter('parada-stops')),
      other: m.getLayoutProperty('parada-route-other', 'visibility'),
    };
  });
  // Terminals only, and in a line view only from zoom 14 (other lines' terminals wait there).
  expect(r.stopsFilter).toBe('["all",["==",["get","t"],1],[">=",["zoom"],14]]');
  expect(r.other).toBe('none');
  expect((await vehicleFeatures(page)).filter((f) => f.dim === 1)).toEqual([]);
});

test('with "Seguir o ônibus ao abrir" off the bus is brought into view once and then left still', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'phone layout');
  await page.addInitScript(setPrefs, { followOnOpen: false });
  await openApp(page, 'veiculo=v1000');
  await mapSettled(page, 'v1000');
  const free = await freeArea(page);
  const at = () =>
    page.evaluate(async () => {
      const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
      const src = m.getSource('parada-veh') as import('maplibre-gl').GeoJSONSource;
      const fc = (await src.getData()) as GeoJSON.FeatureCollection<GeoJSON.Point>;
      const f = fc.features.find((x) => x.properties?.id === 'v1000');
      return {
        bus: f ? m.project(f.geometry.coordinates as [number, number]) : null,
        // Where a fixed place sits on screen: the padding can change the centre value without
        // moving the map, so stillness is measured on the screen.
        anchor: m.project([-56.08, -15.6]),
      };
    });
  const first = await at();
  expect(first.bus).not.toBeNull();
  expect(first.bus!.y).toBeGreaterThanOrEqual(free.top);
  expect(first.bus!.y).toBeLessThanOrEqual(free.bottom);
  await page.waitForTimeout(2500);
  const later = (await at()).anchor;
  expect(Math.abs(later.x - first.anchor.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(later.y - first.anchor.y)).toBeLessThanOrEqual(1);
});

// Owner, 2026-12-07 ("o visual do nosso sistema deve ser muito superior"): the open bus has its own
// drawing and a lighter travelled route, and neither may move where the bus is said to be.
test('the open bus is drawn once, by its own layer, where its travelled route ends', async ({
  page,
}) => {
  await openApp(page, 'veiculo=v1000');
  await mapSettled(page, 'v1000');
  // Both are read in one task, so they come from the same frame's bus position.
  const read = () =>
    page.evaluate(async () => {
      const m = (window as unknown as { __paradaMap: import('maplibre-gl').Map }).__paradaMap;
      const data = async <G extends GeoJSON.Geometry>(id: string) =>
        (await (
          m.getSource(id) as import('maplibre-gl').GeoJSONSource
        ).getData()) as GeoJSON.FeatureCollection<G>;
      const [veh, done] = await Promise.all([
        data<GeoJSON.Point>('parada-veh'),
        data<GeoJSON.LineString>('parada-route-done'),
      ]);
      const bus = veh.features.find((f) => f.properties?.id === 'v1000');
      const end = done.features[0]?.geometry.coordinates.at(-1);
      const ids = (layer: string) =>
        m.queryRenderedFeatures({ layers: [layer] }).map((f) => String(f.properties.id));
      return {
        open: ids('parada-veh-open'),
        others: ids('parada-veh'),
        apartPx:
          bus && end
            ? Math.hypot(
                m.project(bus.geometry.coordinates as [number, number]).x -
                  m.project(end as [number, number]).x,
                m.project(bus.geometry.coordinates as [number, number]).y -
                  m.project(end as [number, number]).y,
              )
            : null,
      };
    });
  await expect.poll(async () => (await read()).open).toContain('v1000');
  // The slice is rewritten every 10 m, about 8 px at this zoom.
  await expect.poll(async () => (await read()).apartPx ?? 999).toBeLessThanOrEqual(20);
  expect((await read()).others).not.toContain('v1000');
});
