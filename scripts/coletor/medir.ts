/**
 * Local cost of the collector, from recorded minutes: the wall clock of one cron run, without the
 * time inside SQLite (D1 runs elsewhere) and without network. Each cold sample is a new process:
 * global scope first, then one run over the stored state. Node's own lazy modules (Response,
 * streams) are loaded before the clock starts. Numbers of this machine, not of Cloudflare.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { warmUp } from '../../coletor/aquecer';
import { TEXT, readText, textOf, writeText } from '../../coletor/banco';
import { decodeMinute, encodeMinute } from '../../coletor/minuto';
import { onRequest } from '../../functions/api/ritmo';
import { ROOT } from '../eval/aprendizado/rede';
import type { PackedRoads } from '../../coletor/rede';
import { buildPackedRoads } from './rede';
import { recordedMinutes, startReplay, type RecordedMinute, type Replay } from './reprise';

const RECORDING = 'fixtures/live/vehicles-2026-12-05.ndjson';

const at = (values: number[], q: number): number =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]!;
const summary = (values: number[]): string =>
  `p50 ${at(values, 0.5).toFixed(1)}  p99 ${at(values, 0.99).toFixed(1)} ms (${values.length} amostras)`;

/** The recorded fleet `times` over, under other ids. */
function grow(m: RecordedMinute, times: number): RecordedMinute {
  const payload = JSON.parse(m.text) as { vehicles: { id: string }[] };
  const copies = Array.from({ length: times }, (_, k) =>
    payload.vehicles.map((v) => ({ ...v, id: k ? `${v.id}${k}` : v.id })),
  );
  return { ...m, text: JSON.stringify({ ...payload, vehicles: copies.flat() }) };
}

/** Minutes the recording keeps its lines before `unlabelled` takes them away. */
const LABELLED_MINUTES = 5;

/** The evening case: the source stops reporting lines, so every bus seen before is followed. */
function unlabelled(m: RecordedMinute, k: number): RecordedMinute {
  if (k < LABELLED_MINUTES) return m;
  const payload = JSON.parse(m.text) as { vehicles: Record<string, unknown>[] };
  for (const v of payload.vehicles) {
    delete v.route;
    delete v.routeId;
    delete v.patternId;
    delete v.headsign;
  }
  return { ...m, text: JSON.stringify(payload) };
}

/** Milliseconds of `run`, less those spent in the replay's database. */
async function timed(replay: Replay, run: () => Promise<unknown>): Promise<number> {
  const { db } = replay.deps;
  let inDb = 0;
  replay.deps.db = {
    prepare: (sql) => db.prepare(sql),
    batch(statements) {
      const start = performance.now();
      const result = db.batch(statements);
      inDb += performance.now() - start;
      return result;
    },
  };
  const start = performance.now();
  await run();
  const ms = performance.now() - start - inDb;
  replay.deps.db = db;
  return ms;
}

async function loadNodeModules(): Promise<void> {
  await new Response('{}').json();
  AbortSignal.timeout(1);
  await decodeMinute(await encodeMinute({ at: 0, positions: [] }));
}

/**
 * One cold run, in a child process: prints startup, warm-up and run milliseconds. The state of the
 * minute before comes from `stateFile`, since replaying it here would warm the code.
 */
export async function coldRun(stateFile: string, warm: boolean): Promise<void> {
  const state = JSON.parse(readFileSync(stateFile, 'utf8')) as ColdState;
  const { packed, trails, memory, minute } = state;
  let start = performance.now();
  const replay = startReplay(packed);
  const startup = performance.now() - start;
  await replay.deps.db.batch([
    writeText(replay.deps.db, TEXT.trails, trails),
    writeText(replay.deps.db, TEXT.memory, memory),
  ]);
  start = performance.now();
  if (warm) warmUp(replay.deps.roads);
  const warmup = performance.now() - start;
  await loadNodeModules();
  console.log(startup, warmup, await timed(replay, () => replay.minute(minute)));
}

interface ColdState {
  packed: PackedRoads;
  trails: string;
  memory: string;
  minute: RecordedMinute;
}

