/**
 * Replays a recording from scripts/eval/record.ts through the real engine and the real network,
 * scoring against ground truth taken from the recording itself.
 *
 *   node scripts/eval/replay.ts [recording.ndjson] [--perf] [--json] [--blend=0.5]
 *
 * --json prints one JSON object instead of the text report (same numbers, same rounding; shape in
 * the `JsonReport` type below). The perf ratchet (.perf/measure/engine.mjs) reads it.
 *
 * - Snapshots are fed in arrival order at their arrival time (`fetchedAt`, corrected clock).
 * - Position: just before a bus's new fix is ingested, the engine is asked where the bus is at
 *   that fix's `ts`; the error is the distance to the fix. Baselines: last raw fix, last fix
 *   snapped to the shape.
 * - Matching: route-assigned fixes matched within 60 m, lateral offset to the shape, backward
 *   jumps, worst patterns.
 * - ETA: the observed passage of a stop is interpolated between consecutive matched fixes that
 *   straddle the stop's distM. Predictions made at every snapshot are scored 2/5/10 min ahead
 *   against "constant 18 km/h" and "schedule + delay".
 * - Trajeto inference: buses assigned in the recording are replayed through a second engine with
 *   their assignment hidden (cold: always; lost: after their first trip; line: trajeto hidden,
 *   line kept), and the accepted inference is compared with the real trajeto. Vehicles are split
 *   in two halves by id hash: thresholds are chosen on the tune half, reported on the test half.
 *   --sweep prints the accuracy/coverage curve over acceptance thresholds.
 * - Every metric is reported for the tuning part (first 2/3 of the recording) and the held-out
 *   last third. Output is deterministic for a given recording (except the --perf line).
 */
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Trajeto, VehicleFix } from '../../src/core/types';
import type { EncodedNetwork, EncodedSchedules, DayType } from '../../src/data/codec';

// The app's sources use extensionless relative imports (bundler style); let Node resolve them.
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
        /* not a file: fall through */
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
const { feedTrajetoResolver } = await load<typeof import('../../src/engine/feedTrajeto')>(
  'src/engine/feedTrajeto.ts',
);
const { slimUpstream } =
  await load<typeof import('../../src/realtime/wire')>('src/realtime/wire.ts');
const { haversineM } = await load<typeof import('../../src/core/geo')>('src/core/geo.ts');
const { measureInvariants } = await load<typeof import('./invariants')>(
  'scripts/eval/invariants.ts',
);
const { parsePayload } = await load<{ parsePayload: import('./invariants').ParsePayload }>(
  'src/realtime/feed.ts',
);

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  if (!a) return null;
  return a.includes('=') ? a.slice(a.indexOf('=') + 1) : '';
};
const recPath =
  args.find((a) => !a.startsWith('--')) ??
  join(
    root,
    'fixtures/live',
    readdirSync(join(root, 'fixtures/live'))
      .filter((f) => f.endsWith('.ndjson'))
      .sort()
      .at(-1)!,
  );
const PERF = flag('perf') !== null;
const JSON_OUT = flag('json') !== null;
const NO_PRIOR = flag('no-prior') !== null;
const SWEEP = flag('sweep') !== null;
/** Weight of "schedule + delay" in an offline ETA blend with the engine (reported as an extra row). */
const BLEND = Number(flag('blend') ?? 0.3);

// ── Data ────────────────────────────────────────────────────────────────────────────────────
const net = decodeNetwork(
  JSON.parse(readFileSync(join(root, 'public/data/network.json'), 'utf8')) as EncodedNetwork,
);
const schedules = decodeSchedules(
  JSON.parse(readFileSync(join(root, 'public/data/schedules.json'), 'utf8')) as EncodedSchedules,
);

/** Feed labels as the engine reads them: line and direction, not the recorded pattern id. */
const labelled = feedTrajetoResolver(net);

interface RawVehicle {
  id?: unknown;
  delay?: unknown;
  tripId?: unknown;
}
interface Snapshot {
  T: number;
  fixes: VehicleFix[];
  delay: Map<string, number>;
}

