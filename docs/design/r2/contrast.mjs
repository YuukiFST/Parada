#!/usr/bin/env node
// Vidro contrast, WCAG 2 (sRGB). The glass filter maps any backdrop into a band per theme
// (tokens.css) and the fill is composited over that band, so
// the face lies between the face over a black and over a white backdrop.
// 1. Computes every pair from the token values over both ends of each band: chrome (text right on
//    it) and frost plates (every text block in a pane) over the bare pane.
// 2. Checks it in the running app: map canvas hidden, map background forced black then white,
//    every face pixel of the chip, the map controls, the tab bar and the pane scanned. The map
//    controls hold icons only (3:1); the other faces are held to 4.5:1 for every text colour.
// 3. Scans every face pixel of those surfaces (text and icons hidden) over the real map, light and
//    dark, at zoom 12 and 16, over a 450-bus cluster and a selected line, and reports the extremes.
// Needs the dev server on :5180. Uso: node docs/design/r2/contrast.mjs > docs/design/r2/contrast.txt
import { chromium } from '@playwright/test';

const BASE = process.env.BAU_URL ?? 'http://localhost:5180';
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const over = (top, a, under) => top.map((c, i) => c * a + under[i] * (1 - a));
const grey = (v) => [v * 255, v * 255, v * 255];

const T = {
  light: {
    // tokens.css: chrome band and fill, pane band and fill, frost plate
    chrome: { fill: hex('#f0f4f9'), alpha: 0.55, band: [0.81, 1] },
    pane: { fill: hex('#dae2ec'), alpha: 0.22, band: [0.55, 1], sheen: 0 },
    plate: { fill: hex('#f7f9fc'), alpha: 0.78 },
    inner: [hex('#ffffff'), 0.72],
    chromeText: { primary: '#17191c', secondary: '#5b636e' },
    text: {
      primary: '#17191c',
      secondary: '#5b636e',
      'IDA text': '#1a56c4',
      'VOLTA text': '#a84300',
    },
    innerText: { 'live text (tag)': '#1b7f45', 'warning text': '#9a5b00' },
    graphic: {
      'live dot, high bars': '#1b7f45',
      'warning bars': '#9a5b00',
      'neutral bars, indicator': '#5b636e',
      'IDA stroke': '#1d5fd6',
      'VOLTA stroke': '#d35400',
      'focus ring': '#17191c',
    },
    ring: { raised: '#ffffff', dots: ['#1b7f45', '#9a5b00', '#5b636e', '#767c85'] },
    plateSel: ['#ffffff', '#17191c'],
  },
  dark: {
    chrome: { fill: hex('#3e4248'), alpha: 0.38, band: [0, 0.2] },
    // the pane's sheen (white 0.10 at its top-left) only lightens: counted at full strength
    pane: { fill: hex('#4a4f57'), alpha: 0.34, band: [0, 0.714], sheen: 0.1 },
    plate: { fill: hex('#121417'), alpha: 0.8 },
    inner: [hex('#000000'), 0.28],
    chromeText: { primary: '#eef0f2', secondary: '#a3aab4' },
    text: {
      primary: '#eef0f2',
      secondary: '#a3aab4',
      'IDA text': '#5c9dff',
      'VOLTA text': '#ff9a45',
    },
    innerText: { 'live text (tag)': '#3ccf7f', 'warning text': '#f2b449' },
    graphic: {
      'live dot, high bars': '#3ccf7f',
      'warning bars': '#f2b449',
      'neutral bars, indicator': '#9aa1ab',
      'IDA stroke': '#5c9dff',
      'VOLTA stroke': '#ff9a45',
      'focus ring': '#eef0f2',
    },
    ring: { raised: '#232528', dots: ['#3ccf7f', '#f2b449', '#9aa1ab', '#6b7078'] },
    plateSel: ['#eef0f2', '#1c1e21'],
  },
};