export async function measure(): Promise<void> {
  const packed = buildPackedRoads();
  const minutes = recordedMinutes(RECORDING);
  for (const times of [1, 2, 3]) {
    const fleet = minutes.map((m) => grow(m, times));
    const warm: number[] = [];
    const bytes: number[] = [];
    let replay = startReplay(packed);
    for (let pass = 0; pass < 5; pass++) {
      replay = startReplay(packed);
      for (const m of fleet) {
        let log: Awaited<ReturnType<typeof replay.minute>> | null = null;
        const ms = await timed(replay, async () => (log = await replay.minute(m)));
        if (pass > 0) warm.push(ms);
        // The first row holds the whole fleet; the others only what changed.
        if (pass === 0 && m !== fleet[0]) bytes.push(log!.bytes!);
      }
    }
    const state = textOf(await readText(replay.deps.db, TEXT.trails).all())!;
    const row = bytes.reduce((a, b) => a + b, 0) / bytes.length;
    console.log(`\nfrota × ${times} (${times * 310} ônibus)`);
    console.log(`  isolate quente: ${summary(warm)}`);
    console.log(
      `  linha: ${Math.round(row)} B; ${((row * 1440) / 1e6).toFixed(1)} MB/dia; 35 dias ${((row * 1440 * 35) / 1e6).toFixed(0)} MB; estado ${Math.round(state.length / 1000)} kB`,
    );
    if (times > 1) continue;
    await coldSamples(packed, minutes, 0);
    await endpointBytes(replay, minutes.at(-1)!);
    await unlabelledSamples(packed, minutes.map(unlabelled));
  }
}

/** Only the minutes without lines are sampled. */
async function unlabelledSamples(packed: PackedRoads, minutes: RecordedMinute[]): Promise<void> {
  const warm: number[] = [];
  let replay = startReplay(packed);
  for (let pass = 0; pass < 5; pass++) {
    replay = startReplay(packed);
    for (const [k, m] of minutes.entries()) {
      const ms = await timed(replay, () => replay.minute(m));
      if (pass > 0 && k >= LABELLED_MINUTES) warm.push(ms);
    }
  }
  const state = textOf(await readText(replay.deps.db, TEXT.trails).all())!;
  const followed = (JSON.parse(state) as { follows?: unknown[] }).follows?.length ?? 0;
  console.log(`\nsem linha depois de ${LABELLED_MINUTES} min (${followed} ônibus seguidos no fim)`);
  console.log(`  isolate quente: ${summary(warm)}`);
  await coldSamples(packed, minutes, LABELLED_MINUTES);
}

async function coldSamples(
  packed: PackedRoads,
  minutes: RecordedMinute[],
  from: number,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'parada-coletor-'));
  const files: string[] = [];
  const replay = startReplay(packed);
  for (const [k, minute] of minutes.entries()) {
    const trails = textOf(await readText(replay.deps.db, TEXT.trails).all());
    const memory = textOf(await readText(replay.deps.db, TEXT.memory).all());
    if (trails && k >= from) {
      files.push(join(dir, `${k}.json`));
      const cold: ColdState = { packed, trails, memory: memory ?? '{"at":0,"m":{}}', minute };
      writeFileSync(files.at(-1)!, JSON.stringify(cold));
    }
    await replay.minute(minute);
  }
  for (const warm of [false, true]) {
    const samples = files.map((file) => {
      const code = `await import('./scripts/eval/aprendizado/hooks.mjs'); await (await import('./scripts/coletor/medir.ts')).coldRun(${JSON.stringify(file)}, ${warm})`;
      const args = ['--no-warnings', '--input-type=module', '-e', code];
      const out = execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
      return out.trim().split(' ').map(Number);
    });
    const start = at(
      samples.map((s) => s[0]! + s[1]!),
      0.5,
    );
    console.log(
      `  isolate novo, ${warm ? 'com' : 'sem'} aquecimento: ${summary(samples.map((s) => s[2]!))}; início ${start.toFixed(0)} ms`,
    );
  }
  rmSync(dir, { recursive: true });
}

async function endpointBytes(replay: Replay, last: RecordedMinute): Promise<void> {
  const lines = [...new Set(last.vehicles.flatMap((v) => (v.r && v.p ? [v.r] : [])))];
  const realNow = Date.now;
  Date.now = () => last.at;
  for (const n of [1, 10]) {
    const sizes: [number, number][] = [];
    for (let k = 0; k + n <= lines.length; k += n) {
      const url = `https://x/api/ritmo?linhas=${lines.slice(k, k + n).join(',')}`;
      const res = await onRequest({ request: new Request(url), env: { BANCO: replay.deps.db } });
      const body = await res.text();
      sizes.push([body.length, gzipSync(body).length]);
    }
    const p = (i: 0 | 1, q: number): number =>
      at(
        sizes.map((s) => s[i]),
        q,
      );
    console.log(
      `  /api/ritmo, ${n} linha(s): ${p(0, 0.5)} B, gzip p50 ${p(1, 0.5)} B, maior ${p(1, 1)} B`,
    );
  }
  Date.now = realNow;
}