const snaps: Snapshot[] = [];
const recorded: { fetchedAt: number; payload: unknown }[] = [];
for (const line of readFileSync(recPath, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const { fetchedAt, payload } = JSON.parse(line) as { fetchedAt: number; payload: unknown };
  recorded.push({ fetchedAt, payload });
  const slim = slimUpstream(payload);
  if (!slim) continue;
  const delay = new Map<string, number>();
  for (const r of (payload as { vehicles: RawVehicle[] }).vehicles) {
    if (typeof r.delay === 'number' && Number.isFinite(r.delay)) delay.set(String(r.id), r.delay);
  }
  const raw: VehicleFix[] = slim.v.map((v) => ({
    id: v.i,
    prefixo: v.l,
    lat: v.a,
    lng: v.o,
    headingDeg: v.b,
    speedKmh: v.s,
    transmittedAt: Math.min(v.t * 1000, fetchedAt),
    receivedAt: fetchedAt,
    lineId: v.r,
    lineNumber: v.n,
    trajetoId: v.p,
    sentido: v.d === 0 ? 'ida' : v.d === 1 ? 'volta' : null,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
  }));
  snaps.push({ T: fetchedAt, fixes: raw.map(labelled), delay });
}
snaps.sort((a, b) => a.T - b.T);
if (snaps.length < 3) throw new Error(`${recPath}: only ${snaps.length} snapshots`);
const t0 = snaps[0]!.T;
const tEnd = snaps.at(-1)!.T;
const tSplit = t0 + ((tEnd - t0) * 2) / 3;
/** --cold=N: score only the first N minutes (cold start), reported in the tune column. */
const COLD_MIN = Number(flag('cold') ?? NaN);
const part = (t: number): 0 | 1 => (t < tSplit ? 0 : 1);
const scored = (t: number): boolean => !(t - t0 > COLD_MIN * 60_000);

// ── Stats helpers ───────────────────────────────────────────────────────────────────────────
type Bins = [number[], number[]];
const bins = (): Bins => [[], []];
function pct(xs: number[], p: number): number {
  if (xs.length === 0) return NaN;
  const s = Float64Array.from(xs).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
}
const f0 = (x: number): string => (Number.isFinite(x) ? x.toFixed(0) : '–');

// ── Replay ──────────────────────────────────────────────────────────────────────────────────
const dayType: DayType = dayTypeOf(new Date(t0));
const pacePrior = NO_PRIOR ? null : pacePriorFromSchedules(net, schedules, dayType);
/** PARADA_INFER_SET=k:v,... overrides inference parameters (bisecting; not used by the ratchet). */
const inferSet = Object.fromEntries(
  (process.env.PARADA_INFER_SET ?? '')
    .split(',')
    .filter(Boolean)
    .map((kv) => {
      const [k, v] = kv.split(':');
      return [k, v === 'true' ? true : v === 'false' ? false : Number(v)];
    }),
);
const newEngine = () => {
  const e = createEngine(net, pacePrior ? { pacePrior } : {});
  if (Object.keys(inferSet).length) e.setInferParams(inferSet);
  if (process.env.PARADA_TIMETABLE) e.setTimetable(schedules);
  return e;
};
const engine = newEngine();
/** --no-infer: main run without trajeto inference and sibling repair (baseline). */
if (flag('no-infer') !== null) engine.setInferParams({ infer: false, repair: false });

interface Prev {
  fix: VehicleFix;
}
const prev = new Map<string, Prev>();

// Position errors: key → [tune, test]
const pos = {
  trajEngine: bins(),
  trajRaw: bins(),
  trajSnap: bins(),
  noTrajEngine: bins(),
  noTrajRaw: bins(),
};
const horizonBuckets = [
  { label: '≤35 s', lo: 0, hi: 35 },
  { label: '35–65 s', lo: 35, hi: 65 },
  { label: '65–120 s', lo: 65, hi: 120 },
];
const posByH = horizonBuckets.map(() => ({ eng: bins(), raw: bins() }));

// Matching
let assigned = 0;
let unknownPattern = 0;
let matched = 0;
let backward = 0;
let repaired = 0;
const offsets: number[] = [];
const perTraj = new Map<string, { n: number; ok: number; off: number[] }>();

// Tracks of matched fixes for ground truth: vehicle → segments of (t, d)
interface Seg {
  traj: Trajeto;
  t: number[];
  d: number[];
}
const tracks = new Map<string, Seg[]>();
function track(id: string, traj: Trajeto, t: number, d: number): number {
  let segs = tracks.get(id);
  if (!segs) tracks.set(id, (segs = []));
  let s = segs.at(-1);
  if (!s || s.traj !== traj || d < s.d.at(-1)! - 100 || t - s.t.at(-1)! > 600_000) {
    s = { traj, t: [], d: [] };
    segs.push(s);
  }
  s.t.push(t);
  s.d.push(d);
  return segs.length - 1;
}

interface Pred {
  id: string;
  seg: number;
  stop: number; // index in traj.stops
  T: number;
  eng: number; // predicted passage, epoch ms
  c18: number;
  sched: number; // NaN when no schedule
}
const preds: Pred[] = [];

interface Render {
  id: string;
  T: number;
  age: number;
  hasTraj: boolean;
  inferred: boolean;
  eng: [number, number];
  raw: [number, number];
  snap: [number, number];
}
const renders: Render[] = [];
/** Every raw fix per vehicle (ts order) for render-time truth. */
const history = new Map<string, VehicleFix[]>();

/** Local seconds of day (America/Cuiaba is UTC-4, no DST). */
const secOfDay = (ms: number): number => (((ms / 1000 - 4 * 3600) % 86400) + 86400) % 86400;
const dayStart = (ms: number): number => ms - secOfDay(ms) * 1000;

/** Planned passage at distance s (epoch ms) for the trip that best explains the last fix, or NaN. */
function scheduleEta(
  traj: Trajeto,
  fix: VehicleFix,
  dFix: number,
  delay: number,
  s: number,
): number {
  const sch = schedules.byTrajeto.get(traj.id)?.[dayType];
  if (!sch || sch.depSecs.length === 0) return NaN;
  const L = traj.lengthM;
  const tf = secOfDay(fix.transmittedAt);
  let best = -1;
  let bestErr = Infinity;
  for (let i = 0; i < sch.depSecs.length; i++) {
    const at = sch.depSecs[i]! + (sch.durMin[i]! * 60 * dFix) / L + delay;
    const e = Math.abs(at - tf);
    if (e < bestErr) {
      bestErr = e;
      best = i;
    }
  }
  if (bestErr > 1800) return NaN;
  const sec = sch.depSecs[best]! + (sch.durMin[best]! * 60 * s) / L + delay;
  return dayStart(fix.transmittedAt) + sec * 1000;
}

const ETA_MAX_AHEAD_M = 9000;
let perfMs = NaN;

for (let k = 0; k < snaps.length; k++) {
  const { T, fixes, delay } = snaps[k]!;
  const fresh: VehicleFix[] = [];
  for (const f of fixes) {
    const p = prev.get(f.id);
    if (p && f.transmittedAt <= p.fix.transmittedAt) continue;
    if (p) {
      const h = (f.transmittedAt - p.fix.transmittedAt) / 1000;
      const v = engine.predict(f.id, f.transmittedAt);
      if (v && h <= 120) {
        const eErr = haversineM(v.lat, v.lng, f.lat, f.lng);
        const rErr = haversineM(p.fix.lat, p.fix.lng, f.lat, f.lng);
        const pp = part(T);
        const hasTraj = p.fix.trajetoId !== null && net.trajetoById.has(p.fix.trajetoId);
        if (hasTraj) {
          const m = engine.fixMatch(f.id);
          const sErr = m ? haversineM(m.lat, m.lng, f.lat, f.lng) : rErr;
          pos.trajEngine[pp].push(eErr);
          pos.trajRaw[pp].push(rErr);
          pos.trajSnap[pp].push(sErr);
          const hb = horizonBuckets.findIndex((b) => h > b.lo && h <= b.hi);
          if (hb >= 0) {
            posByH[hb]!.eng[pp].push(eErr);
            posByH[hb]!.raw[pp].push(rErr);
          }
        } else {
          pos.noTrajEngine[pp].push(eErr);
          pos.noTrajRaw[pp].push(rErr);
        }
      }
    }
    fresh.push(f);
  }

  engine.ingest(fresh);

  for (const f of fresh) {
    const before = prev.get(f.id);
    prev.set(f.id, { fix: f });
    let hist = history.get(f.id);
    if (!hist) history.set(f.id, (hist = []));
    hist.push(f);
    if (f.trajetoId === null) continue;
    const traj = net.trajetoById.get(f.trajetoId);
    if (!traj) {
      unknownPattern++;
      continue;
    }
    assigned++;
    const off = offsetToShape(traj, f.lat, f.lng);
    offsets.push(off);
    let pt = perTraj.get(traj.id);
    if (!pt) perTraj.set(traj.id, (pt = { n: 0, ok: 0, off: [] }));
    pt.n++;
    pt.off.push(off);
    const m = engine.fixMatch(f.id);
    if (!m) continue;
    matched++;
    pt.ok++;
    if (engine.trajetoOf(f.id)?.inferred) repaired++;
    // The track follows the trajeto the engine matched on (a repaired sibling, not the label).
    const mt = net.trajetoById.get(m.trajetoId)!;
    const segs = tracks.get(f.id);
    const last = segs?.at(-1);
    if (
      before &&
      last &&
      last.traj === mt &&
      m.distM < last.d.at(-1)! - 50 &&
      !(last.d.at(-1)! > mt.lengthM - 400 && m.distM < 400)
    ) {
      backward++;
    }
    track(f.id, mt, f.transmittedAt, m.distM);
  }

  // Render-time samples: what the map shows right after this snapshot arrives (and half a
  // poll later), scored once the bus's later fixes are known.
  for (const dt of [0, 8000]) {
    const at = T + dt;
    for (const [id, p] of prev) {
      const v = engine.predict(id, at);
      if (!v) continue;
      const m = engine.fixMatch(id);
      const hasTraj = p.fix.trajetoId !== null && net.trajetoById.has(p.fix.trajetoId);
      renders.push({
        id,
        T: at,
        age: (at - p.fix.transmittedAt) / 1000,
        hasTraj,
        inferred: !hasTraj && engine.trajetoOf(id)?.inferred === true,
        eng: [v.lat, v.lng],
        raw: [p.fix.lat, p.fix.lng],
        snap: m ? [m.lat, m.lng] : [p.fix.lat, p.fix.lng],
      });
    }
  }

  // ETA predictions at the arrival instant.
  for (const [id, segs] of tracks) {
    const v = engine.predict(id, T);
    const m = engine.fixMatch(id);
    const seg = segs.at(-1)!;
    if (v?.distM == null || !m || m.trajetoId !== seg.traj.id) continue;
    const p = prev.get(id)!.fix;
    if (p.transmittedAt !== seg.t.at(-1)) continue; // current fix is not on this segment
    const traj = seg.traj;
    const posM = v.distM;
    const dl = delay.get(id) ?? 0;
    for (let j = 0; j < traj.stops.length; j++) {
      const sd = traj.stops[j]!.distM;
      if (sd < posM + 20) continue;
      if (sd > posM + ETA_MAX_AHEAD_M) break;
      const eta = engine.etaTo(id, traj.stops[j]!.stopId, sd, T);
      if (eta === null) continue;
      preds.push({
        id,
        seg: segs.length - 1,
        stop: j,
        T,
        eng: T + eta * 1000,
        c18: T + Math.max(0, (sd - m.distM) / (18 / 3.6) - (T - p.transmittedAt) / 1000) * 1000,
        sched: scheduleEta(traj, p, m.distM, dl, sd),
      });
    }
  }

  if (PERF && k === Math.floor(snaps.length / 2)) {
    let now = T;
    for (let i = 0; i < 50; i++) engine.views((now += 16));
    const runs = 500;
    const a = performance.now();
    for (let i = 0; i < runs; i++) engine.views((now += 16));
    perfMs = (performance.now() - a) / runs;
  }
}

/** Distance (m) from a point to the trajeto polyline (brute force, local equirectangular). */
function offsetToShape(traj: Trajeto, lat: number, lng: number): number {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  const sh = traj.shape;
  let best = Infinity;
  for (let i = 0; i + 3 < sh.length; i += 2) {
    const ax = (sh[i]! - lng) * kx;
    const ay = (sh[i + 1]! - lat) * ky;
    const dx = (sh[i + 2]! - sh[i]!) * kx;
    const dy = (sh[i + 3]! - sh[i + 1]!) * ky;
    const l2 = dx * dx + dy * dy;
    let f = l2 > 0 ? -(ax * dx + ay * dy) / l2 : 0;
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    const px = ax + f * dx;
    const py = ay + f * dy;
    const d = px * px + py * py;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// ── Ground-truth passages ───────────────────────────────────────────────────────────────────
const MAX_STRADDLE_MS = 120_000;
function passage(id: string, seg: number, stop: number): number {
  const s = tracks.get(id)?.[seg];
  if (!s) return NaN;
  const sd = s.traj.stops[stop]!.distM;
  for (let i = 1; i < s.d.length; i++) {
    const d0 = s.d[i - 1]!;
    const d1 = s.d[i]!;
    if (d0 < sd && sd <= d1) {
      if (s.t[i]! - s.t[i - 1]! > MAX_STRADDLE_MS) return NaN;
      return s.t[i - 1]! + ((sd - d0) / (d1 - d0)) * (s.t[i]! - s.t[i - 1]!);
    }
  }
  return NaN;
}

const etaBuckets = [
  { label: '2 min', lo: 90, hi: 150 },
  { label: '5 min', lo: 240, hi: 360 },
  { label: '10 min', lo: 540, hi: 660 },
];
type EtaAcc = {
  eng: Bins;
  c18: Bins;
  sch: Bins;
  blend: Bins;
  engS: Bins;
  schS: Bins;
  c18S: Bins;
  blendS: Bins;
};
const eta: EtaAcc[] = etaBuckets.map(() => ({
  eng: bins(),
  c18: bins(),
  sch: bins(),
  blend: bins(),
  engS: bins(),
  schS: bins(),
  c18S: bins(),
  blendS: bins(),
}));
for (const p of preds) {
  const truth = passage(p.id, p.seg, p.stop);
  if (!Number.isFinite(truth)) continue;
  const lead = (truth - p.T) / 1000;
  const b = etaBuckets.findIndex((x) => lead >= x.lo && lead <= x.hi);
  if (b < 0) continue;
  if (!scored(p.T)) continue;
  const pp = part(p.T);
  const a = eta[b]!;
  // Only predictions with a schedule baseline, so all rows score the same set.
  if (!Number.isFinite(p.sched)) continue;
  const e = (p.eng - truth) / 1000;
  const c = (p.c18 - truth) / 1000;
  const s = (p.sched - truth) / 1000;
  const bl = (1 - BLEND) * e + BLEND * s;
  a.eng[pp].push(Math.abs(e));
  a.engS[pp].push(e);
  a.c18[pp].push(Math.abs(c));
  a.c18S[pp].push(c);
  a.sch[pp].push(Math.abs(s));
  a.schS[pp].push(s);
  a.blend[pp].push(Math.abs(bl));
  a.blendS[pp].push(bl);
}

// ── Render-time truth: raw fixes straddling the render instant, ≤ 45 s apart ────────────────
const ageBuckets = [
  { label: '<45 s', lo: 0, hi: 45 },
  { label: '45–75 s', lo: 45, hi: 75 },
  { label: '75–120 s', lo: 75, hi: 120 },
];
const rTraj = { eng: bins(), raw: bins(), snap: bins() };
const rNo = { eng: bins(), raw: bins() };
const rInf = { eng: bins(), raw: bins() };
const rAge = ageBuckets.map(() => ({ eng: bins(), raw: bins(), snap: bins() }));
for (const r of renders) {
  if (r.age > 120) continue;
  const h = history.get(r.id)!;
  let i = 1;
  while (i < h.length && h[i]!.transmittedAt < r.T) i++;
  if (i >= h.length) continue;
  const a = h[i - 1]!;
  const b = h[i]!;
  if (a.transmittedAt > r.T || b.transmittedAt - a.transmittedAt > 45_000) continue;
  const f = (r.T - a.transmittedAt) / (b.transmittedAt - a.transmittedAt);
  const lat = a.lat + f * (b.lat - a.lat);
  const lng = a.lng + f * (b.lng - a.lng);
  const pp = part(r.T);
  const e = haversineM(r.eng[0], r.eng[1], lat, lng);
  const w = haversineM(r.raw[0], r.raw[1], lat, lng);
  const sn = haversineM(r.snap[0], r.snap[1], lat, lng);
  if (r.hasTraj) {
    rTraj.eng[pp].push(e);
    rTraj.raw[pp].push(w);
    rTraj.snap[pp].push(sn);
    const ab = ageBuckets.findIndex((x) => r.age >= x.lo && r.age < x.hi);
    if (ab >= 0) {
      rAge[ab]!.eng[pp].push(e);
      rAge[ab]!.raw[pp].push(w);
      rAge[ab]!.snap[pp].push(sn);
    }
  } else {
    rNo.eng[pp].push(e);
    rNo.raw[pp].push(w);
    if (r.inferred) {
      rInf.eng[pp].push(e);
      rInf.raw[pp].push(w);
    }
  }
}

// ── Trajeto inference feasibility (one snapshot in the middle) ─────────────────────────────
const mid = snaps[Math.floor(snaps.length / 2)]!;
let unassignedMoving = 0;
let unassigned = 0;
let nearAny = 0;
const nearLines: number[] = [];
for (const f of mid.fixes) {
  if (f.trajetoId !== null) continue;
  unassigned++;
  if (f.speedKmh === null || f.speedKmh <= 3) continue;
  unassignedMoving++;
  const lines = new Set<string>();
  for (const t of net.trajetos) if (offsetToShape(t, f.lat, f.lng) <= 30) lines.add(t.lineId);
  if (lines.size > 0) nearAny++;
  nearLines.push(lines.size);
}

const out: string[] = [];
const pq = (b: Bins, i: 0 | 1): string => `${f0(pct(b[i], 0.5))}/${f0(pct(b[i], 0.9))}`;
const row = (label: string, b: Bins, extra?: Bins): string => {
  const sgn = extra ? `  bias ${f0(pct(extra[0], 0.5))} | ${f0(pct(extra[1], 0.5))}` : '';
  return `  ${label.padEnd(22)} ${pq(b, 0).padStart(9)} n=${String(b[0].length).padEnd(6)} | ${pq(b, 1).padStart(9)} n=${String(b[1].length).padEnd(6)}${sgn}`;
};

// ── Trajeto inference: hidden-assignment ground truth ───────────────────────────────────────
type InferParamsT = Parameters<ReturnType<typeof createEngine>['setInferParams']>[0];
type HideMode = 'cold' | 'lost' | 'line';
/** FNV-1a: deterministic half split of vehicles (0 = tune thresholds, 1 = test). */
function half(id: string): 0 | 1 {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return ((h >>> 0) & 1) as 0 | 1;
}
/** Vehicles with any feed assignment; end of their first assigned run (ts) for the 'lost' mode. */
const everAssigned = new Set<string>();
const firstRunEnd = new Map<string, number>();
for (const [id, h] of history) {
  let started = false;
  for (const f of h) {
    const ok = f.trajetoId !== null && net.trajetoById.has(f.trajetoId);
    if (ok) {
      everAssigned.add(id);
      started = true;
      firstRunEnd.set(id, f.transmittedAt);
    } else if (started) break;
  }
}

interface InferRow {
  id: string;
  half: 0 | 1;
  t: number;
  w: number; // seconds this fix stands for (to the next fix, capped)
  truth: string;
  got: string | null; // accepted inferred trajeto
}
interface InferRun {
  rows: InferRow[];
  /** Time to first acceptance per truth episode (s), NaN when never accepted; by half. */
  tta: [number[], number[]];
  render: { eng: Bins; raw: Bins };
}

let untrusted = 0;
const inferredAt = new Map<string, string>();
const untrustedRows: { id: string; truth: string; t: number }[] = [];
function runInference(mode: HideMode, params: InferParamsT, withRender = false): InferRun {
  const e = newEngine();
  e.setInferParams(params);
  const hidden = (f: VehicleFix): boolean =>
    everAssigned.has(f.id) && (mode !== 'lost' || f.transmittedAt > firstRunEnd.get(f.id)!);
  const last = new Map<string, number>();
  const pending: { id: string; t: number; truth: string; at: number }[] = [];
  const rows: InferRow[] = [];
  const ep = new Map<string, { truth: string; t0: number; done: boolean }>();
  const tta: [number[], number[]] = [[], []];
  const closeEp = (id: string): void => {
    const x = ep.get(id);
    if (x && !x.done) tta[half(id)].push(NaN);
    ep.delete(id);
  };
  const render = { eng: bins(), raw: bins() };
  for (const { T, fixes } of snaps) {
    const fresh: VehicleFix[] = [];
    for (const f of fixes) {
      const lt = last.get(f.id);
      if (lt !== undefined && f.transmittedAt <= lt) continue;
      last.set(f.id, f.transmittedAt);
      if (!hidden(f)) {
        fresh.push(f);
        continue;
      }
      fresh.push({
        ...f,
        trajetoId: null,
        sentido: null,
        lineId: mode === 'line' ? f.lineId : null,
        lineNumber: mode === 'line' ? f.lineNumber : null,
      });
      const truth = f.trajetoId !== null && net.trajetoById.has(f.trajetoId) ? f.trajetoId : null;
      if (truth === null) {
        closeEp(f.id);
        continue;
      }
      if (mode === 'line' && f.lineId === null) continue;
      // A feed label the engine cannot match the bus on (unrepaired) is not trustworthy truth.
      if (!feedFits.has(`${f.id}@${f.transmittedAt}`)) {
        untrusted++;
        if (process.env.INFER_DEBUG) {
          untrustedRows.push({ id: f.id, truth, t: f.transmittedAt });
          pending.push({ id: f.id, t: f.transmittedAt, truth, at: -1 });
        }
        continue;
      }
      pending.push({ id: f.id, t: f.transmittedAt, truth, at: rows.length });
    }
    e.ingest(fresh);
    for (const p of pending) {
      const r = e.trajetoOf(p.id);
      const got = r?.inferred ? r.trajetoId : null;
      if (got) inferredAt.set(`${p.id}@${p.t}`, got);
      if (p.at < 0) continue;
      const h = history.get(p.id)!;
      const k = h.findIndex((x) => x.transmittedAt === p.t);
      const next = h[k + 1];
      const w = next ? Math.min(90, (next.transmittedAt - p.t) / 1000) : 30;
      rows.push({ id: p.id, half: half(p.id), t: p.t, w, truth: p.truth, got });
      let x = ep.get(p.id);
      if (x && x.truth !== p.truth) {
        closeEp(p.id);
        x = undefined;
      }
      if (!x) ep.set(p.id, (x = { truth: p.truth, t0: p.t, done: false }));
      if (!x.done && got !== null) {
        x.done = true;
        tta[half(p.id)].push((p.t - x.t0) / 1000);
      }
    }
    pending.length = 0;
    if (withRender) {
      for (const dt of [0, 8000]) {
        const at = T + dt;
        for (const [id, lt] of last) {
          if (!everAssigned.has(id) || half(id) !== 1) continue;
          const r = e.trajetoOf(id);
          if (!r?.inferred) continue;
          const v = e.predict(id, at);
          const h = history.get(id)!;
          const k = h.findIndex((x) => x.transmittedAt === lt);
          const fix = h[k]!;
          if (!v || (at - lt) / 1000 > 120) continue;
          let i = k + 1;
          while (i < h.length && h[i]!.transmittedAt < at) i++;
          if (i >= h.length || i === 0) continue;
          const p0 = h[i - 1]!;
          const p1 = h[i]!;
          if (p0.transmittedAt > at || p1.transmittedAt - p0.transmittedAt > 45_000) continue;
          const fr = (at - p0.transmittedAt) / (p1.transmittedAt - p0.transmittedAt);
          const lat = p0.lat + fr * (p1.lat - p0.lat);
          const lng = p0.lng + fr * (p1.lng - p0.lng);
          const pp = part(at);
          render.eng[pp].push(haversineM(v.lat, v.lng, lat, lng));
          render.raw[pp].push(haversineM(fix.lat, fix.lng, lat, lng));
        }
      }
    }
  }
  for (const id of [...ep.keys()]) closeEp(id);
  return { rows, tta, render };
}

/** Public line number of a trajeto: what a rider reads (3 numbers have two operator line ids). */
const publicLine = (trajetoId: string): string => {
  const l = net.trajetoById.get(trajetoId)!.lineId;
  return net.lineById.get(l)?.numero ?? l;
};
interface InferScore {
  cov: number;
  accT: number;
  accL: number;
  n: number;
  tta50: number;
  tta90: number;
  never: number;
}
function scoreInference(run: InferRun, h: 0 | 1): InferScore {
  let all = 0;
  let acc = 0;
  let okT = 0;
  let okL = 0;
  for (const r of run.rows) {
    if (r.half !== h) continue;
    all += r.w;
    if (r.got === null) continue;
    acc += r.w;
    if (r.got === r.truth) okT += r.w;
    if (publicLine(r.got) === publicLine(r.truth)) okL += r.w;
  }
  const t = run.tta[h].filter(Number.isFinite);
  return {
    cov: acc / Math.max(1e-9, all),
    accT: okT / Math.max(1e-9, acc),
    accL: okL / Math.max(1e-9, acc),
    n: run.rows.filter((r) => r.half === h).length,
    tta50: pct(t, 0.5),
    tta90: pct(t, 0.9),
    never: run.tta[h].length - t.length,
  };
}
const pc = (x: number): string => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : '–');
const fmtScore = (s: InferScore): string =>
  `cov ${pc(s.cov).padStart(6)} acc traj ${pc(s.accT).padStart(6)} line ${pc(s.accL).padStart(6)} tta ${f0(s.tta50)}/${f0(s.tta90)} s (n=${s.n}, ${s.never} episodes never)`;

/** Feed-assigned fixes the engine matches on the feed trajeto without repair (trusted labels). */
const feedFits = new Set<string>();
let repairLine: string;
// Matching without the sibling repair, for the patterns that are worst without it.
{
  const e = newEngine();
  e.setInferParams({ repair: false });
  const lastT = new Map<string, number>();
  const per = new Map<string, { n: number; ok: number }>();
  let n = 0;
  let ok = 0;
  for (const { fixes } of snaps) {
    const fresh = fixes.filter((f) => {
      const lt = lastT.get(f.id);
      if (lt !== undefined && f.transmittedAt <= lt) return false;
      lastT.set(f.id, f.transmittedAt);
      return true;
    });
    e.ingest(fresh);
    for (const f of fresh) {
      if (f.trajetoId === null || !net.trajetoById.has(f.trajetoId)) continue;
      let p = per.get(f.trajetoId);
      if (!p) per.set(f.trajetoId, (p = { n: 0, ok: 0 }));
      p.n++;
      n++;
      if (e.fixMatch(f.id)) {
        feedFits.add(`${f.id}@${f.transmittedAt}`);
        p.ok++;
        ok++;
      }
    }
  }
  const worst0 = [...per.entries()]
    .filter(([, v]) => v.n >= 10)
    .sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n || a[0].localeCompare(b[0]))
    .slice(0, 5);
  repairLine = `sibling repair: matched ≤60 m ${pc(ok / n)} without → ${pc(matched / Math.max(1, assigned))} with; worst patterns without → with: ${worst0
    .map(([id, v]) => {
      const w = perTraj.get(id)!;
      return `${id} (${net.lineById.get(net.trajetoById.get(id)!.lineId)?.numero}) ${pc(v.ok / v.n)} → ${pc(w.ok / w.n)}`;
    })
    .join('; ')}`;
}

const inferOut: string[] = [];
const inferScores: Partial<Record<HideMode, { tune: InferScore; test: InferScore }>> = {};
inferOut.push(
  'trajeto inference, assignment hidden (rows: tune vehicles, then test vehicles); cov = share of hidden bus-minutes with an accepted inference, acc = share of accepted bus-minutes right (trajeto; line = public number), tta = time to first acceptance p50/p90 per trip',
);
let coldRun: InferRun | null = null;
for (const mode of ['cold', 'lost', 'line'] as HideMode[]) {
  const run = runInference(mode, {}, mode === 'cold');
  if (mode === 'cold') coldRun = run;
  if (mode === 'cold' && process.env.INFER_DEBUG) {
    const by = new Map<string, Map<string, number>>();
    for (const r of untrustedRows) {
      let m = by.get(r.truth);
      if (!m) by.set(r.truth, (m = new Map()));
      const got = inferredAt.get(`${r.id}@${r.t}`) ?? '-';
      m.set(got, (m.get(got) ?? 0) + 1);
    }
    for (const id of ['182', '0', '240', '196', '169'])
      console.log('untrusted', id, JSON.stringify([...(by.get(id) ?? [])]));
  }
  if (process.env.INFER_DEBUG) {
    const pairs = new Map<string, number>();
    for (const r of run.rows) {
      if (r.half !== 0 || r.got === null || r.got === r.truth) continue;
      const tl = net.trajetoById.get(r.truth)!;
      const gl = net.trajetoById.get(r.got)!;
      const k = `${r.id} ${r.truth}(${net.lineById.get(tl.lineId)?.numero} ${tl.sentido}) → ${r.got}(${net.lineById.get(gl.lineId)?.numero} ${gl.sentido})`;
      pairs.set(k, (pairs.get(k) ?? 0) + r.w / 60);
    }
    console.log(
      mode,
      [...pairs]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([k, v]) => `${k}: ${v.toFixed(1)} min`)
        .join(String.fromCharCode(10)),
    );
  }
  if (mode === 'cold')
    inferOut.push(
      `  (${untrusted} hidden fixes whose feed trajeto does not match the bus are left out of the truth)`,
    );
  const tune = scoreInference(run, 0);
  const test = scoreInference(run, 1);
  inferScores[mode] = { tune, test };
  inferOut.push(`  ${mode.padEnd(5)} ${fmtScore(tune)}`);
  inferOut.push(`        ${fmtScore(test)}`);
}
inferOut.push(row('render, inferred: eng', coldRun!.render.eng));
inferOut.push(row('render, inferred: raw', coldRun!.render.raw));
if (SWEEP) {
  inferOut.push('accuracy/coverage curve (cold mode), margin/streak/travel/noneCost: tune | test');
  for (const acceptMargin of [8, 10, 12, 14, 16])
    for (const acceptStreak of [2, 3])
      for (const acceptTravelM of [300, 600, 1000])
        for (const noneCost of [3, 4, 5]) {
          const run = runInference('cold', { acceptMargin, acceptStreak, acceptTravelM, noneCost });
          inferOut.push(
            `  ${acceptMargin}/${acceptStreak}/${acceptTravelM}/${noneCost}`.padEnd(16) +
              ` ${fmtScore(scoreInference(run, 0))} | ${fmtScore(scoreInference(run, 1))}`,
          );
        }
  inferOut.push('priors (lost mode), linePrior/nextPrior: tune | test');
  for (const linePrior of [0, 4, 6, 8, 10])
    for (const nextPrior of [0, 3, 5]) {
      const run = runInference('lost', { linePrior, nextPrior });
      inferOut.push(
        `  ${linePrior}/${nextPrior}`.padEnd(16) +
          ` ${fmtScore(scoreInference(run, 0))} | ${fmtScore(scoreInference(run, 1))}`,
      );
    }
}

