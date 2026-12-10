/**
 * Line attribution of buses the feed reports without a line, scored against labels.
 *
 *   node scripts/eval/linha.ts [--json] [--only=night|day|half] [--memory=server|none] [--set=k:v,...]
 *                              [--raw] [--no-timetable] [--trace=<fleet number>] [--buses]
 *
 * - night: fixtures/live/2026-12-05-noite/upstream.ndjson (the feed labelled no bus all night),
 *   scored against labels.json (operator trip assignments, scripts/eval/labels.ts). The line
 *   memory the proxy would serve at /api/memoria (src/realtime/memoria.ts) is built from the two
 *   daytime recordings, exactly as the proxy builds it from each upstream refresh, and handed to
 *   the engine once, as the client does (`--memory=none`: no memory).
 * - day: each daytime recording with every reported line hidden from the engine; the hidden
 *   line of each bus that reported one is the label. `a` cold (no memory), `b` cold, and `b`
 *   with the memory built from `a` (what a rider at 14 h would receive after a morning of labelled
 *   fixes), never from `b` itself.
 * - half: fixtures/live/2026-12-10-dia (a morning of 2026-12-10 with the /api/memoria production
 *   served just before it) with the reported line hidden from half the buses, by id hash. The
 *   rest keep theirs, so the engine applies the day rules by itself.
 *
 * Per labelled bus-snapshot (fix younger than 180 s): same line (public number), wrong line, no
 * line, not in our feed (or stale). Lines with a labelled bus but no bus of ours on them, as a
 * share of line-snapshots and as lines at zero for the whole recording. Time from trip start to
 * the first snapshot with the right line, per trip that starts during the recording (never
 * attributed = ∞, so p90 can read "never").
 *
 * Time base: the upstream `updatedAt` (server clock); the recorder's own clock ran 2 min slow.
 * Deterministic: same input, same numbers.
 */
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, gunzipSync, gzipSync } from 'node:zlib';
import type { VehicleFix } from '../../src/core/types';
import type { EncodedNetwork, EncodedSchedules } from '../../src/data/codec';
import type { InferParams } from '../../src/engine/infer';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.endsWith('.ts') &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        /* fall through */
      }
    }
    return nextResolve(specifier, context);
  },
});

const root = resolve(import.meta.dirname, '../..');
const load = async <T>(rel: string): Promise<T> =>
  (await import(pathToFileURL(join(root, rel)).href)) as T;
const { createEngine, pacePriorFromSchedules } =
  await load<typeof import('../../src/engine/index')>('src/engine/index.ts');
const { decodeNetwork, decodeSchedules, dayTypeOf } =
  await load<typeof import('../../src/data/codec')>('src/data/codec.ts');
const { slimUpstream } =
  await load<typeof import('../../src/realtime/wire')>('src/realtime/wire.ts');
const { fnvNum } = await load<typeof import('../../src/realtime/subset')>('src/realtime/subset.ts');
const memoria = await load<typeof import('../../src/realtime/memoria')>(
  'src/realtime/memoria.ts',
).catch(() => null);

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  if (!a) return null;
  return a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
};
const JSON_OUT = flag('json') !== null;
const ONLY = flag('only');
const MEMORY = (flag('memory') ?? 'server') as 'server' | 'none';
const TRACE = flag('trace');
const SET: Partial<Record<keyof InferParams, number | boolean>> = {};
for (const kv of (flag('set') ?? '').split(',').filter(Boolean)) {
  const [k, v] = kv.split(':');
  SET[k as keyof InferParams] = v === 'true' ? true : v === 'false' ? false : Number(v);
}

// ── Data ────────────────────────────────────────────────────────────────────────────────────
const net = decodeNetwork(
  JSON.parse(readFileSync(join(root, 'public/data/network.json'), 'utf8')) as EncodedNetwork,
);
const schedules = decodeSchedules(
  JSON.parse(readFileSync(join(root, 'public/data/schedules.json'), 'utf8')) as EncodedSchedules,
);
const NIGHT_DIR = join(root, 'fixtures/live/2026-12-05-noite');
const DAY_A = join(root, 'fixtures/live/vehicles-2026-12-05.ndjson');
const DAY_B = join(root, 'fixtures/live/vehicles-2026-12-05-b.ndjson');

const HALF_DIR = join(root, 'fixtures/live/2026-12-10-dia');

