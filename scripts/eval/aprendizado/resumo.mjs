/**
 * Prints what the observation files of a directory hold.
 *
 *   node scripts/eval/aprendizado/resumo.mjs <dir with AAAA-MM-DD.ndjson> [--top=15]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
const top = Number(args.find((a) => a.startsWith('--top='))?.slice(6) ?? 15);
if (!dir) {
  console.error('Uso: node scripts/eval/aprendizado/resumo.mjs <pasta> [--top=15]');
  process.exit(2);
}

const blocks = [];
const observations = [];
const deviations = [];
const events = [];
for (const file of readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.ndjson$/.test(f))) {
  for (const text of readFileSync(join(dir, file), 'utf8').split('\n')) {
    if (!text) continue;
    const line = JSON.parse(text);
    if (Array.isArray(line)) observations.push({ row: line, block: blocks.at(-1) });
    else if (line.k === 'bloco') blocks.push(line);
    else if (line.k === 'desvio') deviations.push(line);
    else if (line.k === 'evento') events.push({ ...line, dia: file.slice(0, 10) });
  }
}

const quantile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
};
const isNoLine = (row) => row[11].includes('n');
const count = (items, keyOf) => {
  const counts = new Map();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
};
const section = (title) => console.log(`\n${title}`);

section('Gravações');
for (const b of blocks) {
  const rows = observations.filter((o) => o.block === b).map((o) => o.row);
  const perHour = b.horas > 0 ? Math.round(b.validas / b.horas) : 0;
  console.log(
    `  ${b.dia} (${b.tipo}) ${b.de}–${b.ate}  com linha ${b.validas} (${perHour}/h), sem linha ${b.semLinha}; ` +
      `erro máximo por passagem, mediana ${quantile(
        rows.flatMap((r) => [r[8], r[9]]),
        0.5,
      )} s; ` +
      `parada vista em ${rows.filter((r) => r[10] !== null).length}`,
  );
}

section('Por hora local (com linha / sem linha)');
const hourOf = (o) => `${o.block.dia} ${String(Math.floor(o.row[6] / 3600)).padStart(2, '0')}h`;
for (const [hour] of count(observations, hourOf).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const rows = observations.filter((o) => hourOf(o) === hour);
  const noLine = rows.filter((o) => isNoLine(o.row)).length;
  console.log(`  ${hour}  ${rows.length - noLine} / ${noLine}`);
}

const lines = count(
  observations.filter((o) => !isNoLine(o.row)),
  (o) => o.row[3],
);
section(`Por linha (${lines.length} linhas, as ${Math.min(top, lines.length)} maiores)`);
for (const [line, n] of lines.slice(0, top)) console.log(`  ${line}  ${n}`);

const stretches = count(observations, (o) => o.row[2]);
const atLeast = (n) => stretches.filter((s) => s[1] >= n).length;
section(
  `Por trecho (${stretches.length} trechos; ${atLeast(5)} com 5 ou mais, ${atLeast(10)} com 10 ou mais)`,
);
for (const [stretch, n] of stretches.slice(0, top)) console.log(`  ${stretch}  ${n}`);

section('Descartes por regra');
for (const rule of Object.keys(blocks[0]?.descartes ?? {})) {
  console.log(`  ${rule}  ${blocks.reduce((n, b) => n + (b.descartes[rule] ?? 0), 0)}`);
  const examples = blocks.flatMap((b) => b.exemplos[rule] ?? []);
  for (const example of examples.slice(0, 3)) console.log(`      ${example}`);
}

section(
  `Saídas do trajeto com volta: ${deviations.length}; sem volta: ${blocks.reduce((n, b) => n + b.saiuSemVoltar, 0)}`,
);
for (const [reason, n] of count(deviations, (d) => d.motivo)) console.log(`  ${reason}  ${n}`);

section(`Eventos de desvio: ${events.length}`);
for (const e of events) {
  console.log(
    `  ${e.dia} ${e.primeiro}–${e.ultimo}  ${e.linha} ${e.sentido} (trajeto ${e.trajeto}): ${e.doPonto.nome} → ${e.aoPonto.nome}`,
  );
  console.log(
    `      leitura ${e.leitura}; carros ${e.carros.join(', ')}; segundos ${e.segundos.map((s) => s ?? '?').join(', ')}; ` +
      `pontos pulados ${e.pulados.length}; passagens normais antes ${e.normaisAntes}, depois ${e.normaisDepois}; ` +
      `outros na via: linhas ${e.outrasLinhas.join(', ') || 'nenhuma'}, sem linha ${e.passagensSemLinha}`,
  );
}