const log = (s = '') => console.log(s);
log('# 1. Computed (WCAG 2) over both ends of each backdrop band\n');
log('Chrome: fill over the chrome band. Plate: frost over the pane face (pane fill over the pane');
log('band, plus its sheen in dark), at the band end that is worst for the theme.\n');
log('| theme | layer | backdrop | face | pair | ratio | target |');
log('| --- | --- | --- | --- | --- | --- | --- |');
let lowestText = Infinity;
let lowestGraphic = Infinity;
const rgb = (c) => `rgb(${c.map(Math.round).join(',')})`;
for (const theme of ['light', 'dark']) {
  const t = T[theme];
  const row = (layer, bname, face, pair, r, target) => {
    log(
      `| ${theme} | ${layer} | ${bname} | ${rgb(face)} | ${pair} | ${r.toFixed(2)}${r < target ? ' FAILS' : ''} | ${target} |`,
    );
    if (target === 4.5) lowestText = Math.min(lowestText, r);
    else lowestGraphic = Math.min(lowestGraphic, r);
  };
  for (const [bname, k] of [
    ['band low', 0],
    ['band high', 1],
  ]) {
    const chrome = over(t.chrome.fill, t.chrome.alpha, grey(t.chrome.band[k]));
    for (const [n, c] of Object.entries(t.chromeText)) row('chrome', bname, chrome, n, ratio(hex(c), chrome), 4.5);
    row('chrome', bname, chrome, 'icon (primary)', ratio(hex(t.chromeText.primary), chrome), 3);
    let pane = over(t.pane.fill, t.pane.alpha, grey(t.pane.band[k]));
    if (t.pane.sheen) pane = over(hex('#ffffff'), t.pane.sheen, pane);
    const plate = over(t.plate.fill, t.plate.alpha, pane);
    const inner = over(t.inner[0], t.inner[1], plate);
    for (const [n, c] of Object.entries(t.text)) row('plate', bname, plate, n, ratio(hex(c), plate), 4.5);
    for (const [n, c] of Object.entries(t.innerText))
      row('plate', bname, inner, `${n} on inner glass`, ratio(hex(c), inner), 4.5);
    for (const [n, c] of Object.entries(t.graphic)) row('plate', bname, plate, n, ratio(hex(c), plate), 3);
  }
  for (const d of t.ring.dots)
    log(
      `| ${theme} | chrome | opaque ring | ${t.ring.raised} | status dot ${d} | ${ratio(hex(d), hex(t.ring.raised)).toFixed(2)} | 3 |`,
    );
  log(
    `| ${theme} | pill | opaque | ${t.plateSel[0]} | selected tab, pale | ${ratio(hex(t.plateSel[1]), hex(t.plateSel[0])).toFixed(2)} | 4.5 |`,
  );
}
log(`\nlowest computed: text ${lowestText.toFixed(2)}, graphic ${lowestGraphic.toFixed(2)}`);

const browser = await chromium.launch();
async function open(theme, query = '') {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: theme,
    serviceWorkers: 'block',
  });
  // Início draws only favourite lines' buses (data economy): every fake line is a favourite, so the
  // 450-bus cluster is on the map (src/dev/fakes.ts line ids start at 9100).
  await ctx.addInitScript(() => {
    localStorage.setItem('bau:estilo', 'vidro');
    const lines = Array.from({ length: 200 }, (_, i) => String(9100 + i));
    localStorage.setItem('bau:favoritos', JSON.stringify({ lines, stops: [] }));
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }],
  });
  await page.goto(`${BASE}/?fake=1${query}`, { timeout: 90_000 });
  await page.locator('.maplibregl-canvas').waitFor({ timeout: 90_000 });
  return { ctx, page };
}
// Hides everything drawn on the faces (text, icons, wells, rims, dots), leaving the material.
// Hides everything drawn on the faces (text, icons, wells, rings, dots, inner plates), leaving
// the material: the glass bodies (::after) and the frost plates stay.
const BARE =
  '.chip-status *, .ctrl-group *, body>#app>.nav *, .panel-body > * *{visibility:hidden!important}' +
  '.panel-body > *{color:transparent!important}' +
  '.chip-status::before,.ctrl-group::before,body>#app>.nav::before,.panel::before{display:none!important}';
