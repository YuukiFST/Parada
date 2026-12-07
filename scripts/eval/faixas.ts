/**
 * The range of minutes a live prediction shows (src/state/etaRange.ts), fitted on recordings and
 * checked on others. Method and current numbers: docs/avaliacao-previsoes.md, "Faixa na tela".
 *
 *   pnpm eval:faixas [recording or folder ...]   calibration of the committed table
 *   pnpm eval:faixas a b c --validar             fits without each recording, tests on it
 *   pnpm eval:faixas a b c --gravar              refits and rewrites src/state/faixas.ts
 *   pnpm eval:faixas --check                     fails when the table leaves its target on the fixtures
 *
 * Every path is a recording (or a folder of them, read as one timeline). Each arrival counts twice:
 * as the engine that followed the fleet predicted it, and as a phone that opened the app just then.
 */
import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Faixa } from '../../src/state/faixas';
import { FAIXAS, rangeIn, root } from './previsoes/app.ts';
import { pairsOf, share } from './previsoes/pares.ts';
import { opened, today } from './previsoes/predictors.ts';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    validar: { type: 'boolean', default: false },
    gravar: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
  },
});
const LIVE = join(root, 'fixtures/live');
const FIXTURES = ['vehicles-2026-12-05.ndjson', 'vehicles-2026-12-05-b.ndjson'].map((f) =>
  join(LIVE, f),
);

type Level = keyof typeof FAIXAS;
type Table = Record<Level, Faixa>;
const LEVELS: readonly Level[] = ['normal', 'baixa'];

interface Sample {
  level: Level;
  /** The engine that followed the fleet, or a phone that just opened the app. */
  who: 'aquecido' | 'recém-aberto';
  said: number;
  real: number;
  trip: string;
}

/** Missing the bus is worse than waiting: fewer arrivals may fall before the range than after it. */
const MAX_BEFORE = 0.08;
const MAX_AFTER = 0.12;
/** A single number stands while at most this many buses come a minute or more before it... */
const SINGLE_EARLY = 0.05;
/** ...and at most this many two minutes or more after it. */
const SINGLE_LATE = 0.2;
/** Target share of arrivals inside the range, and how far one horizon may stray from it. */
const TARGET = [0.75, 0.85] as const;
const HORIZON_SLACK = 0.07;
const MIN_TRIPS = 30;

/** Minutes said on screen: one knot of the table per bin, at its middle. */
const BINS: Record<Level, readonly (readonly [number, number])[]> = {
  normal: [
    [2, 4],
    [4, 6],
    [6, 8],
    [8, 10],
    [10, 13],
    [13, 17],
    [17, 23],
    [23, 35],
  ],
  // About 4 % of the predictions: wider bins.
  baixa: [
    [0, 3],
    [3, 6],
    [6, 12],
    [12, 24],
  ],
};

async function samplesOf(path: string): Promise<Sample[]> {
  const out: Sample[] = [];
  for (const p of await pairsOf([path], [today, opened(0)])) {
    const level = p.trust === 'baixa' ? 'baixa' : 'normal';
    (['aquecido', 'recém-aberto'] as const).forEach((who, i) => {
      const said = p.said[i];
      if (said != null) out.push({ level, who, said, real: p.real, trip: p.trip });
    });
  }
  return out;
}

const within = (list: readonly Sample[], lo: number, hi: number): Sample[] =>
  list.filter((s) => s.said >= lo * 60 && s.said < hi * 60);

/** Smallest margin (s, in steps of 5) that leaves at most `max` of the bin outside on that side. */
function margin(list: readonly Sample[], max: number, outside: (s: Sample, m: number) => boolean) {
  let m = 0;
  while (m < 3600 && share(list, (s) => outside(s, m)) > max) m += 5;
  return m;
}

function fitLevel(all: readonly Sample[], level: Level): Faixa {
  const mine = all.filter((s) => s.level === level);
  let fromMin = 0;
  for (; fromMin < 10; fromMin++) {
    const m = fromMin * 60;
    const list = within(mine, fromMin, fromMin + 1);
    if (share(list, (s) => s.real < m - 60) > SINGLE_EARLY) break;
    if (share(list, (s) => s.real >= m + 120) > SINGLE_LATE) break;
  }
  let early = 0;
  let late = 0;
  const knots = BINS[level].flatMap(([lo, hi]): [number, number, number][] => {
    const list = within(mine, lo, hi);
    if (new Set(list.map((s) => s.trip)).size < MIN_TRIPS) return [];
    // Rounded to whole minutes as the screen does, and never narrower than a nearer horizon.
    early = Math.max(
      early,
      margin(list, MAX_BEFORE, (s, m) => s.real < Math.floor((s.said - m) / 60) * 60),
    );
    late = Math.max(
      late,
      margin(list, MAX_AFTER, (s, m) => s.real > Math.ceil((s.said + m) / 60) * 60),
    );
    return [[((lo + hi) / 2) * 60, early, late]];
  });
  return { fromSec: fromMin * 60, knots };
}

const fit = (all: readonly Sample[]): Table => ({
  normal: fitLevel(all, 'normal'),
  baixa: fitLevel(all, 'baixa'),
});

interface Calibration {
  label: string;
  n: number;
  trips: number;
  inside: number;
  before: number;
  /** A minute or more before the range, and before the single number it replaces. */
  missedRange: number;
  missedNumber: number;
  widthMin: number;
}

