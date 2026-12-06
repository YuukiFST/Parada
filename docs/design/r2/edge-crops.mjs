#!/usr/bin/env node
// 2x crops of glass edges, Padrão above Vidro: the sheet's top-left corner with the route line
// under it, and the map controls' edge, from the phone line shots (docs/design/r2/before/, taken
// with --pan). Shots are 2x DPR, so each crop is enlarged 2x again: 4 image px per CSS px.
// Uso: node docs/design/r2/edge-crops.mjs [entrada] [saída]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const IN = process.argv[2] ?? 'docs/design/r2/before';
const OUT = process.argv[3] ?? 'docs/design/r2/compare';
// CSS px boxes on the 390 × 844 phone line screen.
const CROPS = {
  'sheet-corner': { x: 150, y: 330, w: 130, h: 110 },
  controls: { x: 318, y: 150, w: 72, h: 110 },
};
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const theme of ['light', 'dark']) {
  for (const [name, c] of Object.entries(CROPS)) {
    const [a, b] = ['padrao', 'vidro'].map((s) =>
      readFileSync(path.join(IN, `${s}-phone-${theme}-3-line.png`)).toString('base64'),
    );
    const png = await page.evaluate(
      async ([a, b, c]) => {
        const load = (d) =>
          new Promise((r) => {
            const i = new Image();
            i.onload = () => r(i);
            i.src = `data:image/png;base64,${d}`;
          });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const k = 2 * 2; // 2x DPR source, enlarged 2x
        const label = 28;
        const cv = document.createElement('canvas');
        cv.width = c.w * k;
        cv.height = 2 * (c.h * k + label);
        const x = cv.getContext('2d');
        x.imageSmoothingEnabled = false;
        x.fillStyle = '#808080';
        x.fillRect(0, 0, cv.width, cv.height);
        x.font = '600 18px sans-serif';
        [
          [ia, 'Padrão'],
          [ib, 'Vidro'],
        ].forEach(([img, t], n) => {
          const y = n * (c.h * k + label);
          x.fillStyle = '#ffffff';
          x.fillText(t, 8, y + 20);
          x.drawImage(img, c.x * 2, c.y * 2, c.w * 2, c.h * 2, 0, y + label, c.w * k, c.h * k);
        });
        return cv.toDataURL('image/png').split(',')[1];
      },
      [a, b, c],
    );
    const f = path.join(OUT, `edge-2x-${name}-${theme}.png`);
    writeFileSync(f, Buffer.from(png, 'base64'));
    console.log(f);
  }
}
await browser.close();
