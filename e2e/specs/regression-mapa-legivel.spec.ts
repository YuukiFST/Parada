/**
 * Regressions for the owner's ask of 2026-12-14 ("Ônibus maior, rota do ônibus com uma melhor
 * visualização, uma cor com mais contraste. O mapa deve estar escrito os nomes dos lugares… O ponto
 * da localização do usuário deve ser azul e não branco."): what the rider sees on the map with a
 * line open, read from the map's own pixels (`window.__paradaMap`, dev builds only) and the
 * location dot's computed style. The e2e basemap is a flat ground (support/network.ts), so every
 * pixel that differs from it is Parada's own drawing.
 */
import type { Page } from '@playwright/test';
import { expect, openApp, test } from '../support/app.ts';
import { scriptGeolocation } from '../support/geo.ts';

type MapT = import('maplibre-gl').Map;

/** The line's stops and its buses are drawn, and the camera has stopped. */
async function lineDrawn(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as { __paradaMap?: unknown }).__paradaMap);
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const m = (window as unknown as { __paradaMap: MapT }).__paradaMap;
          const n = async (id: string) => {
            const s = m.getSource(id) as import('maplibre-gl').GeoJSONSource | undefined;
            return s ? ((await s.getData()) as GeoJSON.FeatureCollection).features.length : 0;
          };
          if (!m.isStyleLoaded() || m.isMoving()) return false;
          return (await n('parada-route-stops')) > 0 && (await n('parada-veh')) > 0;
        }),
      { timeout: 30_000, intervals: [200] },
    )
    .toBe(true);
}

/**
 * Puts the camera on `center` at `zoom`, shows only `layers` of Parada's own (the flat ground
 * stays) and returns the map canvas's pixels in a square of `half` CSS px around `center`, in CSS
 * px (one sample per CSS px).
 */
async function drawOnly(
  page: Page,
  center: [number, number],
  zoom: number,
  layers: string[],
  half: number,
): Promise<{ size: number; px: number[] }> {
  return page.evaluate(
    ({ center, zoom, layers, half }) =>
      new Promise<{ size: number; px: number[] }>((done) => {
        const m = (window as unknown as { __paradaMap: MapT }).__paradaMap;
        for (const l of m.getStyle().layers)
          if (l.id.startsWith('parada-'))
            m.setLayoutProperty(l.id, 'visibility', layers.includes(l.id) ? 'visible' : 'none');
        m.jumpTo({ center, zoom, bearing: 0, pitch: 0 });
        const read = () => {
          if (!m.loaded()) return void m.once('idle', read);
          m.once('render', () => {
            const gl = m.getCanvas().getContext('webgl2') ?? m.getCanvas().getContext('webgl')!;
            const dpr = m.getCanvas().width / m.getCanvas().clientWidth;
            const p = m.project(center);
            const size = half * 2;
            const raw = new Uint8Array(4);
            const px: number[] = [];
            // GL rows run bottom-up; sample one device pixel per CSS pixel.
            for (let y = 0; y < size; y++)
              for (let x = 0; x < size; x++) {
                const cx = Math.round((p.x - half + x) * dpr);
                const cy = Math.round(m.getCanvas().height - (p.y - half + y) * dpr - 1);
                gl.readPixels(cx, cy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, raw);
                px.push(raw[0]!, raw[1]!, raw[2]!);
              }
            done({ size, px });
          });
          m.triggerRepaint();
        };
        m.once('idle', read);
        m.triggerRepaint();
      }),
    { center, zoom, layers, half },
  );
}

/**
 * The pixels of the sprite drawn at the square's centre: those that differ from the ground (its
 * corner), joined to the centre through one another, so a neighbour's sprite is left out.
 */
function spriteAt(size: number, px: number[]): [number, number][] {
  const g = px.slice(0, 3);
  const on = (x: number, y: number) => {
    const i = (y * size + x) * 3;
    return (
      Math.abs(px[i]! - g[0]!) + Math.abs(px[i + 1]! - g[1]!) + Math.abs(px[i + 2]! - g[2]!) > 30
    );
  };
  const seen = new Set<number>();
  const out: [number, number][] = [];
  const c = size / 2;
  const queue: [number, number][] = [];
  for (let r = 0; r < 4 && !queue.length; r++)
    for (let y = c - r; y <= c + r; y++)
      for (let x = c - r; x <= c + r; x++) if (on(x, y)) queue.push([x, y]);
  while (queue.length) {
    const [x, y] = queue.pop()!;
    if (x < 0 || y < 0 || x >= size || y >= size || seen.has(y * size + x) || !on(x, y)) continue;
    seen.add(y * size + x);
    out.push([x, y]);
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return out;
}

const lum = ([r, g, b]: number[]) => {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r!) + 0.7152 * c(g!) + 0.0722 * c(b!);
};
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