function calibrate(table: Table, list: readonly Sample[], label: string): Calibration {
  const rows = list.flatMap((s) => {
    const r = rangeIn(table[s.level], s.said);
    return r ? [{ ...s, low: r.lowMin * 60, high: r.highMin * 60 }] : [];
  });
  return {
    label,
    n: rows.length,
    trips: new Set(rows.map((r) => r.trip)).size,
    inside: share(rows, (r) => r.real >= r.low && r.real <= r.high),
    before: share(rows, (r) => r.real < r.low),
    missedRange: share(rows, (r) => r.real < r.low - 60),
    missedNumber: share(rows, (r) => r.real < Math.floor(r.said / 60) * 60 - 60),
    widthMin: rows.reduce((a, r) => a + r.high - r.low, 0) / rows.length / 60,
  };
}

const HORIZONS = [
  [0, 5],
  [5, 10],
  [10, 20],
  [20, 60],
] as const;

function calibrations(table: Table, all: readonly Sample[]): Calibration[] {
  const normal = all.filter((s) => s.level === 'normal');
  const by = (who: Sample['who']): Sample[] => normal.filter((s) => s.who === who);
  return [
    calibrate(table, normal, 'confiável e aproximada'),
    ...HORIZONS.map(([lo, hi]) => calibrate(table, within(normal, lo, hi), `  ${lo}–${hi} min`)),
    calibrate(table, by('aquecido'), '  aquecido'),
    calibrate(table, by('recém-aberto'), '  recém-aberto'),
    calibrate(
      table,
      all.filter((s) => s.level === 'baixa'),
      'incerta',
    ),
  ];
}

const pct = (x: number): string => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : '–');

const print = (title: string, rows: readonly Calibration[]): void => {
  console.log(
    `\n${title}\n                            n viagens  dentro   antes | ≥1 min antes: número → faixa | largura`,
  );
  for (const r of rows)
    console.log(
      `${r.label.padEnd(23)}${String(r.n).padStart(6)}${String(r.trips).padStart(8)}${pct(r.inside).padStart(8)}${pct(r.before).padStart(8)} | ${pct(r.missedNumber).padStart(12)} → ${pct(r.missedRange).padEnd(13)} | ${r.widthMin.toFixed(1)} min`,
    );
};

function source(table: Table, names: string[], all: readonly Sample[]): string {
  const of = (l: Level): string =>
    `{\n    fromSec: ${table[l].fromSec},\n    knots: [\n${table[l].knots.map((k) => `      [${k.join(', ')}],\n`).join('')}    ],\n  }`;
  return `/**
 * Generated by \`pnpm eval:faixas --gravar\`; do not edit.
 * Recordings: ${names.join(', ')}.
 * ${all.length} predictions of ${new Set(all.map((s) => s.trip)).size} trips, ${new Date().toLocaleDateString('sv')}.
 */
export interface Faixa {
  /** Predictions shorter than this show one number. */
  fromSec: number;
  /** Predicted seconds, then the seconds the range takes off it and adds to it. */
  knots: readonly (readonly [sec: number, early: number, late: number])[];
}

/** By trust on screen: \`baixa\` is "previsão incerta", \`normal\` every other live prediction. */
export const FAIXAS: Record<'normal' | 'baixa', Faixa> = {
  normal: ${of('normal')},
  baixa: ${of('baixa')},
};
`;
}

const paths = positionals.length ? positionals : FIXTURES;
const sets: Sample[][] = [];
for (const p of paths) sets.push(await samplesOf(p));
const all = sets.flat();

if (opt.validar) {
  paths.forEach((p, i) => {
    const table = fit(sets.filter((_, j) => j !== i).flat());
    print(
      `prova em ${basename(p)}, ajuste sem ela (faixa a partir de ${table.normal.fromSec / 60} min)`,
      calibrations(table, sets[i]!),
    );
  });
} else if (opt.gravar) {
  const table = fit(all);
  if (LEVELS.some((l) => table[l].knots.length === 0)) throw new Error('too few trips to fit');
  const file = join(root, 'src/state/faixas.ts');
  writeFileSync(
    file,
    source(
      table,
      paths.map((p) => basename(p)),
      all,
    ),
  );
  print(`${file} (as mesmas gravações do ajuste)`, calibrations(table, all));
} else {
  const rows = calibrations(FAIXAS, all);
  print('tabela em uso', rows);
  if (opt.check) {
    const [total, ...parts] = rows as [Calibration, ...Calibration[]];
    const off = (r: Calibration, slack: number): boolean =>
      r.inside < TARGET[0] - slack || r.inside > TARGET[1] + slack || r.before > 0.1 + slack;
    const bad = [
      ...(off(total, 0) ? [total] : []),
      ...parts.filter((r) => r.trips >= MIN_TRIPS && off(r, HORIZON_SLACK)),
    ];
    if (bad.length) {
      console.error(
        `range out of calibration: ${bad.map((r) => `${r.label.trim()} ${pct(r.inside)} inside, ${pct(r.before)} before`).join('; ')}\n` +
          'If the engine changed on purpose, run `pnpm eval:faixas <recordings> --gravar` and explain it in the commit.',
      );
      process.exitCode = 1;
    }
  }
}
