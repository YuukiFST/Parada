#!/usr/bin/env node
// Counts differing pixels between same-named PNGs in two folders, decoding them in Chromium
// (no image library needed). Writes a red-on-grey diff image for each pair that differs.
// Uso: node docs/design/r2/pixel-diff.mjs <pasta A> <pasta B> [pasta de diffs]
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [A, B, OUT] = process.argv.slice(2);
if (!A || !B) {
  console.error('uso: pixel-diff.mjs <A> <B> [diffs]');
  process.exit(2);
}
if (OUT) mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
let total = 0;
for (const f of readdirSync(A).filter((n) => n.endsWith('.png')).sort()) {
  if (!existsSync(path.join(B, f))) {
    console.log(`${f}\tmissing in B`);
    continue;
  }
  const a = readFileSync(path.join(A, f)).toString('base64');
  const b = readFileSync(path.join(B, f)).toString('base64');
  const r = await page.evaluate(
    async ([a, b, wantImg]) => {
      const load = (s) =>
        new Promise((res) => {
          const i = new Image();
          i.onload = () => res(i);
          i.src = `data:image/png;base64,${s}`;
        });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height)
        return { diff: -1, size: `${ia.width}x${ia.height} vs ${ib.width}x${ib.height}` };
      const c = new OffscreenCanvas(ia.width, ia.height);
      const x = c.getContext('2d');
      x.drawImage(ia, 0, 0);
      const da = x.getImageData(0, 0, c.width, c.height);
      x.drawImage(ib, 0, 0);
      const db = x.getImageData(0, 0, c.width, c.height);
      let diff = 0;
      let minY = Infinity;
      let maxY = -1;
      const out = new ImageData(c.width, c.height);
      for (let p = 0; p < da.data.length; p += 4) {
        const same =
          da.data[p] === db.data[p] &&
          da.data[p + 1] === db.data[p + 1] &&
          da.data[p + 2] === db.data[p + 2] &&
          da.data[p + 3] === db.data[p + 3];
        const g = (da.data[p] + da.data[p + 1] + da.data[p + 2]) / 12 + 160;
        out.data.set(same ? [g, g, g, 255] : [255, 0, 0, 255], p);
        if (!same) {
          diff++;
          const y = Math.floor(p / 4 / c.width);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
      let img = null;
      if (diff && wantImg) {
        x.putImageData(out, 0, 0);
        const blob = await c.convertToBlob({ type: 'image/png' });
        const buf = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (const ch of buf) s += String.fromCharCode(ch);
        img = btoa(s);
      }
      return { diff, rows: diff ? `${minY}-${maxY}` : '', img };
    },
    [a, b, Boolean(OUT)],
  );
  total += Math.max(r.diff, 0);
  console.log(`${f}\t${r.diff}${r.rows ? `\trows ${r.rows}` : ''}${r.size ? `\t${r.size}` : ''}`);
  if (r.img) writeFileSync(path.join(OUT, f), Buffer.from(r.img, 'base64'));
}
console.log(`total\t${total}`);
await browser.close();