// Truly unassigned buses (never assigned in the recording), main run.
const everInferred = new Set<string>();
let unRenderAll = 0;
let unRenderInf = 0;

for (const r of renders) {
  if (everAssigned.has(r.id)) continue;
  unRenderAll++;
  if (r.inferred) {
    unRenderInf++;
    everInferred.add(r.id);
  }
}

let unBus = 0;
let unInf = 0;
for (const id of history.keys()) {
  if (everAssigned.has(id)) continue;
  unBus++;
  if (everInferred.has(id)) unInf++;
}
inferOut.push(
  `truly unassigned buses: ${unBus}; with an accepted inference at some point ${unInf}; inferred share of their render samples ${pc(unRenderInf / Math.max(1, unRenderAll))}`,
);

interface IngestStats {
  avg_ms: number;
  p95_ms: number;
  max_ms: number;
}
const perfStats = (ms: number[]): IngestStats => {
  const full = ms.slice(1); // first = lazy builds
  return {
    avg_ms: full.reduce((a, b) => a + b, 0) / Math.max(1, full.length),
    p95_ms: pct(full, 0.95),
    max_ms: Math.max(...full),
  };
};
const perfLine = (label: string, ms: number[]): string => {
  const s = perfStats(ms);
  return `${label} ingest per snapshot avg ${s.avg_ms.toFixed(2)} ms, p95 ${s.p95_ms.toFixed(2)} ms, max ${s.max_ms.toFixed(2)} ms`;
};

