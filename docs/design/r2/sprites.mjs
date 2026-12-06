#!/usr/bin/env node
// Contact sheet of every bus sprite variant (src/map/busIcon.ts, drawn by the app's own code in
// the dev server), light and dark, and a byte comparison of each variant between Padrão and Vidro:
// the map palette must not read `data-style` (docs/design/arquivo/DESIGN-TEMA-2.md → "Switch").
// Uso: node docs/design/r2/sprites.mjs <saída.png>   (needs the dev server on :5180)
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BASE = process.env.BAU_URL ?? 'http://localhost:5180';
const OUT = process.argv[2] ?? 'docs/design/r2/before/sprites.png';
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
await page.goto(`${BASE}/?fake=1`);
await page.locator('.maplibregl-canvas').waitFor();
const r = await page.evaluate(async () => {
  const icon = await import('/src/map/busIcon.ts');
  const pal = await import('/src/map/palette.ts');
  const root = document.documentElement;
  const PR = 3;
  const variants = [];
  for (const dir of pal.DIR_KEYS)
    for (const shape of icon.BUS_SHAPES)
      for (const fill of icon.BUS_FILLS)
        for (const small of shape === 'h' ? [false, true] : [false])
          variants.push({ dir, shape, fill, small });
  const draw = (theme, style) => {
    root.dataset.theme = theme;
    if (style === 'vidro') root.dataset.style = 'vidro';
    else delete root.dataset.style;
    const p = pal.readPalette(root);
    return {
      p,
      imgs: [
        ...variants.map((v) => icon.drawBus(p, { ...v, color: p.dir[v.dir] }, PR)),
        icon.drawRing(p, PR),
      ],
    };
  };
  const same = (a, b) => a.data.length === b.data.length && a.data.every((x, i) => x === b.data[i]);
  let differing = 0;
  const sheets = {};
  for (const theme of ['light', 'dark']) {
    const a = draw(theme, 'padrao');
    const b = draw(theme, 'vidro');
    differing += a.imgs.filter((img, i) => !same(img, b.imgs[i])).length;
    if (JSON.stringify(a.p) !== JSON.stringify(b.p)) differing += 1000;
    sheets[theme] = a;
  }
  // Sheet: one row per theme, one column per variant, labelled.
  const cell = 80;
  const rowH = 190; // 48 × 3 px tall sprites plus the label
  const cols = variants.length + 1;
  const c = document.createElement('canvas');
  c.width = cols * cell + 70 + 80; // the ring is 52 wide, wider than a cell
  c.height = 2 * rowH;
  const x = c.getContext('2d');
  for (const [row, theme] of ['light', 'dark'].entries()) {
    const y0 = row * rowH;
    x.fillStyle = theme === 'light' ? '#eef0f2' : '#151618';
    x.fillRect(0, y0, c.width, rowH);
    x.fillStyle = theme === 'light' ? '#17191c' : '#eef0f2';
    x.font = '12px sans-serif';
    x.fillText(theme, 8, y0 + 16);
    for (const [i, img] of sheets[theme].imgs.entries()) {
      const cx = 70 + i * cell + (cell - img.width) / 2;
      x.drawImage(await createImageBitmap(img), cx, y0 + 6); // composited over the row's map colour
      const v = variants[i];
      x.font = '10px sans-serif';
      const label = v ? `${v.dir} ${v.shape}${v.fill}${v.small ? ' -s' : ''}` : 'ring';
      x.fillText(label, 70 + i * cell + 4, y0 + rowH - 14);
    }
  }
  delete root.dataset.theme;
  delete root.dataset.style;
  return { png: c.toDataURL('image/png').split(',')[1], variants: variants.length + 1, differing };
});
writeFileSync(OUT, Buffer.from(r.png, 'base64'));
console.log(`${OUT}: ${r.variants} images per theme; differing between Padrão and Vidro: ${r.differing}`);
await browser.close();
