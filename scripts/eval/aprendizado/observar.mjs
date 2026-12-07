/**
 * Recordings → one observation file per day.
 *
 *   node scripts/eval/aprendizado/observar.mjs <recordings dir or file>... --saida=<dir>
 *
 * Accepts `gravacoes/` (AAAA-MM-DD/HH.ndjson.gz) and `fixtures/live/`. Each day's file is rewritten
 * whole, through a rename, so running it again over the same recordings gives the same files; pass
 * every hour of a day together, or the day's file holds only the hours passed.
 */
import './hooks.mjs';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { observeDays } = await import('./pipeline.ts');
const { linesOf } = await import('./formato.ts');
const { loadNetwork } = await import('./rede.ts');

const args = process.argv.slice(2);
const out = args.find((a) => a.startsWith('--saida='))?.slice('--saida='.length);
const paths = args.filter((a) => !a.startsWith('--'));
if (!out || paths.length === 0) {
  console.error('Uso: node scripts/eval/aprendizado/observar.mjs <gravações>... --saida=<pasta>');
  process.exit(2);
}

const net = loadNetwork();
const problems = { unreadableLines: 0 };
mkdirSync(out, { recursive: true });
let days = 0;
for (const day of observeDays(net, paths, problems)) {
  const lines = linesOf(net, net.feed.loadedAt, day);
  const file = join(out, `${day.date}.ndjson`);
  writeFileSync(`${file}.tmp`, lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  renameSync(`${file}.tmp`, file);
  console.log(`${file}: ${lines.filter((l) => Array.isArray(l)).length} observações`);
  days++;
}
if (problems.unreadableLines) console.log(`Linhas ilegíveis: ${problems.unreadableLines}`);
if (days === 0) {
  console.error('Nenhuma gravação legível encontrada.');
  process.exit(1);
}