// ── Rider-visible invariants (scripts/eval/invariants.ts) ──────────────────────────────────
recorded.sort((a, b) => a.fetchedAt - b.fetchedAt);
const inv = measureInvariants(recorded, net, newEngine(), parsePayload);
const pc3 = (x: number): string => `${(100 * x).toFixed(2)}%`;
const invOut: string[] = [
  `invariants, views() sampled at 1 Hz between snapshots (${inv.samples} samples, ${inv.truth_spikes} truth spikes removed)`,
  `  1 reverse motion: ${inv.reverse.steps} steps > 2 m, total ${inv.reverse.total_m} m, worst ${inv.reverse.worst_m} m (${inv.reverse.at_fix} at a fix arrival; loop restarts ${inv.reverse.restarts})`,
  ...(['matched', 'unmatched'] as const).map((k) => {
    const h = inv.heading[k];
    return `  2 heading ${k.padEnd(9)}: >90° ${pc3(h.share90)} (${h.over90}), >45° ${pc3(h.share45)} (${h.over45}) of ${h.n}; no bearing ${h.no_bearing}`;
  }),
  `  3 wrong direction: ${inv.wrong_direction.bus_s} bus-s (${pc3(inv.wrong_direction.share)}), ${inv.wrong_direction.episodes} episodes, corrected p50/p90 ${f0(inv.wrong_direction.ttc_p50_s ?? NaN)}/${f0(inv.wrong_direction.ttc_p90_s ?? NaN)} s, ${f0(inv.wrong_direction.ttc_fixes_p50 ?? NaN)}/${f0(inv.wrong_direction.ttc_fixes_p90 ?? NaN)} fixes`,
  `    wrong-direction buses ${inv.wrong_direction.buses}; first backward fix → switch p50/p90/max ${f0(inv.wrong_direction.switch_p50_s ?? NaN)}/${f0(inv.wrong_direction.switch_p90_s ?? NaN)}/${f0(inv.wrong_direction.switch_max_s ?? NaN)} s; held on route while wrong ${inv.wrong_direction.held_while_wrong} samples`,
  `    feed direction label wrong (fixes alone): ${inv.feed_label_wrong.bus_s} bus-s of ${inv.feed_label_wrong.labelled_s} labelled (${pc3(inv.feed_label_wrong.share)}), ${inv.feed_label_wrong.buses} buses; once received, still drawn moving along the wrong label in ${inv.feed_label_wrong.shown_on_wrong_label} of ${inv.feed_label_wrong.samples} samples (${pc3(inv.feed_label_wrong.shown_on_wrong_label / Math.max(1, inv.feed_label_wrong.samples))})`,
  `  4 false off-route: ${pc3(inv.off_route.share)} (${inv.off_route.count} of ${inv.off_route.n}), worst ${inv.off_route.worst_m} m; >75 m from snapped truth ${pc3(inv.off_route.literal_share)}`,
  `  display error p50/p90 (m): matched ${inv.display_error.matched.p50}/${inv.display_error.matched.p90} n=${inv.display_error.matched.n}, unmatched ${inv.display_error.unmatched.p50}/${inv.display_error.unmatched.p90} n=${inv.display_error.unmatched.n}`,
  `  5 far (>500 m): ${inv.far.count} (${pc3(inv.far.share)} of ${inv.far.n}); by cause ${Object.entries(
    inv.far.by_cause,
  )
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(', ')}`,
  ...inv.far.worst.map((c) => `      ${c.dist_m} m ${c.id} ${c.at}: ${c.cause}`),
];

