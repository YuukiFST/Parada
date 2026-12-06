#!/usr/bin/env node
// Performance ratchet of Parada (modelled on the toolkit's decision 0048, with this product's metrics).
//
//   pnpm perf            measure (5 rounds) and print median [min–max] per metric
//   pnpm perf --check    measure and compare with .perf/baselines.json; exit 1 on a regression
//   pnpm perf --update   measure and rewrite .perf/baselines.json with this run
//   --rounds N           rounds per metric group (default 5)
//   --only build,load,ttu,runtime,engine,data   restrict the groups (a partial --update keeps the others)
//
// One round = a fresh production build, its sizes, the load at three network profiles, a fresh
// measurement-only build with the fakes and the runtime journey on 450 fake buses, and the engine
// reports. Rounds are full passes in sequence, so slow drift on the machine
// spreads over every group instead of landing on one. The data group (bytes per five-minute rider
// session, measure/data.mjs) runs once per invocation, after the rounds: its sessions take five
// real minutes and their bytes do not depend on the machine.
// Exit codes: 0 pass, 1 regression, 2 measurement or usage error. Details in .perf/README.md.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  launch,
  measureLoad,
  measureRuntime,
  measureTimeToUsable,
  PROFILES,
  RUNTIME_SCENARIOS,
} from './measure/browser.mjs';
import { build, buildData, buildFakes, sizes } from './measure/build.mjs';
import { launchData, measureData, TRIP_CLOCK } from './measure/data.mjs';
import { measureEngine } from './measure/engine.mjs';
import { DIST, DIST_DATA, DIST_FAKES, PERF } from './measure/paths.mjs';
import { startServer } from './measure/server.mjs';
import { METRICS } from './metrics.mjs';

const BASELINE = path.join(PERF, 'baselines.json');
const LATEST = path.join(PERF, 'runs', 'latest.json');
const GROUPS = ['build', 'load', 'ttu', 'runtime', 'engine', 'data'];
// Timing depends on the machine; bytes and engine precision do not.
const MACHINE_BOUND = new Set(['load', 'ttu', 'runtime']);

function args(argv) {
  const o = { mode: 'measure', rounds: 5, only: GROUPS };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') o.mode = 'check';
    else if (a === '--update') o.mode = 'update';
    else if (a === '--rounds') o.rounds = Number(argv[++i]);
    else if (a === '--only') o.only = String(argv[++i]).split(',');
    else throw new Error(`unknown argument ${a}`);
  }
  if (!Number.isInteger(o.rounds) || o.rounds < 1)
    throw new Error('--rounds needs a positive integer');
  const bad = o.only.filter((g) => !GROUPS.includes(g));
  if (bad.length) throw new Error(`unknown group(s): ${bad.join(', ')}`);
  return o;
}

function environment() {
  const env = {
    platform: os.platform(),
    arch: os.arch(),
    cpu: os.cpus()[0]?.model.trim(),
    cores: os.cpus().length,
    memGB: Math.round(os.totalmem() / 2 ** 30),
  };
  return {
    ...env,
    key: createHash('sha256').update(JSON.stringify(env)).digest('hex').slice(0, 12),
  };
}

const groupOf = (id) => id.split('.')[0];

function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { median, min: s[0], max: s.at(-1), samples: xs };
}

const round = (x) => (Math.abs(x) >= 100 ? Math.round(x) : Math.round(x * 100) / 100);

async function measure(opts) {
  const samples = {};
  const push = (prefix, obj) => {
    for (const [k, v] of Object.entries(obj)) (samples[`${prefix}.${k}`] ??= []).push(v);
  };
  const needBuild = ['build', 'load', 'ttu'].some((g) => opts.only.includes(g));
  const needServer = opts.only.includes('load') || opts.only.includes('ttu');
  for (let r = 1; r <= opts.rounds; r++) {
    const log = (what) => process.stderr.write(`round ${r}/${opts.rounds}: ${what}\n`);
    if (needBuild) {
      log('build');
      build();
      if (opts.only.includes('build')) push('build', sizes());
    }
    if (opts.only.includes('runtime')) {
      log('build (fakes)');
      buildFakes();
    }
    if (needServer || opts.only.includes('runtime')) {
      const server = needServer ? await startServer(DIST) : null;
      const fakes = opts.only.includes('runtime') ? await startServer(DIST_FAKES) : null;
      const browser = await launch();
      try {
        if (opts.only.includes('load')) {
          for (const p of Object.keys(PROFILES)) {
            log(`load ${p}`);
            const { requests_to_shell, ...t } = await measureLoad(browser, server.url, p);
            push(`load.${p}`, t);
            if (p === 'unthrottled') push('load', { requests_to_shell });
          }
        }
        if (opts.only.includes('ttu')) {
          log('time to usable (slow 4G)');
          push('ttu', await measureTimeToUsable(browser, server.url));
        }
        if (opts.only.includes('runtime')) {
          log('runtime');
          push('runtime', await measureRuntime(browser, fakes.url));
          for (const [name, sc] of Object.entries(RUNTIME_SCENARIOS)) {
            log(`runtime ${name}`);
            push(`runtime.${name}`, await measureRuntime(browser, fakes.url, sc));
          }
        }
      } finally {
        await browser.close();
        await server?.close();
        await fakes?.close();
      }
    }
    if (opts.only.includes('engine')) {
      log('engine');
      push('engine', measureEngine());
    }
  }
  if (opts.only.includes('data')) {
    process.stderr.write('data: twelve five-minute sessions side by side (about 5.5 min)\n');
    buildData();
    const clockOffsetMs = TRIP_CLOCK - Date.now();
    const server = await startServer(DIST_DATA, { vehicles: 'replay' });
    const trips = await startServer(DIST_DATA, { vehicles: 'replay', clockOffsetMs });
    const browser = await launchData();
    try {
      push('data', await measureData(browser, server, trips, clockOffsetMs));
    } finally {
      await browser.close();
      await server.close();
      await trips.close();
    }
  }
  const metrics = {};
  for (const m of METRICS) {
    if (!opts.only.includes(groupOf(m.id))) continue;
    const xs = samples[m.id];
    if (!xs) throw new Error(`${m.id}: no samples (the measurement did not report it)`);
    metrics[m.id] = stats(xs.map(round));
  }
  return metrics;
}

