/**
 * Standing check: the pipeline over a committed recording must keep giving the same observations.
 *
 *   node scripts/eval/aprendizado/conferir.mjs            (exit 1 when a count moved)
 *   node scripts/eval/aprendizado/conferir.mjs --gravar   (accept the current counts)
 *
 * Runs in `pnpm check`. A failure means a change in the engine or the network changed what is
 * learned: look at the discards, then accept with --gravar and say why in the commit.
 */
import './hooks.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const { observeDays } = await import('./pipeline.ts');
const { linesOf } = await import('./formato.ts');
const { ROOT, loadNetwork } = await import('./rede.ts');

const RECORDING = 'fixtures/live/vehicles-2026-12-05-b.ndjson';
const REFERENCE = join(import.meta.dirname, 'referencia.json');
/** A count may move by 1 % or by 2, whichever is larger. */
const tolerance = (n) => Math.max(2, n * 0.01);

const net = loadNetwork();
const counts = {};
const problems = { unreadableLines: 0 };
for (const day of observeDays(net, [resolve(ROOT, RECORDING)], problems)) {
  const lines = linesOf(net, net.feed.loadedAt, day);
  const block = lines.find((l) => l.k === 'bloco');
  const runs = lines.filter((l) => Array.isArray(l) && l[1] !== null).map((l) => l[7]);
  Object.assign(counts, {
    validas: block.validas,
    semLinha: block.semLinha,
    segundosMediana: runs.sort((a, b) => a - b)[Math.floor(runs.length / 2)],
    desvios: lines.filter((l) => l.k === 'desvio').length,
    eventos: lines.filter((l) => l.k === 'evento').length,
    ...block.descartes,
  });
}

if (process.argv.includes('--gravar')) {
  writeFileSync(
    REFERENCE,
    `${JSON.stringify({ gravacao: RECORDING, contagens: counts }, null, 2)}\n`,
  );
  console.log(`Referência gravada: ${REFERENCE}`);
  process.exit(0);
}

const { contagens } = JSON.parse(readFileSync(REFERENCE, 'utf8'));
const moved = [...new Set([...Object.keys(contagens), ...Object.keys(counts)])].filter(
  (k) => !(Math.abs(counts[k] - contagens[k]) <= tolerance(contagens[k])),
);
for (const k of moved) console.error(`✖ ${k}: ${counts[k]} (referência ${contagens[k]})`);
if (moved.length) {
  console.error(
    'O que se aprende das gravações mudou. Se for de propósito: node scripts/eval/aprendizado/conferir.mjs --gravar',
  );
  process.exit(1);
}
console.log(`aprendizado: ${counts.validas} observações válidas, igual à referência`);