// ── Report ──────────────────────────────────────────────────────────────────────────────────
const mins = ((tEnd - t0) / 60_000).toFixed(1);
out.push(
  `recording ${recPath.replace(/\\/g, '/').split('/').at(-1)}: ${snaps.length} snapshots, ${mins} min, day type ${dayType}; prior ${NO_PRIOR ? 'off' : 'on'}`,
);
out.push(`columns: p50/p90 on tune (first 2/3) | held-out (last 1/3)`);
out.push('position error at the next fix ts, predicted from the previous fix (m)');
out.push(row('trajeto: engine', pos.trajEngine));
out.push(row('trajeto: last raw fix', pos.trajRaw));
out.push(row('trajeto: last fix snap', pos.trajSnap));
out.push(row('no trajeto: engine', pos.noTrajEngine));
out.push(row('no trajeto: last raw', pos.noTrajRaw));
out.push(
  'position error at render time (snapshot arrival, +8 s), truth interpolated between fixes (m)',
);
out.push(row('trajeto: engine', rTraj.eng));
out.push(row('trajeto: last raw fix', rTraj.raw));
out.push(row('trajeto: last fix snap', rTraj.snap));
out.push(row('no trajeto: engine', rNo.eng));
out.push(row('no trajeto: last raw', rNo.raw));
out.push(row('  of which inferred: eng', rInf.eng));
out.push(row('  of which inferred: raw', rInf.raw));
ageBuckets.forEach((h, i) => {
  out.push(row(`  age ${h.label} engine`, rAge[i]!.eng));
  out.push(row(`  age ${h.label} raw`, rAge[i]!.raw));
});
out.push('position error at the next fix ts, by horizon (trajeto buses)');
horizonBuckets.forEach((h, i) => {
  out.push(row(`  h ${h.label} engine`, posByH[i]!.eng));
  out.push(row(`  h ${h.label} raw`, posByH[i]!.raw));
});
const offP = (p: number) => f0(pct(offsets, p));
out.push(
  `matching: ${assigned} route-assigned fixes (+${unknownPattern} unknown pattern), ${((100 * matched) / Math.max(1, assigned)).toFixed(1)}% matched ≤60 m (${repaired} on a repaired sibling); offset p50/p90/p99 ${offP(0.5)}/${offP(0.9)}/${offP(0.99)} m; backward jumps ${backward}`,
);
const worst = [...perTraj.entries()]
  .filter(([, v]) => v.n >= 10)
  .map(([id, v]) => ({ id, share: v.ok / v.n, n: v.n, med: pct(v.off, 0.5) }))
  .sort((a, b) => a.share - b.share || b.med - a.med || a.id.localeCompare(b.id))
  .slice(0, 5);