function table(rows, header) {
  const w = header.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (r) => r.map((c, i) => String(c).padEnd(w[i])).join('  ');
  return [line(header), line(w.map((n) => '-'.repeat(n))), ...rows.map(line)].join('\n');
}

const fmtRange = (s) => `${s.median} [${s.min}–${s.max}]`;

function compare(base, current, env) {
  const rows = [];
  let regressions = 0;
  const sameMachine = base.env?.key === env.key;
  if (!sameMachine) {
    process.stderr.write(
      `baseline from another machine (${base.env?.cpu ?? '?'}); timing metrics are reported, not gated\n`,
    );
  }
  for (const m of METRICS) {
    const cur = current[m.id];
    if (!cur) continue;
    const b = base.metrics[m.id];
    if (!b) {
      rows.push([m.id, m.unit, '—', fmtRange(cur), '—', '—', 'new']);
      continue;
    }
    const delta = m.better === 'lower' ? cur.median - b.median : b.median - cur.median; // > 0 is worse
    const gated = sameMachine || !(m.machine || MACHINE_BOUND.has(groupOf(m.id)));
    let verdict = 'ok';
    if (m.record) verdict = 'recorded';
    else if (delta > b.tolerance) verdict = gated ? 'REGRESSION' : 'worse (not gated)';
    else if (delta < -b.tolerance) verdict = 'better';
    if (verdict === 'REGRESSION') regressions++;
    const pct = b.median
      ? ` (${delta >= 0 ? '+' : ''}${((100 * delta) / b.median).toFixed(1)}%)`
      : '';
    rows.push([
      m.id,
      m.unit,
      fmtRange(b),
      fmtRange(cur),
      `±${b.tolerance}`,
      `${round(delta)}${pct}`,
      verdict,
    ]);
  }
  console.log(
    table(rows, ['metric', 'unit', 'baseline', 'now', 'tolerance', 'worse by', 'verdict']),
  );
  return regressions;
}

async function main() {
  const opts = args(process.argv.slice(2));
  const env = environment();
  const started = Date.now();
  const current = await measure(opts);
  const run = {
    date: new Date().toISOString(),
    env,
    rounds: opts.rounds,
    seconds: Math.round((Date.now() - started) / 1000),
    metrics: current,
  };
  fs.mkdirSync(path.dirname(LATEST), { recursive: true });
  fs.writeFileSync(LATEST, `${JSON.stringify(run, null, 2)}\n`);

  if (opts.mode === 'measure') {
    const rows = METRICS.filter((m) => current[m.id]).map((m) => [
      m.id,
      m.unit,
      fmtRange(current[m.id]),
    ]);
    console.log(table(rows, ['metric', 'unit', 'median [min–max]']));
    console.log(`\n${opts.rounds} rounds in ${run.seconds} s; samples in .perf/runs/latest.json`);
    return 0;
  }
  if (opts.mode === 'update') {
    const old = fs.existsSync(BASELINE)
      ? JSON.parse(fs.readFileSync(BASELINE, 'utf8'))
      : { metrics: {} };
    const metrics = { ...old.metrics };
    for (const m of METRICS) {
      const s = current[m.id];
      if (!s) continue;
      metrics[m.id] = {
        unit: m.unit,
        better: m.better,
        median: s.median,
        min: s.min,
        max: s.max,
        tolerance: round(Math.max(s.max - s.min, m.floor)),
        samples: s.samples,
      };
    }
    fs.writeFileSync(
      BASELINE,
      `${JSON.stringify({ date: run.date, env, rounds: opts.rounds, metrics }, null, 2)}\n`,
    );
    const rows = METRICS.filter((m) => current[m.id]).map((m) => [
      m.id,
      m.unit,
      fmtRange(current[m.id]),
      `±${metrics[m.id].tolerance}`,
    ]);
    console.log(table(rows, ['metric', 'unit', 'median [min–max]', 'tolerance']));
    console.log(
      `\nbaseline written to .perf/baselines.json (${opts.rounds} rounds, ${run.seconds} s)`,
    );
    return 0;
  }
  if (!fs.existsSync(BASELINE))
    throw new Error('no .perf/baselines.json yet: run pnpm perf --update first');
  const regressions = compare(JSON.parse(fs.readFileSync(BASELINE, 'utf8')), current, env);
  console.log(
    `\n${regressions ? `✖ ${regressions} regression(s)` : '✓ no regression'} (${opts.rounds} rounds, ${run.seconds} s)`,
  );
  return regressions ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`perf: ${err instanceof Error ? err.message : err}`);
    process.exit(2);
  },
);