interface Rec {
  T: number;
  payload: unknown;
}
function loadRecs(file: string): Rec[] {
  const out: Rec[] = [];
  const raw = readFileSync(file);
  for (const l of (file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8').split('\n')) {
    if (!l.trim()) continue;
    const { payload } = JSON.parse(l) as { payload: { updatedAt?: string; vehicles?: unknown } };
    if (!payload?.vehicles || !payload.updatedAt) continue;
    out.push({ T: Date.parse(payload.updatedAt), payload });
  }
  return out.sort((a, b) => a.T - b.T);
}

const numeroOf = (lineId: string | null | undefined): string | null =>
  (lineId && net.lineById.get(lineId)?.numero) || null;

/** Upstream record → fixes not seen before; `hidden` names the buses whose assignment is stripped. */
function fixesOf(
  rec: Rec,
  lastTs: Map<string, number>,
  hidden: (id: string) => boolean,
): VehicleFix[] {
  const slim = slimUpstream(rec.payload);
  if (!slim) return [];
  const out: VehicleFix[] = [];
  for (const v of slim.v) {
    const ts = v.t * 1000;
    if (lastTs.get(v.i) === ts) continue;
    lastTs.set(v.i, ts);
    const tr = tracks.get(v.i) ?? [];
    tr.push({ t: ts, lat: v.a, lng: v.o });
    if (tr.length > 20) tr.shift();
    tracks.set(v.i, tr);
    const hide = hidden(v.i);
    out.push({
      id: v.i,
      prefixo: v.l,
      lat: v.a,
      lng: v.o,
      headingDeg: v.b,
      speedKmh: v.s,
      transmittedAt: Math.min(ts, rec.T),
      receivedAt: rec.T,
      lineId: hide ? null : v.r,
      lineNumber: hide ? null : v.n,
      trajetoId: hide ? null : v.p,
      sentido: hide ? null : v.d === 0 ? 'ida' : v.d === 1 ? 'volta' : null,
      progressPct: null,
      passengers: null,
      etaByStopSec: {},
      ignition: true,
      offRoute: false,
      offline: false,
    });
  }
  return out;
}

/** The /api/memoria body the proxy would serve after seeing these recordings, as JSON text. */
function serverMemory(files: string[]): string | null {
  if (!memoria) return null;
  const table = memoria.createLineMemory();
  for (const f of files) {
    for (const r of loadRecs(f)) {
      const slim = slimUpstream(r.payload);
      if (slim) table.observe(slim);
    }
  }
  let last = 0;
  for (const f of files) last = Math.max(last, loadRecs(f).at(-1)?.T ?? 0);
  return table.body(last);
}

// ── Scoring ─────────────────────────────────────────────────────────────────────────────────
interface Label {
  numero: string;
  sentido: string | null;
  /** Trip start (ms) when it falls inside the recording, else null. */
  tripKey: string | null;
  tripStart: number | null;
}

interface Score {
  busSnaps: number;
  same: number;
  sameDir: number;
  wrong: number;
  none: number;
  absent: number;
  lineSnaps: number;
  lineSnapsZero: number;
  lines: number;
  linesZeroAlways: number;
  trips: number;
  ttaP50: number;
  ttaP90: number;
  wrongExamples: string[];
  /** Same and wrong among bus-snapshots where the bus moved (> 60 m in 2 min). */
  movingShare: number;
  movingSame: number;
  movingWrong: number;
}

function newAcc() {
  return {
    busSnaps: 0,
    same: 0,
    sameDir: 0,
    wrong: 0,
    none: 0,
    absent: 0,
    lineSnaps: new Map<string, number>(),
    lineZero: new Map<string, number>(),
    tripFirst: new Map<string, { start: number; at: number }>(),
    wrongEx: new Map<string, string>(),
    perBus: new Map<string, string[]>(),
    mvSnaps: 0,
    mvSame: 0,
    mvWrong: 0,
  };
}
type Acc = ReturnType<typeof newAcc>;

/** Fix history per vehicle id (ts, lat, lng), fed by fixesOf, to tell moving from standing. */
const tracks = new Map<string, { t: number; lat: number; lng: number }[]>();
const hav = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const k = Math.PI / 180;
  const x = (b.lng - a.lng) * k * Math.cos(a.lat * k);
  const y = (b.lat - a.lat) * k;
  return 6371e3 * Math.sqrt(x * x + y * y);
};
/** Moved more than 60 m over the last 2 min of fixes (else standing: parked, dwelling). */
function moving(id: string, T: number): boolean {
  const tr = tracks.get(id);
  if (!tr || tr.length < 2) return false;
  const z = tr.at(-1)!;
  let far = 0;
  for (let i = tr.length - 1; i >= 0 && T - tr[i]!.t <= 150_000; i--)
    far = Math.max(far, hav(tr[i]!, z));
  return far > 60;
}

