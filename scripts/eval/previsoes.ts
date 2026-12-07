/**
 * The arrival scoreboard: replays fleet recordings, takes every live arrival the app would show,
 * and compares it with when the bus really passed the stop. Definitions, split and decision rule:
 * docs/avaliacao-previsoes.md. Predictor shape: ./previsoes/types.ts.
 *
 *   pnpm eval:previsoes [recording or folder ...] [--linhas] [--so-motor]
 *   pnpm eval:previsoes [recording or folder ...] --challenger <module.ts | tabela> [--por=trecho]
 *   pnpm eval:previsoes [recording or folder ...] --abertura [--salvo=<recording>] [--json]
 *   pnpm eval:previsoes --check      fails when today's numbers leave the committed pin
 *   pnpm eval:previsoes --pin        rewrites the pin (say why in the commit)
 *
 * Without a path it scores each recording of fixtures/live on its own; given paths are one
 * timeline, read as a stream. `--linhas` adds the table per line; `--so-motor` skips the
 * first-look and timetable rows. `--abertura` compares a phone that opened the app 0, 16, 32 and
 * 60 s ago with the engine that followed the fleet (with `--salvo`, also one that kept the model
 * learned from that recording); `--json` prints only the ratchet's numbers.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { root, world } from './previsoes/app.ts';
import { openMetrics, openRows, openText } from './previsoes/abertura.ts';
import { BUILT_IN, today } from './previsoes/predictors.ts';
import { duelText, pinRows, scoreText, type PinRow } from './previsoes/report.ts';
import { Score, replay, trainer } from './previsoes/run.ts';
import { makeSplit } from './previsoes/split.ts';
import { damage, instants, listRecordings, records } from './previsoes/stream.ts';
import type { Predictor } from './previsoes/types';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    challenger: { type: 'string' },
    por: { type: 'string', default: 'linha' },
    linhas: { type: 'boolean', default: false },
    'so-motor': { type: 'boolean', default: false },
    abertura: { type: 'boolean', default: false },
    salvo: { type: 'string' },
    json: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
    pin: { type: 'boolean', default: false },
  },
});

const LIVE = join(root, 'fixtures/live');
const FIXTURES = [
  ...readdirSync(LIVE)
    .filter((f) => f.endsWith('.ndjson'))
    .map((f) => join(LIVE, f)),
  join(LIVE, '2026-12-05-noite/upstream.ndjson'),
];
const PIN_RECORDING = join(LIVE, 'vehicles-2026-12-05.ndjson');
const PIN_FILE = join(root, 'scripts/eval/previsoes/pin.json');

async function baseline(paths: string[], predictors: readonly Predictor[]): Promise<Score> {
  const score = new Score(
    predictors.map((p) => p.name),
    null,
  );
  await replay(records(await listRecordings(paths)), predictors, score);
  return score;
}

async function loadChallenger(name: string): Promise<Predictor> {
  const builtIn = BUILT_IN.find((p) => p.name === name);
  if (builtIn) return builtIn;
  const m = (await import(pathToFileURL(resolve(name)).href)) as {
    default?: Predictor;
    predictor?: Predictor;
  };
  const p = m.default ?? m.predictor;
  if (typeof p?.createSession !== 'function') throw new Error(`${name}: exports no Predictor`);
  return p;
}

async function compare(paths: string[], name: string, by: 'linha' | 'trecho'): Promise<void> {
  const challenger = await loadChallenger(name);
  const files = await listRecordings(paths);
  const split = await makeSplit(instants(files));
  const score = new Score([today.name, challenger.name], by);
  const learner = challenger.createLearner?.(world) ?? null;
  const train = learner && trainer(learner);
  let learnedUntil = -Infinity;
  for (const f of split.folds) {
    if (train) await train(records(files, learnedUntil, f.trainEnd));
    learnedUntil = f.trainEnd;
    const lines = records(files, f.warmFrom, f.to);
    await replay(lines, [today, challenger], score, [null, learner], f.from, f.to);
  }
  console.log(scoreText(score, opt.linhas));
  console.log(`\n${duelText(score, split)}`);
}

/** Allowed drift per field: the larger of an absolute step and a share of the pinned value. */
const TOLERANCE: Record<Exclude<keyof PinRow, 'horizon'>, [abs: number, share: number]> = {
  n: [20, 0.05],
  p50: [5, 0.05],
  p90: [10, 0.05],
  bias: [8, 0],
  early: [0.03, 0],
  missed: [0.03, 0],
  coverage: [0.03, 0],
  noShow: [0.02, 0],
};

function drift(pinned: PinRow[], now: PinRow[]): string[] {
  const labels = (rows: PinRow[]): string => rows.map((r) => r.horizon).join(', ');
  if (labels(pinned) !== labels(now))
    return [`horizons with data: ${labels(pinned)} → ${labels(now)}`];
  return pinned.flatMap((was, i) =>
    (Object.keys(TOLERANCE) as (keyof typeof TOLERANCE)[])
      .filter((k) => {
        const [abs, share] = TOLERANCE[k];
        return Math.abs(now[i]![k] - was[k]) > Math.max(abs, share * Math.abs(was[k]));
      })
      .map((k) => `${was.horizon} ${k}: ${was[k]} → ${now[i]![k]}`),
  );
}

const started = performance.now();
if (opt.pin || opt.check) {
  const rows = pinRows(await baseline([PIN_RECORDING], [today]));
  if (opt.pin) writeFileSync(PIN_FILE, `${JSON.stringify(rows, null, 2)}\n`);
  const moved = drift(JSON.parse(readFileSync(PIN_FILE, 'utf8')) as PinRow[], rows);
  if (moved.length) {
    console.error(
      `arrival scoreboard left its pin (${basename(PIN_RECORDING)}):\n  ${moved.join('\n  ')}\n` +
        'If the engine changed on purpose, run `pnpm eval:previsoes --pin` and explain it in the commit.',
    );
    process.exitCode = 1;
  } else console.log(`arrival scoreboard: ${rows.length} horizons within the pin`);
} else if (opt.abertura) {
  const groups = positionals.length ? [positionals] : FIXTURES.map((f) => [f]);
  const { rows, modelBytes } = await openRows(groups, opt.salvo);
  if (opt.json) console.log(JSON.stringify(openMetrics(rows)));
  else console.log(openText(rows));
  if (modelBytes) console.error(`modelo salvo: ${(modelBytes / 1024).toFixed(0)} kB`);
} else if (opt.challenger !== undefined) {
  if (opt.por !== 'linha' && opt.por !== 'trecho') throw new Error('--por: linha or trecho');
  await compare(positionals.length ? positionals : FIXTURES, opt.challenger, opt.por);
} else {
  const predictors = opt['so-motor'] ? [today] : BUILT_IN;
  for (const paths of positionals.length ? [positionals] : FIXTURES.map((f) => [f])) {
    console.log(`\n== ${paths.map((p) => basename(p)).join(', ')}`);
    console.log(scoreText(await baseline(paths, predictors), opt.linhas));
  }
}
if (damage.lines || damage.files.length)
  console.error(
    `damaged: ${damage.lines} lines; corrupt files: ${damage.files.join(', ') || 'none'}`,
  );
const cpu = process.cpuUsage();
console.error(
  `${((performance.now() - started) / 1000).toFixed(1)} s, CPU ${((cpu.user + cpu.system) / 1e6).toFixed(1)} s, pico ${(process.resourceUsage().maxRSS / 1024).toFixed(0)} MB`,
);
