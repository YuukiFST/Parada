// Engine precision, read from the two reports the engine already prints:
//   - `vitest run src/engine src/data/network.test.ts --silent=false` with PARADA_TIMING=1: the
//     deterministic simulator (seed 7), the 450-vehicle views() timing and the network decode
//     timing (src/engine/sim/metrics.test.ts, src/engine/perf.test.ts, src/data/network.test.ts).
//     The two wall-clock checks run only here, where the machine is idle, never in the parallel
//     unit run. A text
//     report: its rows are parsed by label, and a missing row is an error, never a silent zero.
//   - `node scripts/eval/replay.ts --json`: the newest committed recording in fixtures/live, scored
//     against itself. The ratchet takes the held-out column (last third of the recording), the one
//     the engine is not tuned on; a missing or null field is an error too.
//   - `node scripts/eval/linha.ts --only=night --json`: line attribution of buses the feed reports
//     without a line, on the night recording, against the committed operator labels.
//   - `node scripts/eval/linha.ts --only=half --json`: the same by day, on the recording with half
//     the reported lines hidden and the line memory served that morning.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { INVARIANT_RECORDINGS, INVARIANTS } from '../metrics.mjs';
import { ROOT } from './paths.mjs';

function exec(args) {
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', PARADA_TIMING: '1' },
  });
  if (r.error) throw r.error;
  return { status: r.status, stdout: r.stdout, out: `${r.stdout}${r.stderr}` };
}

function need(re, text, what) {
  const m = re.exec(text);
  if (!m) throw new Error(`engine report: row not found (${what}): ${re}`);
  return m;
}

export function measureEngine() {
  const vt = exec([
    path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs'),
    'run',
    'src/engine',
    'src/data/network.test.ts',
    '--silent=false',
  ]);
  const failed = Number(/Tests\s+(?:(\d+) failed)?/.exec(vt.out)?.[1] ?? 0);
  if (vt.status !== 0 && failed === 0)
    throw new Error(
      `vitest src/engine src/data/network.test.ts exited ${vt.status} without a test failure:\n${vt.out.slice(-1500)}`,
    );
  const simPos = need(/^position \(m\)\s*\|\s*(\d+) \/ (\d+)/m, vt.out, 'sim position');
  const simEta = (label) =>
    need(
      new RegExp(`^ETA ${label}\\s*\\(s, n=\\d+\\s*\\)\\|\\s*(\\d+) / (\\d+)`, 'm'),
      vt.out,
      `sim ETA ${label}`,
    );
  const views = need(/^perf: views\(\) ([\d.]+) ms avg/m, vt.out, 'views() timing');

  const replay = (file) => {
    const rp = exec(['scripts/eval/replay.ts', ...(file ? [file] : []), '--json']);
    if (rp.status !== 0)
      throw new Error(`replay.ts ${file ?? ''} exited ${rp.status}:
${rp.out.slice(-1500)}`);
    return JSON.parse(rp.stdout);
  };
  const fieldOf = (report, what) => (path) => {
    const v = path.split('.').reduce((o, k) => o?.[k], report);
    if (typeof v !== 'number') throw new Error(`replay.ts --json${what}: no number at ${path}`);
    return v;
  };
  const report = replay(null);
  const field = fieldOf(report, '');
  // Rider-visible invariants of every listed recording; a missing field is an error, never 0.
  const invariants = {};
  for (const r of INVARIANT_RECORDINGS) {
    const same = path.basename(r.file) === report.recording;
    const inv = fieldOf(same ? report : replay(r.file), ` ${r.file}`);
    for (const i of INVARIANTS) {
      const v = inv(`invariants.${i.path}`);
      invariants[`inv_${r.label}.${i.key}`] = i.pct ? v * 100 : v;
    }
  }
  // Line attribution at night (no bus labelled by the feed), against operator labels.
  const ln = exec(['scripts/eval/linha.ts', '--only=night', '--json']);
  if (ln.status !== 0)
    throw new Error(`linha.ts exited ${ln.status}:
${ln.out.slice(-1500)}`);
  const night = fieldOf(JSON.parse(ln.stdout), ' (linha.ts)');
  const lh = exec(['scripts/eval/linha.ts', '--only=half', '--json']);
  if (lh.status !== 0)
    throw new Error(`linha.ts --only=half exited ${lh.status}:
${lh.out.slice(-1500)}`);
  const half = fieldOf(JSON.parse(lh.stdout), ' (linha.ts --only=half)');
  const round = (x) => Math.round(x * 10000) / 100;
  const pct = (path) => round(night(path));
  const pos = (q) => field(`position_render.trajeto_engine.held_out.${q}`);
  const eta = (label) => field(`eta.${label}.engine.held_out.p90`);
  return {
    position_p50_m: pos('p50'),
    position_p90_m: pos('p90'),
    eta_2min_p90_s: eta('2 min'),
    eta_5min_p90_s: eta('5 min'),
    eta_10min_p90_s: eta('10 min'),
    sim_position_p90_m: Number(simPos[2]),
    sim_eta_2min_p90_s: Number(simEta('2 min')[2]),
    sim_eta_5min_p90_s: Number(simEta('5 min')[2]),
    sim_eta_10min_p90_s: Number(simEta('10 min')[2]),
    views_450_ms: Number(views[1]),
    vitest_failed: failed,
    infer_night_same_line_pct: pct('night.same'),
    infer_night_wrong_line_pct: pct('night.wrong'),
    infer_night_zero_line_pct: pct('night.lineSnapsZero'),
    infer_day_same_line_pct: round(half('day_half.same')),
    infer_day_wrong_line_pct: round(half('day_half.wrong')),
    infer_day_zero_line_pct: round(half('day_half.lineSnapsZero')),
    ...invariants,
  };
}