function scoreSnapshot(
  acc: Acc,
  T: number,
  views: ReturnType<ReturnType<typeof createEngine>['views']>,
  labels: Map<string, Label>,
  trace: string[] | null,
): void {
  const byPref = new Map(views.map((v) => [v.fix.prefixo, v]));
  const ours = new Map<string, number>();
  const lineOfView = (v: (typeof views)[number]) => {
    const tid = v.inferredTrajetoId ?? v.fix.trajetoId;
    const t = tid ? net.trajetoById.get(tid) : undefined;
    return { numero: t ? numeroOf(t.lineId) : numeroOf(v.fix.lineId), sentido: t?.sentido ?? null };
  };
  for (const v of views) {
    if (v.stale) continue;
    const n = lineOfView(v).numero;
    if (n) ours.set(n, (ours.get(n) ?? 0) + 1);
  }
  const running = new Set<string>();
  for (const [pref, lab] of labels) {
    acc.busSnaps++;
    running.add(lab.numero);
    const v = byPref.get(pref);
    let out: string;
    if (!v || v.stale) {
      acc.absent++;
      out = 'absent';
    } else {
      const o = lineOfView(v);
      if (!o.numero) {
        acc.none++;
        out = 'none';
      } else if (o.numero === lab.numero) {
        acc.same++;
        if (!lab.sentido || o.sentido === lab.sentido) acc.sameDir++;
        out = 'same';
        if (lab.tripKey && lab.tripStart !== null && !acc.tripFirst.get(lab.tripKey)?.at)
          acc.tripFirst.set(lab.tripKey, { start: lab.tripStart, at: T });
      } else {
        acc.wrong++;
        out = `wrong:${o.numero}`;
        acc.wrongEx.set(pref, `${pref} (${lab.numero} → ${o.numero})`);
      }
    }
    const pb = acc.perBus.get(pref) ?? [];
    const mv = v ? moving(v.fix.id, T) : false;
    pb.push(
      out === 'same'
        ? mv
          ? '+'
          : 's'
        : out === 'none'
          ? mv
            ? '.'
            : ','
          : out === 'absent'
            ? '_'
            : mv
              ? 'x'
              : 'w',
    );
    if (mv) {
      acc.mvSnaps++;
      if (out === 'same') acc.mvSame++;
      else if (out.startsWith('wrong')) acc.mvWrong++;
    }
    acc.perBus.set(pref, pb);
    if (lab.tripKey && lab.tripStart !== null && !acc.tripFirst.has(lab.tripKey))
      acc.tripFirst.set(lab.tripKey, { start: lab.tripStart, at: 0 });
    if (trace && pref === TRACE)
      trace.push(
        `${new Date(T - 4 * 3600e3).toISOString().slice(11, 19)} ${pref} label=${lab.numero} ${lab.sentido ?? ''} ours=${out} state=${v?.displayState ?? '-'}`,
      );
  }
  for (const n of running) {
    acc.lineSnaps.set(n, (acc.lineSnaps.get(n) ?? 0) + 1);
    if (!ours.get(n)) acc.lineZero.set(n, (acc.lineZero.get(n) ?? 0) + 1);
  }
}

function pctl(xs: number[], p: number): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
}

function finish(acc: Acc): Score {
  if (flag('trips') !== null)
    for (const [k, x] of acc.tripFirst)
      console.error(
        `trip ${k} start ${new Date(x.start - 4 * 3600e3).toISOString().slice(11, 19)} tta ${x.at ? Math.round((x.at - x.start) / 1000) + ' s' : 'never'}`,
      );
  const tta = [...acc.tripFirst.values()].map((x) => (x.at ? (x.at - x.start) / 1000 : Infinity));
  let lineSnaps = 0;
  let zero = 0;
  for (const [n, k] of acc.lineSnaps) {
    lineSnaps += k;
    zero += acc.lineZero.get(n) ?? 0;
  }
  return {
    busSnaps: acc.busSnaps,
    same: acc.same / acc.busSnaps,
    sameDir: acc.sameDir / acc.busSnaps,
    wrong: acc.wrong / acc.busSnaps,
    none: acc.none / acc.busSnaps,
    absent: acc.absent / acc.busSnaps,
    lineSnaps,
    lineSnapsZero: zero / Math.max(1, lineSnaps),
    lines: acc.lineSnaps.size,
    linesZeroAlways: [...acc.lineSnaps].filter(([n, k]) => acc.lineZero.get(n) === k).length,
    trips: tta.length,
    ttaP50: pctl(tta, 0.5),
    ttaP90: pctl(tta, 0.9),
    wrongExamples: [...acc.wrongEx.values()].slice(0, 12),
    movingShare: acc.mvSnaps / acc.busSnaps,
    movingSame: acc.mvSame / Math.max(1, acc.mvSnaps),
    movingWrong: acc.mvWrong / Math.max(1, acc.mvSnaps),
  };
}