out.push(
  `  worst patterns: ${worst.map((w) => `${w.id} (${net.lineById.get(net.trajetoById.get(w.id)!.lineId)?.numero}) ${(100 * w.share).toFixed(0)}% of ${w.n}, med off ${f0(w.med)} m`).join('; ')}`,
);
out.push(`ETA abs error p50/p90 (s), bias = median signed error (+ = predicted late)`);
etaBuckets.forEach((b, i) => {
  const a = eta[i]!;
  out.push(` ${b.label}`);
  out.push(row('engine', a.eng, a.engS));
  out.push(row('constant 18 km/h', a.c18, a.c18S));
  out.push(row('schedule + delay', a.sch, a.schS));
  out.push(row(`blend ${BLEND} sched`, a.blend, a.blendS));
});
out.push(
  `unassigned buses (mid snapshot): ${unassigned}; moving ${unassignedMoving}; of those ${nearAny} within 30 m of some shape, lines within 30 m p50/p90 ${f0(pct(nearLines, 0.5))}/${f0(pct(nearLines, 0.9))}`,
);
out.push(...inferOut, repairLine, ...invOut);
let perfJson: JsonReport['perf'] = null;
if (PERF) {
  /** Ingest timing on a warm JIT: the whole recording through fresh engines, last of 3 runs. */
  const perfPass = (params: InferParamsT, hide: boolean): number[] => {
    let ms: number[] = [];
    for (let r = 0; r < 3; r++) {
      const e = newEngine();
      e.setInferParams(params);
      const lastT = new Map<string, number>();
      ms = [];
      for (const { fixes } of snaps) {
        const fresh: VehicleFix[] = [];
        for (const f of fixes) {
          const lt = lastT.get(f.id);
          if (lt !== undefined && f.transmittedAt <= lt) continue;
          lastT.set(f.id, f.transmittedAt);
          fresh.push(
            hide ? { ...f, trajetoId: null, lineId: null, lineNumber: null, sentido: null } : f,
          );
        }
        const a = performance.now();
        e.ingest(fresh);
        ms.push(performance.now() - a);
      }
    }
    return ms;
  };
  const passes = {
    off: perfPass({ infer: false, repair: false }, false),
    on: perfPass({}, false),
    hidden: perfPass({}, true),
  };
  perfJson = {
    views_ms: perfMs,
    views_vehicles: engine.views(tEnd).length,
    ingest: {
      inference_off: perfStats(passes.off),
      inference_on: perfStats(passes.on),
      all_hidden: perfStats(passes.hidden),
    },
  };
  out.push(`perf: views() ${perfMs.toFixed(3)} ms avg for ${perfJson.views_vehicles} vehicles`);
  out.push(perfLine('perf: inference off,', passes.off));
  out.push(perfLine('perf: inference on, ', passes.on));
  out.push(perfLine('perf: on, every assignment hidden,', passes.hidden));
}