for (const colorScheme of ['light', 'dark'] as const) {
  test(`regression (${colorScheme}): a bus of the open line is drawn at least 40 px long at zoom 13`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openApp(page, 'linha=9100');
    await lineDrawn(page);
    const bus = await page.evaluate(async () => {
      const m = (window as unknown as { __paradaMap: MapT }).__paradaMap;
      const s = m.getSource('parada-veh') as import('maplibre-gl').GeoJSONSource;
      const fc = (await s.getData()) as GeoJSON.FeatureCollection<GeoJSON.Point>;
      // The bus of the selected direction (the other direction's stay small on purpose) farthest
      // from any other, so the square holds one sprite.
      const m2 = (a: number[], b: number[]) =>
        Math.hypot((a[0]! - b[0]!) * 107_000, (a[1]! - b[1]!) * 111_000);
      const pts = fc.features.map((f) => f.geometry.coordinates);
      let best = { gap: -1, at: pts[0]! };
      fc.features.forEach((f, i) => {
        if (f.properties?.dim === 1 || f.properties?.sel === 1) return;
        const gap = Math.min(...pts.map((q, j) => (i === j ? Infinity : m2(pts[i]!, q))));
        if (gap > best.gap) best = { gap, at: pts[i]! };
      });
      return best;
    });
    const { size, px } = await drawOnly(page, bus.at as [number, number], 13, ['parada-veh'], 40);
    const lit = spriteAt(size, px);
    let longest = 0;
    for (const a of lit)
      for (const b of lit) longest = Math.max(longest, Math.hypot(a[0] - b[0], a[1] - b[1]));
    // 42 px long (busIcon.ts BUS_LEN); the sprite measures 45 px corner to corner. The 34 px bus
    // it replaced measured 37.
    expect(longest).toBeGreaterThanOrEqual(42);
  });

  test(`regression (${colorScheme}): the open line's route is at least 6 px wide and stands out from the ground`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openApp(page, 'linha=9100');
    await lineDrawn(page);
    // The midpoint of a long straight piece of the drawn route, and the direction across it.
    const seg = await page.evaluate(async () => {
      const m = (window as unknown as { __paradaMap: MapT }).__paradaMap;
      const s = m.getSource('parada-route') as import('maplibre-gl').GeoJSONSource;
      const fc = (await s.getData()) as GeoJSON.FeatureCollection<GeoJSON.LineString>;
      let best = { len: 0, mid: [0, 0], dir: [1, 0] };
      for (const f of fc.features) {
        const c = f.geometry.coordinates;
        for (let i = 1; i < c.length; i++) {
          const dx = (c[i]![0]! - c[i - 1]![0]!) * 107_000;
          const dy = (c[i]![1]! - c[i - 1]![1]!) * 111_000;
          const len = Math.hypot(dx, dy);
          if (len > best.len)
            best = {
              len,
              mid: [(c[i]![0]! + c[i - 1]![0]!) / 2, (c[i]![1]! + c[i - 1]![1]!) / 2],
              dir: [dx / len, -dy / len],
            };
        }
      }
      return best;
    });
    const { size, px } = await drawOnly(
      page,
      seg.mid as [number, number],
      13,
      ['parada-route-line'],
      20,
    );
    const at = (x: number, y: number) => {
      const i = (Math.round(y) * size + Math.round(x)) * 3;
      return px.slice(i, i + 3);
    };
    const ground = at(0, 0);
    const core = at(size / 2, size / 2);
    // Across the line through its middle: every pixel the line changed.
    const [ax, ay] = [-seg.dir[1]!, seg.dir[0]!];
    let width = 0;
    for (let t = -size / 2 + 1; t < size / 2 - 1; t++) {
      const c = at(size / 2 + ax * t, size / 2 + ay * t);
      if (
        Math.abs(c[0]! - ground[0]!) + Math.abs(c[1]! - ground[1]!) + Math.abs(c[2]! - ground[2]!) >
        30
      )
        width++;
    }
    expect(width).toBeGreaterThanOrEqual(6);
    expect(contrast(core, ground)).toBeGreaterThanOrEqual(6);
  });
}

test("regression: the rider's location dot is blue with a white ring, in light and dark", async ({
  page,
}) => {
  await scriptGeolocation(page, [{ lat: -15.60108, lng: -56.0974, acc: 15 }]);
  await openApp(page);
  await page.getByRole('button', { name: 'Mostrar minha localização' }).click();
  const core = page.locator('.loc-dot .loc-core');
  await expect(core).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const [fill, ring] = await core.evaluate((e) => {
      const s = getComputedStyle(e);
      const rgb = (c: string) =>
        c
          .split(/[^\d.]+/)
          .filter(Boolean)
          .slice(0, 3)
          .map(Number);
      return [rgb(s.backgroundColor), rgb(s.borderTopColor)];
    });
    // Blue: the blue channel far above red and green. The ring is white.
    expect(fill[2]! - Math.max(fill[0]!, fill[1]!), `${colorScheme} fill ${fill}`).toBeGreaterThan(
      100,
    );
    expect(Math.min(...ring), `${colorScheme} ring ${ring}`).toBeGreaterThanOrEqual(240);
  }
});

test('regression: bairro names sit under the route and the buses, and "Economia de dados" never downloads them', async ({
  page,
}) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/data/bairros.json')) asked.push(r.url());
  });
  await openApp(page, 'linha=9100');
  await lineDrawn(page);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const m = (window as unknown as { __paradaMap: MapT }).__paradaMap;
        const s = m.getSource('parada-bairros') as import('maplibre-gl').GeoJSONSource | undefined;
        return s ? ((await s.getData()) as GeoJSON.FeatureCollection).features.length : 0;
      }),
    )
    .toBeGreaterThan(300);
  const order = await page.evaluate(() => {
    const m = (window as unknown as { __paradaMap: MapT }).__paradaMap;
    const ids = m.getStyle().layers.map((l) => l.id);
    return ['parada-bairros', 'parada-route-casing', 'parada-route-line', 'parada-veh'].map((id) =>
      ids.indexOf(id),
    );
  });
  expect(order[0]).toBeGreaterThanOrEqual(0);
  expect(order[0]).toBeLessThan(Math.min(...order.slice(1)));
  expect(asked).toHaveLength(1);

  const saver = await page.context().newPage();
  const saverAsked: string[] = [];
  saver.on('request', (r) => {
    if (r.url().includes('/data/bairros.json')) saverAsked.push(r.url());
  });
  await saver.addInitScript(() => localStorage.setItem('parada:economia', '1'));
  await openApp(saver, 'linha=9100');
  await lineDrawn(saver);
  await saver.waitForTimeout(1500);
  expect(saverAsked).toHaveLength(0);
});
