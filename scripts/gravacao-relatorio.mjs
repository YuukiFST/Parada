// Cobertura das gravações, por dia de Cuiabá (docs/gravacao.md).
// Uso: node scripts/gravacao-relatorio.mjs [--dias=7] [--pasta=DIR]
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  cuiabaTime,
  dayBytes,
  dayStart,
  listDays,
  listHours,
  readLines,
  SOURCE_PERIOD_MS,
} from './gravacoes.ts';

const DAY_MS = 24 * 3600_000;
const TARGET = 0.95;

const { values: flags } = parseArgs({
  options: {
    dias: { type: 'string', default: '0' },
    pasta: { type: 'string', default: join(import.meta.dirname, '../gravacoes') },
  },
});
const days = listDays(flags.pasta).slice(-Number(flags.dias));
if (days.length === 0) {
  console.log(`Nenhuma gravação em ${flags.pasta}`);
  process.exit(0);
}

const stats = new Map();
function statsOf(day) {
  let s = stats.get(day);
  if (!s) {
    s = { captured: 0, missed: 0, lostMs: 0, gaps: new Map(), sourceMs: 0, sourceGaps: 0 };
    Object.assign(s, { buses: new Set(), positions: 0, withLine: 0, damaged: 0 });
    stats.set(day, s);
  }
  return s;
}

/** Splits a silence over the days it crosses, its lost updates in proportion. */
function addGap(gap) {
  for (let from = gap.from; from < gap.to;) {
    const day = cuiabaTime(from).slice(0, 10);
    const to = Math.min(gap.to, dayStart(day) + DAY_MS);
    const s = statsOf(day);
    if (gap.ours) {
      s.lostMs += to - from;
      s.missed += (gap.missed * (to - from)) / (gap.to - gap.from);
      s.gaps.set(gap.reason, (s.gaps.get(gap.reason) ?? 0) + 1);
    } else {
      s.sourceMs += to - from;
      s.sourceGaps++;
    }
    from = to;
  }
}

let first = null;
let last = null;
let explained = false;
for (const day of days) {
  for (const file of listHours(flags.pasta, day)) {
    const { lines, damaged } = await readLines(file);
    if (damaged) statsOf(day).damaged++;
    for (const text of lines) {
      const { payload, gap } = JSON.parse(text);
      if (gap) {
        addGap(gap);
        first ??= gap.from;
        explained = true;
        continue;
      }
      const at = Date.parse(payload.updatedAt);
      // A silence no gap line explains (an hour deleted by hand) still counts as ours.
      if (last !== null && !explained && at - last > 1.5 * SOURCE_PERIOD_MS) {
        const missed = Math.round((at - last) / SOURCE_PERIOD_MS) - 1;
        addGap({ from: last, to: at, missed, ours: true, reason: 'sem registro' });
      }
      explained = false;
      first ??= at;
      last = at;
      const s = statsOf(cuiabaTime(at).slice(0, 10));
      s.captured++;
      for (const v of payload.vehicles) {
        s.buses.add(v.id);
        s.positions++;
        if (v.routeId) s.withLine++;
      }
    }
  }
}

const number = (x, decimals = 0) => x.toFixed(decimals).replace('.', ',');
const percent = (part, whole) => (whole > 0 ? `${number((100 * part) / whole, 1)} %` : 'sem dados');
const hours = (ms) => number(ms / 3600_000, 2);

for (const [day, s] of [...stats].sort(([a], [b]) => a.localeCompare(b))) {
  const start = Math.max(dayStart(day), first);
  const end = Math.min(dayStart(day) + DAY_MS, Math.max(last ?? 0, start));
  const expected = s.captured + s.missed;
  const ok = expected > 0 && s.captured / expected >= TARGET;
  const gapCount = [...s.gaps.values()].reduce((a, b) => a + b, 0);
  console.log(`\n${day}  (${cuiabaTime(start).slice(11, 16)} a ${cuiabaTime(end).slice(11, 16)})`);
  console.log(`  horas cobertas      ${hours(Math.max(0, end - start - s.lostMs))} de 24`);
  console.log(
    `  ciclos capturados   ${s.captured} de ${number(expected)} (${percent(s.captured, expected)}), ` +
      `meta de 95 %: ${ok ? 'sim' : 'NÃO'}`,
  );
  console.log(`  lacunas nossas      ${gapCount}, somando ${hours(s.lostMs)} h`);
  for (const [reason, n] of s.gaps) console.log(`    ${n} x ${reason}`);
  console.log(`  fonte sem publicar  ${s.sourceGaps}, somando ${hours(s.sourceMs)} h`);
  const coveredMs = Math.max(0, end - start - s.lostMs);
  if (s.captured > 1)
    console.log(
      `  ritmo da fonte      uma atualização a cada ${number(coveredMs / s.captured / 1000, 1)} s`,
    );
  console.log(`  ônibus vistos       ${s.buses.size}`);
  console.log(`  posições com linha  ${percent(s.withLine, s.positions)}`);
  console.log(`  em disco            ${number(dayBytes(flags.pasta, day) / 1e6, 1)} MB`);
  if (s.damaged) console.log(`  ARQUIVOS DANIFICADOS: ${s.damaged} (lido até o dano)`);
}