function newEngine(T0: number, memory: string | null) {
  const day = dayTypeOf(new Date(T0));
  const engine = createEngine(net, { pacePrior: pacePriorFromSchedules(net, schedules, day) });
  const e = engine as typeof engine & {
    setTimetable?(s: typeof schedules): void;
    importLineMemory?(json: string): void;
  };
  if (flag('no-timetable') === null) e.setTimetable?.(schedules);
  if (memory) e.importLineMemory?.(memory);
  if (Object.keys(SET).length) engine.setInferParams(SET as unknown as Partial<InferParams>);
  return engine;
}

// ── Night ───────────────────────────────────────────────────────────────────────────────────
interface NightLabels {
  snaps: number[];
  buses: Record<string, [string, 'i' | 'v', number, number[]][]>;
  /** Buses whose label flips between lines (scripts/eval/labels.ts); scored with --raw. */
  flapping?: Record<string, [string, 'i' | 'v', number, number[]][]>;
}

function night(memory: string | null): { score: Score; trace: string[] } {
  tracks.clear();
  const recs = loadRecs(join(NIGHT_DIR, 'upstream.ndjson'));
  const lab = JSON.parse(readFileSync(join(NIGHT_DIR, 'labels.json'), 'utf8')) as NightLabels;
  if (flag('raw') !== null) Object.assign(lab.buses, lab.flapping ?? {});
  const t0 = recs[0]!.T;
  const bySnap: Map<string, Label>[] = lab.snaps.map(() => new Map());
  for (const [pref, runs] of Object.entries(lab.buses)) {
    for (const [numero, s, start, idx] of runs) {
      const inside = start >= t0;
      for (const i of idx)
        bySnap[i]!.set(pref, {
          numero,
          sentido: s === 'i' ? 'ida' : 'volta',
          tripKey: inside ? `${pref}@${start}` : null,
          tripStart: inside ? start : null,
        });
    }
  }
  const engine = newEngine(t0, memory);
  const acc = newAcc();
  const trace: string[] = [];
  const lastTs = new Map<string, number>();
  for (const r of recs) {
    engine.ingest(fixesOf(r, lastTs, () => false));
    const views = engine.views(r.T);
    let best = -1;
    for (let i = 0; i < lab.snaps.length; i++)
      if (best < 0 || Math.abs(lab.snaps[i]! - r.T) < Math.abs(lab.snaps[best]! - r.T)) best = i;
    if (best < 0 || Math.abs(lab.snaps[best]! - r.T) > 20_000) continue;
    scoreSnapshot(acc, r.T, views, bySnap[best]!, TRACE ? trace : null);
  }
  if (flag('buses') !== null) {
    const mem = memory
      ? (JSON.parse(memory) as { m: Record<string, [string, string | null, number]> }).m
      : {};
    const idOf = new Map<string, string>();
    for (const r of recs.slice(0, 3))
      for (const v of slimUpstream(r.payload)?.v ?? []) idOf.set(v.l, v.i);
    for (const [pref, runs] of Object.entries(lab.buses)) {
      const m = mem[idOf.get(pref) ?? ''];
      trace.push(
        `${pref.padEnd(5)} label ${runs
          .map((r) => `${r[0]}${r[1]}`)
          .join(',')
          .padEnd(
            14,
          )} mem ${(m ? numeroOf(m[0]) + ' ' + Math.round(m[2] / 60) + 'h' : '-').padEnd(10)} ${(acc.perBus.get(pref) ?? []).join('')}`,
      );
    }
  }
  return { score: finish(acc), trace };
}

// ── Day ─────────────────────────────────────────────────────────────────────────────────────
function day(
  file: string,
  memory: string | null,
  hidden: (id: string) => boolean = () => true,
): Score {
  tracks.clear();
  const recs = loadRecs(file);
  const engine = newEngine(recs[0]!.T, memory);
  const acc = newAcc();
  const lastTs = new Map<string, number>();
  /** bus → current labelled run (key and start), to find trips that start in the recording. */
  const run = new Map<string, { key: string; start: number | null }>();
  for (const r of recs) {
    engine.ingest(fixesOf(r, lastTs, hidden));
    const views = engine.views(r.T);
    const slim = slimUpstream(r.payload);
    if (!slim) continue;
    const labels = new Map<string, Label>();
    for (const v of slim.v) {
      const numero = numeroOf(v.r) ?? v.n;
      if (!numero || !hidden(v.i) || r.T - v.t * 1000 > 180_000) continue;
      const t = v.p ? net.trajetoById.get(v.p) : undefined;
      const key = v.p ?? `l:${numero}`;
      const prev = run.get(v.l);
      if (!prev || prev.key !== key)
        run.set(v.l, { key, start: prev ? Math.min(v.t * 1000, r.T) : null });
      const cur = run.get(v.l)!;
      labels.set(v.l, {
        numero,
        sentido: t?.sentido ?? null,
        tripKey: cur.start !== null ? `${v.l}@${cur.start}` : null,
        tripStart: cur.start,
      });
    }
    scoreSnapshot(acc, r.T, views, labels, null);
  }
  return finish(acc);
}

