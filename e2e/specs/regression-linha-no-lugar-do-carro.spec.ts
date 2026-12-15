/**
 * Regression (owner, 2026-12-15: "Não quero ver encima do onibus escrito 'Carro 3013', eu quero a
 * linha dele em si"): an open bus was named by its fleet number, in the panel's title, on its roof
 * on the map and on buses with no line. A bus is now named by its line
 * ("Linha provável" when inferred, "Sem linha informada" without one) and its fleet number is
 * never shown. Map labels are read from the dev build's map (`window.__paradaMap`).
 */
import type { Page } from '@playwright/test';
import { expect, openApp, panel, test } from '../support/app.ts';

const header = (page: Page) =>
  panel(page).getByRole('region', { name: 'Este ônibus' }).getByRole('heading', { level: 2 });

/** Labels (`n`, also painted on the open bus's roof) of every bus the map draws. */
const busLabels = (page: Page) =>
  page.evaluate(async () => {
    const m = (window as unknown as { __paradaMap?: import('maplibre-gl').Map }).__paradaMap;
    const src = m?.getSource('parada-veh') as import('maplibre-gl').GeoJSONSource | undefined;
    if (!src) return null;
    const fc = (await src.getData()) as GeoJSON.FeatureCollection;
    return fc.features.map((f) => ({
      id: String(f.properties?.id),
      n: String(f.properties?.n ?? ''),
    }));
  });

test('an open bus is named by its line, never by its fleet number', async ({ page }) => {
  // v1000 is a normal bus on 101, v1007 one without a line (src/dev/fakes.ts, SCENARIO_BY_SLOT).
  await openApp(page, 'veiculo=v1000');
  await expect(header(page)).toContainText('Linha 101 · Centro / CPA III');
  await expect(header(page)).not.toContainText('Carro');
  await expect
    .poll(async () => (await busLabels(page))?.find((b) => b.id === 'v1000')?.n, {
      timeout: 20_000,
    })
    .toBe('101');

  await openApp(page, 'veiculo=v1007');
  await expect(header(page)).toContainText('Sem linha informada');
  await expect(header(page)).not.toContainText('Carro');
  await expect
    .poll(async () => (await busLabels(page))?.find((b) => b.id === 'v1007')?.n, {
      timeout: 20_000,
    })
    .toBe('');
  const labels = (await busLabels(page)) ?? [];
  expect(labels.filter((b) => b.n.startsWith('Carro'))).toEqual([]);
});