const SURF = {
  chip: '.chip-status',
  ctrl: '.ctrl-group',
  nav: 'body > #app > .nav',
  plate: '.panel-body > section',
};
async function scan(page) {
  const boxes = {};
  for (const [k, sel] of Object.entries(SURF))
    boxes[k] = await page.locator(sel).first().boundingBox();
  // A plate is only seen inside the scroll area (which ends above the phone tab bar) and above
  // the tab bar itself.
  const body = await page.locator('.panel-body').first().boundingBox();
  const navTop = Math.min(boxes.nav?.y ?? 1e9, body ? body.y + body.height : 1e9);
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(
    async ([png, boxes, navTop]) => {
      const i = new Image();
      await new Promise((r) => ((i.onload = r), (i.src = `data:image/png;base64,${png}`)));
      const c = new OffscreenCanvas(i.width, i.height);
      const x = c.getContext('2d');
      x.drawImage(i, 0, 0);
      const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const res = {};
      for (const [k, b] of Object.entries(boxes)) {
        if (!b) continue;
        // Inside the rounded ends and the 1 px edge; the pane stops above the tab bar.
        const r = Math.min(b.width, b.height) / 2;
        const inset = Math.min(r, 26);
        const x0 = Math.round(b.x + inset);
        const x1 = Math.round(b.x + b.width - inset);
        const y0 = Math.round(b.y + 4);
        const y1 = Math.round(Math.min(b.y + b.height - 4, k === 'plate' ? navTop - 4 : 1e9));
        if (x1 <= x0 || y1 <= y0) continue;
        const d = x.getImageData(x0, y0, x1 - x0, y1 - y0).data;
        let lo = [2, null];
        let hi = [-1, null];
        for (let p = 0; p < d.length; p += 4) {
          const L = 0.2126 * lin(d[p]) + 0.7152 * lin(d[p + 1]) + 0.0722 * lin(d[p + 2]);
          if (L < lo[0]) lo = [L, [d[p], d[p + 1], d[p + 2]]];
          if (L > hi[0]) hi = [L, [d[p], d[p + 1], d[p + 2]]];
        }
        res[k] = { lo: lo[1], hi: hi[1] };
      }
      return res;
    },
    [png, boxes, navTop],
  );
}
let lowestSampled = Infinity;
let lowestSampledIcon = Infinity;
const worst = (theme, faces, surface) => {
  // Light text loses on the darkest face pixel, dark text on the lightest.
  const f = theme === 'light' ? faces.lo : faces.hi;
  // The map controls carry only primary-coloured icons (App.tsx MapControls): a 3:1 graphic.
  if (surface === 'ctrl') {
    const r = ratio(hex(T[theme].text.primary), f);
    lowestSampledIcon = Math.min(lowestSampledIcon, r);
    return `icon (primary, 3:1) ${r.toFixed(2)}`;
  }
  // The chip and the tab bar carry primary and secondary text only.
  const pairs = surface === 'plate' ? T[theme].text : T[theme].chromeText;
  return Object.entries(pairs)
    .map(([k, c]) => {
      const r = ratio(hex(c), f);
      lowestSampled = Math.min(lowestSampled, r);
      return `${k} ${r.toFixed(2)}`;
    })
    .join(', ');
};

log('\n# 2. Forced backdrops (map canvas hidden, map background black then white)\n');
for (const theme of ['light', 'dark']) {
  for (const back of ['#000000', '#ffffff']) {
    const { ctx, page } = await open(theme);
    await page.addStyleTag({
      content: `.maplibregl-canvas{visibility:hidden}.map.map{background:${back}!important}${BARE}`,
    });
    await page.waitForTimeout(800);
    const r = await scan(page);
    for (const [k, faces] of Object.entries(r))
      log(
        `${theme} over ${back} ${k}: face rgb(${faces.lo}) to rgb(${faces.hi}); worst ${worst(theme, faces, k)}`,
      );
    await ctx.close();
  }
}

log('\n# 3. Real map, every face pixel\n');
for (const theme of ['light', 'dark']) {
  for (const [scene, query, zoomIn] of [
    ['home z12, 450-bus cluster', '&frota=450', 0],
    ['home z16, 450 buses', '&frota=450', 4],
    ['line 101 selected, route under the sheet', '&linha=9100', 0],
  ]) {
    const { ctx, page } = await open(theme, query);
    for (let k = 0; k < zoomIn; k++) {
      await page.getByRole('button', { name: 'Aproximar' }).click();
      await page.waitForTimeout(400);
    }
    if (query.includes('linha')) {
      // the route line under the sheet's plates (the same pan as shots.mjs --pan)
      await page.waitForTimeout(2500);
      await page.mouse.move(175, 152);
      await page.mouse.down();
      await page.mouse.move(205, 342, { steps: 20 });
      await page.mouse.up();
    }
    await page.waitForTimeout(3500);
    await page.addStyleTag({ content: BARE });
    await page.waitForTimeout(300);
    const r = await scan(page);
    for (const [k, faces] of Object.entries(r))
      log(
        `${theme} ${scene} ${k}: face rgb(${faces.lo}) to rgb(${faces.hi}); worst ${worst(theme, faces, k)}`,
      );
    await ctx.close();
  }
}
log(`\nlowest sampled text ratio (primary, secondary, IDA, VOLTA on a face): ${lowestSampled.toFixed(2)}`);
log(`lowest sampled icon ratio (map controls, 3:1): ${lowestSampledIcon.toFixed(2)}`);
await browser.close();