// ── Report ──────────────────────────────────────────────────────────────────────────────────
const pc = (x: number) => `${(100 * x).toFixed(1)}%`;
const sec = (x: number) => (Number.isFinite(x) ? `${Math.round(x)} s` : 'never');
const fmt = (name: string, s: Score) =>
  `${name.padEnd(22)} same ${pc(s.same).padStart(6)} (dir ${pc(s.sameDir).padStart(6)})  wrong ${pc(s.wrong).padStart(5)}  none ${pc(s.none).padStart(6)}  absent ${pc(s.absent).padStart(5)}  ` +
  `zero line-snaps ${pc(s.lineSnapsZero).padStart(6)}  lines always 0 ${s.linesZeroAlways}/${s.lines}  tta p50/p90 ${sec(s.ttaP50)}/${sec(s.ttaP90)} (${s.trips} trips)  n=${s.busSnaps}
${''.padEnd(22)} moving ${pc(s.movingShare)} of them: same ${pc(s.movingSame)} wrong ${pc(s.movingWrong)}`;

const result: Record<string, Score> = {};
const lines: string[] = [];
const useMem = MEMORY === 'server';
if (ONLY !== 'day' && ONLY !== 'day-a' && ONLY !== 'half') {
  const mem = useMem ? serverMemory([DAY_A, DAY_B]) : null;
  if (mem) {
    const entries = Object.keys((JSON.parse(mem) as { m: object }).m).length;
    result.memory_bytes = {
      entries,
      raw: mem.length,
      gzip: gzipSync(mem, { level: 9 }).length,
      brotli: brotliCompressSync(mem).length,
    } as unknown as Score;
    lines.push(
      `/api/memoria after the day recordings: ${entries} buses, ${mem.length} B raw, ${gzipSync(mem, { level: 9 }).length} B gzip, ${brotliCompressSync(mem).length} B brotli`,
    );
  }
  const n = night(mem);
  result.night = n.score;
  lines.push(fmt(useMem && mem ? 'night (memory)' : 'night (no memory)', n.score));
  if (n.score.wrongExamples.length) lines.push(`  wrong: ${n.score.wrongExamples.join('; ')}`);
  if (TRACE || flag('buses') !== null) lines.push(...n.trace);
}
if (ONLY !== 'night' && ONLY !== 'half') {
  result.day_a_cold = day(DAY_A, null);
  lines.push(fmt('day a, cold', result.day_a_cold));
}
if (ONLY !== 'night' && ONLY !== 'day-a' && ONLY !== 'half') {
  result.day_b_cold = day(DAY_B, null);
  lines.push(fmt('day b, cold', result.day_b_cold));
  if (useMem) {
    const mem = serverMemory([DAY_A]);
    if (mem) {
      result.day_b_memory = day(DAY_B, mem);
      lines.push(fmt('day b, memory from a', result.day_b_memory));
      if (result.day_b_memory.wrongExamples.length)
        lines.push(`  wrong: ${result.day_b_memory.wrongExamples.join('; ')}`);
    }
  }
}
if (ONLY === null || ONLY === 'half') {
  const mem = useMem ? readFileSync(join(HALF_DIR, 'memoria.json'), 'utf8') : null;
  result.day_half = day(join(HALF_DIR, 'upstream.ndjson.gz'), mem, (id) => fnvNum(id) % 2 === 0);
  lines.push(fmt('12-10, half hidden', result.day_half));
  if (result.day_half.wrongExamples.length)
    lines.push(`  wrong: ${result.day_half.wrongExamples.join('; ')}`);
}
if (JSON_OUT) {
  const round = (x: number) => (Number.isFinite(x) ? Math.round(x * 10000) / 10000 : null);
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(result))
    out[k] = Object.fromEntries(
      Object.entries(s).map(([f, v]) => [f, typeof v === 'number' ? round(v) : v]),
    );
  console.log(JSON.stringify(out));
} else console.log(lines.join('\n'));