// ── JSON report (--json) ────────────────────────────────────────────────────────────────────
/** p50/p90 rounded as the text report prints them (null where the text prints "–"), and n. */
interface Quant {
  p50: number | null;
  p90: number | null;
  n: number;
}
/** One text row: tune = first 2/3 of the recording, held_out = last 1/3. */
interface JsonRow {
  tune: Quant;
  held_out: Quant;
  bias?: { tune: number | null; held_out: number | null };
}
interface JsonInfer {
  coverage: number | null;
  acc_trajeto: number | null;
  acc_line: number | null;
  tta_p50_s: number | null;
  tta_p90_s: number | null;
  n: number;
  never: number;
}
interface JsonReport {
  recording: string;
  snapshots: number;
  minutes: number;
  day_type: DayType;
  prior: boolean;
  /** Position error at the next fix's ts (m). */
  position_next_fix: Record<string, JsonRow>;
  /** Position error at render time (m): the ratchet reads `render.trajeto_engine.held_out`. */
  position_render: Record<string, JsonRow>;
  /** ETA abs error (s) per horizon ("2 min", "5 min", "10 min") and method. */
  eta: Record<string, Record<'engine' | 'constant_18kmh' | 'schedule_delay' | 'blend', JsonRow>>;
  blend: number;
  inference: Record<string, { tune: JsonInfer; test: JsonInfer }>;
  perf: { views_ms: number; views_vehicles: number; ingest: Record<string, IngestStats> } | null;
  /** Rider-visible invariants on the whole recording (see scripts/eval/invariants.ts). */
  invariants: InvariantReport;
}
type InvariantReport = import('./invariants').InvariantReport;
const num = (x: number): number | null => (Number.isFinite(x) ? Math.round(x) : null);
const frac = (x: number): number | null =>
  Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null;
