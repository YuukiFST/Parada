/**
 * Writes coletor/.cache/rede.json, the network precomputed for the collector Worker, from
 * public/data/. Wrangler runs it before each deploy and dev run (coletor/wrangler.jsonc).
 *
 *   node scripts/coletor/rede.mjs
 */
import '../eval/aprendizado/hooks.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { ROOT } = await import('../eval/aprendizado/rede.ts');
const { buildPackedRoads } = await import('./rede.ts');

const packed = buildPackedRoads();
const json = JSON.stringify(packed);
mkdirSync(resolve(ROOT, 'coletor/.cache'), { recursive: true });
writeFileSync(resolve(ROOT, 'coletor/.cache/rede.json'), json);
console.log(
  `coletor: rede ${packed.version}, ${packed.stretches.length} trechos, ${Math.round(json.length / 1024)} KB`,
);
