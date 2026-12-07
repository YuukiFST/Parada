import {
  expandSheet,
  expect,
  expectNamedControls,
  networkReady,
  panel,
  searchBox,
  test,
} from '../support/app.ts';

// The map chunk (MapLibre + controller) is lazy: the panel must be usable while it is still in flight.
const MAP_CHUNK = /\/(?:src\/map\/controller\.ts|assets\/controller-[^/]+\.js)(?:\?|$)/;

test('app shell and panel render before the map chunk arrives', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let requested = false;
  await page.route(MAP_CHUNK, async (route) => {
    requested = true;
    await held;
    await route.continue();
  });

  await page.goto('/?fake=1');
  await expect(panel(page)).toBeVisible();
  await expect(searchBox(page)).toBeEditable();
  // No favourites: nothing to follow, so the feed is idle (src/state/interest.ts).
  await expect(
    page.locator('.chip-status').filter({ hasText: 'Nenhuma linha no mapa' }),
  ).toBeVisible();
  await networkReady(page);
  // No favourites: the app opens on Linhas (docs/design/r4/LACUNAS-PONTOOS.md, 3.b).
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Linhas' })).toBeVisible();
  expect(requested, 'the map chunk was requested').toBe(true);
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);

  release();
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await expect(page.locator('.maplibregl-map')).toHaveAttribute('data-onibus', '0');
});

test('home: every control is named, chrome matches the snapshot', async ({ page }) => {
  // The rows show today's timetable: a Sunday at 10:00 in Cuiabá, when line 620 has no departure.
  await page.clock.setFixedTime(new Date('2026-12-06T10:00:00-04:00'));
  await page.goto('/?fake=1');
  await networkReady(page);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  // The tab's own chunk is in before the controls are counted and the panel is shot.
  await expect(panel(page).getByRole('heading', { level: 2, name: 'Linhas' })).toBeVisible();
  const n = await expectNamedControls(page);
  expect(n).toBeGreaterThanOrEqual(6); // the field and the five tabs (+ the sheet handle on phones)
  await expandSheet(page);
  await expect(panel(page)).toHaveScreenshot('home-panel.png');
});