const quant = (b: number[]): Quant => ({
  p50: num(pct(b, 0.5)),
  p90: num(pct(b, 0.9)),
  n: b.length,
});
const jrow = (b: Bins, signed?: Bins): JsonRow => ({
  tune: quant(b[0]),
  held_out: quant(b[1]),
  ...(signed
    ? { bias: { tune: num(pct(signed[0], 0.5)), held_out: num(pct(signed[1], 0.5)) } }
    : {}),
});
const jinfer = (s: InferScore): JsonInfer => ({
  coverage: frac(s.cov),
  acc_trajeto: frac(s.accT),
  acc_line: frac(s.accL),
  tta_p50_s: num(s.tta50),
  tta_p90_s: num(s.tta90),
  n: s.n,
  never: s.never,
});

if (JSON_OUT) {
  const report: JsonReport = {
    recording: recPath.replace(/\\/g, '/').split('/').at(-1)!,
    snapshots: snaps.length,
    minutes: Number(mins),
    day_type: dayType,
    prior: !NO_PRIOR,
    position_next_fix: {
      trajeto_engine: jrow(pos.trajEngine),
      trajeto_last_raw: jrow(pos.trajRaw),
      trajeto_last_snap: jrow(pos.trajSnap),
      no_trajeto_engine: jrow(pos.noTrajEngine),
      no_trajeto_last_raw: jrow(pos.noTrajRaw),
      ...Object.fromEntries(
        horizonBuckets.flatMap((h, i) => [
          [`h_${h.label}_engine`, jrow(posByH[i]!.eng)],
          [`h_${h.label}_raw`, jrow(posByH[i]!.raw)],
        ]),
      ),
    },
    position_render: {
      trajeto_engine: jrow(rTraj.eng),
      trajeto_last_raw: jrow(rTraj.raw),
      trajeto_last_snap: jrow(rTraj.snap),
      no_trajeto_engine: jrow(rNo.eng),
      no_trajeto_last_raw: jrow(rNo.raw),
      inferred_engine: jrow(rInf.eng),
      inferred_raw: jrow(rInf.raw),
      ...Object.fromEntries(
        ageBuckets.flatMap((h, i) => [
          [`age_${h.label}_engine`, jrow(rAge[i]!.eng)],
          [`age_${h.label}_raw`, jrow(rAge[i]!.raw)],
        ]),
      ),
    },
    eta: Object.fromEntries(
      etaBuckets.map((b, i) => {
        const a = eta[i]!;
        return [
          b.label,
          {
            engine: jrow(a.eng, a.engS),
            constant_18kmh: jrow(a.c18, a.c18S),
            schedule_delay: jrow(a.sch, a.schS),
            blend: jrow(a.blend, a.blendS),
          },
        ];
      }),
    ),
    blend: BLEND,
    inference: Object.fromEntries(
      Object.entries(inferScores).map(([m, v]) => [
        m,
        { tune: jinfer(v.tune), test: jinfer(v.test) },
      ]),
    ),
    perf: perfJson,
    invariants: inv,
  };
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(out.join('\n'));
}
