// One-off real-feed check (R1 integration step 7): three busiest lines, direction switch, a stop
// and a bus; console errors; buses per displayState as the engine reports them; buses a rider
// could read as on the wrong route or direction. Usage: BAU_URL=http://localhost:5180 node <this>
import path from 'node:path';
import { chromium } from '@playwright/test';
const BASE = process.env.BAU_URL ?? 'http://localhost:5180';
const OUT = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
const body = await (await fetch(`${BASE}/api/vehicles`)).json();
const count = new Map();
for (const v of body.v ?? []) if (v.r) count.set(v.r, (count.get(v.r) ?? 0) + 1);
const lines = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
console.log('feed buses', body.v.length, 'busiest route ids', JSON.stringify(lines.map((l) => [l, count.get(l)])));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Cuiaba' });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
const panel = page.getByLabel('Painel', { exact: true });
const census = () =>
  page.evaluate(async () => {
    const app = await import('/src/state/app.ts');
    const veh = await import('/src/state/vehicles.ts');
    const net = app.network.value;
    const eng = app.getEngine();
    const views = eng ? eng.views(Date.now()) : [];
    const by = {};
    let corrected = 0, offTrajetoReported = 0, againstLabel = [];
    for (const v of views) {
      const st = veh.displayStateOf(v);
      by[st] = (by[st] ?? 0) + 1;
      if (net && veh.directionCorrected(net, v)) corrected++;
      if (st === 'off-route') offTrajetoReported++;
      // Shown with a direction other than the feed's label while the engine has no own trajeto:
      // would be a bus on the wrong direction by construction; must be 0.
      if (net && st === 'on-route' && !v.match) againstLabel.push(v.fix.id);
    }
    return { total: views.length, by, corrected, onRouteWithoutMatch: againstLabel.length };
  });
await page.goto(`${BASE}/`);
await panel.getByRole('heading', { name: 'Favoritos' }).waitFor();
await page.waitForTimeout(4000);
console.log('home census', JSON.stringify(await census()));
await page.screenshot({ path: path.join(OUT, 'real-phone-light-home.png') });
let i = 0;
for (const l of lines) {
  i++;
  await page.goto(`${BASE}/?linha=${l}`);
  await panel.getByRole('heading', { level: 2 }).first().waitFor();
  await page.waitForTimeout(3000);
  const t = (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 260);
  console.log(`line ${l}:`, t);
  await page.screenshot({ path: path.join(OUT, `real-phone-light-line${i}.png`) });
  const dirs = panel.getByRole('group', { name: 'Sentido' }).getByRole('button');
  if ((await dirs.count()) > 1) {
    await dirs.nth(1).click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(OUT, `real-phone-light-line${i}-other-direction.png`) });
  }
}
const stopRow = panel.locator('ol.timeline a').first();
if (await stopRow.count()) {
  await stopRow.click();
  await page.waitForTimeout(3000);
  console.log('stop:', (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 300));
  await page.screenshot({ path: path.join(OUT, 'real-phone-light-stop.png') });
  const bus = panel.getByRole('link', { name: /Seguir no mapa\.$/ }).first();
  if (await bus.count()) {
    await bus.click();
    await page.waitForTimeout(3000);
    console.log('vehicle:', (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 300));
    await page.screenshot({ path: path.join(OUT, 'real-phone-light-vehicle.png') });
  }
}
console.log('final census', JSON.stringify(await census()));
console.log('console errors:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
