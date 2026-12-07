/**
 * What feeding the engine only a subset of the fleet (src/realtime/subset.ts) does to precision.
 *
 *   node scripts/eval/subset.ts [recording.ndjson ...] [--margin=300,1000] [--probe=0,2] [--json]
 *
 * For every line with a feed-labelled bus in the recording, the recording is replayed twice through
 * the real engine: once with the whole fleet (what the app did before) and once filtered the way
 * the server filters a request for that line (`linhas=<line>` plus a box around the line's shapes,
 * grown by `--margin` metres, for buses with no feed line, plus one labelled bus in `--probe` as
 * a probe; 0 = none). Every margin × probe pair is a subset run. The same buses are scored in all:
 *
 * - position: render-time error of the line's feed-labelled buses with a trajeto (snapshot arrival
 *   and +8 s; truth interpolated between raw fixes ≤ 45 s apart), as `position_render` in replay.ts;
 * - ETA: abs error at 2/5/10 min of the line's labelled buses, truth = the passage interpolated
 *   between the whole run's matched fixes (the same truth for both runs), as in replay.ts;
 * - inference: feed assignments hidden (replay.ts "cold" mode, untrusted labels left out), then
 *   filtered as the server would (every hidden bus has no line, so it comes in by the box). Rows
 *   are hidden fixes whose true public line is the requested one: coverage (share of bus-time with
 *   an accepted inference) and accuracy (share of accepted bus-time on the right line). False
 *   positives: bus-time of buses of another line accepted onto the requested one (they would be
 *   drawn on its map). The subset runs both candidate rules: every line near the bus (the app) and
 *   only the requested lines (`candidateLines`).
 *
 * Pooled over every line; deterministic for a given recording.
 */
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VehicleFix } from '../../src/core/types';
import type { EncodedNetwork, EncodedSchedules } from '../../src/data/codec';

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
        /* not a file */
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
const { subsetMatcher, growBox, shapeBox } =
  await load<typeof import('../../src/realtime/subset')>('src/realtime/subset.ts');
const { haversineM } = await load<typeof import('../../src/core/geo')>('src/core/geo.ts');

const args = process.argv.slice(2);
const flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? null;
const JSON_OUT = args.includes('--json');
const MARGINS = (flag('margin') ?? '300,1000').split(',').map(Number);
const PROBES = (flag('probe') ?? '0,2').split(',').map(Number);
const CONFIGS = MARGINS.flatMap((margin) => PROBES.map((probe) => ({ margin, probe })));
const files = args.filter((a) => !a.startsWith('--'));
const recordings = files.length
  ? files
  : readdirSync(join(root, 'fixtures/live'))
      .filter((f) => f.endsWith('.ndjson'))
      .sort()
      .map((f) => join(root, 'fixtures/live', f));

const net = decodeNetwork(
  JSON.parse(readFileSync(join(root, 'public/data/network.json'), 'utf8')) as EncodedNetwork,
);
const schedules = decodeSchedules(
  JSON.parse(readFileSync(join(root, 'public/data/schedules.json'), 'utf8')) as EncodedSchedules,
);
const publicLine = (lineId: string) => net.lineById.get(lineId)?.numero ?? lineId;
const lineOfTraj = (t: string) => net.trajetoById.get(t)?.lineId ?? null;

type Engine = ReturnType<typeof createEngine>;
interface Snap {
  T: number;
  fixes: VehicleFix[];
}

function pct(xs: number[], p: number): number {
  if (!xs.length) return NaN;
  const s = Float64Array.from(xs).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
}
const r0 = (x: number) => (Number.isFinite(x) ? Math.round(x) : null);
const r3 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);

const ETA_BUCKETS = [
  { label: '2 min', lo: 90, hi: 150 },
  { label: '5 min', lo: 240, hi: 360 },
  { label: '10 min', lo: 540, hi: 660 },
];

/** Feed labels as the engine reads them: line and direction, not the recorded pattern id. */
const labelled = feedTrajetoResolver(net);

function loadSnaps(file: string): Snap[] {
  const out: Snap[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const { fetchedAt, payload } = JSON.parse(line) as { fetchedAt: number; payload: unknown };
    const slim = slimUpstream(payload);
    if (!slim) continue;
    out.push({
      T: fetchedAt,
      fixes: slim.v
        .map((v): VehicleFix => ({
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
        }))
        .map(labelled),
    });
  }
  return out.sort((a, b) => a.T - b.T);
}

/** Server-side filter of one request for `lineId` (the client sends one box per line). */
function keepFor(lineId: string, margin: number, probe: number): (f: VehicleFix) => boolean {
  const raw = shapeBox(net, lineId);
  const box = raw ? growBox(raw, margin) : null;
  const m = subsetMatcher({ lines: [lineId], boxes: box ? [box] : [], ids: [], probe });
  return (f) => m({ i: f.id, l: f.prefixo, r: f.lineId, a: f.lat, o: f.lng });
}

function evaluate(file: string) {
  const snaps = loadSnaps(file);
  const t0 = snaps[0]!.T;
  const prior = pacePriorFromSchedules(net, schedules, dayTypeOf(new Date(t0)));
  const newEngine = (): Engine => createEngine(net, { pacePrior: prior });

  // Per-vehicle raw history (render truth) and the feed's labels.
  const history = new Map<string, VehicleFix[]>();
  {
    const last = new Map<string, number>();
    for (const { fixes } of snaps)
      for (const f of fixes) {
        if ((last.get(f.id) ?? -Infinity) >= f.transmittedAt) continue;
        last.set(f.id, f.transmittedAt);
        let h = history.get(f.id);
        if (!h) history.set(f.id, (h = []));
        h.push(f);
      }
  }
  const truthAt = (id: string, at: number): [number, number] | null => {
    const h = history.get(id)!;
    let i = 0;
    while (i < h.length && h[i]!.transmittedAt < at) i++;
    if (i === 0 || i >= h.length) return null;
    const p0 = h[i - 1]!;
    const p1 = h[i]!;
    if (p1.transmittedAt - p0.transmittedAt > 45_000) return null;
    const fr = (at - p0.transmittedAt) / (p1.transmittedAt - p0.transmittedAt);
    return [p0.lat + fr * (p1.lat - p0.lat), p0.lng + fr * (p1.lng - p0.lng)];
  };

  /** Feed passes through `keep` (after `hide`), engine ingests; `each` runs after every snapshot. */
  function run(
    e: Engine,
    keep: ((f: VehicleFix) => boolean) | null,
    hide: ((f: VehicleFix) => VehicleFix) | null,
    each: (T: number, ingested: VehicleFix[], orig: Map<string, VehicleFix>) => void,
  ) {
    const last = new Map<string, number>();
    for (const { T, fixes } of snaps) {
      const fresh: VehicleFix[] = [];
      const orig = new Map<string, VehicleFix>();
      for (const f of fixes) {
        const g = hide ? hide(f) : f;
        if (keep && !keep(g)) continue;
        if ((last.get(f.id) ?? -Infinity) >= f.transmittedAt) continue;
        last.set(f.id, f.transmittedAt);
        fresh.push(g);
        orig.set(f.id, f);
      }
      e.ingest(fresh);
      each(T, fresh, orig);
    }
  }

  // Whole run with real labels: matched tracks give the passage truth for ETA.
  interface Seg {
    traj: string;
    t: number[];
    d: number[];
  }
  const tracks = new Map<string, Seg[]>();
  {
    const e = newEngine();
    run(e, null, null, (_T, fresh) => {
      for (const f of fresh) {
        const m = e.fixMatch(f.id);
        if (!m || f.lineId === null) continue;
        let segs = tracks.get(f.id);
        if (!segs) tracks.set(f.id, (segs = []));
        let s = segs.at(-1);
        if (!s || s.traj !== m.trajetoId || m.distM < s.d.at(-1)! - 100) {
          s = { traj: m.trajetoId, t: [], d: [] };
          segs.push(s);
        }
        s.t.push(f.transmittedAt);
        s.d.push(m.distM);
      }
    });
  }
  const passage = (id: string, traj: string, sd: number, after: number): number => {
    for (const s of tracks.get(id) ?? []) {
      if (s.traj !== traj) continue;
      for (let i = 1; i < s.d.length; i++) {
        if (s.t[i]! < after) continue;
        if (s.d[i - 1]! < sd && sd <= s.d[i]!) {
          if (s.t[i]! - s.t[i - 1]! > 120_000) return NaN;
          return (
            s.t[i - 1]! + ((sd - s.d[i - 1]!) / (s.d[i]! - s.d[i - 1]!)) * (s.t[i]! - s.t[i - 1]!)
          );
        }
      }
    }
    return NaN;
  };

  /** Position and ETA samples of `lineId`'s labelled buses from one run (null line = all lines). */
  interface Prec {
    pos: number[];
    eta: number[][];
  }
  function precision(
    keep: ((f: VehicleFix) => boolean) | null,
    only: Set<string> | null,
  ): Map<string, Prec> {
    const out = new Map<string, Prec>();
    const acc = (l: string) => {
      let p = out.get(l);
      if (!p) out.set(l, (p = { pos: [], eta: ETA_BUCKETS.map(() => []) }));
      return p;
    };
    const e = newEngine();
    const lastFix = new Map<string, VehicleFix>();
    run(e, keep, null, (T, fresh) => {
      for (const f of fresh) lastFix.set(f.id, f);
      for (const [id, f] of lastFix) {
        if (!f.lineId || !f.trajetoId || !net.trajetoById.has(f.trajetoId)) continue;
        if (only && !only.has(f.lineId)) continue;
        const p = acc(f.lineId);
        for (const dt of [0, 8000]) {
          const at = T + dt;
          if ((at - f.transmittedAt) / 1000 > 120) continue;
          const v = e.predict(id, at);
          const tr = truthAt(id, at);
          if (v && tr) p.pos.push(haversineM(v.lat, v.lng, tr[0], tr[1]));
        }
        const m = e.fixMatch(id);
        const v = e.predict(id, T);
        if (!m || v?.distM == null) continue;
        const traj = net.trajetoById.get(m.trajetoId)!;
        for (const st of traj.stops) {
          if (st.distM < v.distM + 20) continue;
          if (st.distM > v.distM + 9000) break;
          const eta = e.etaTo(id, st.stopId, st.distM, T);
          if (eta === null) continue;
          const truth = passage(id, traj.id, st.distM, f.transmittedAt);
          if (!Number.isFinite(truth)) continue;
          const lead = (truth - T) / 1000;
          const b = ETA_BUCKETS.findIndex((x) => lead >= x.lo && lead <= x.hi);
          if (b >= 0) p.eta[b]!.push(Math.abs(T + eta * 1000 - truth) / 1000);
        }
      }
    });
    return out;
  }

  // Trusted labels: fixes the engine matches on their feed trajeto without repair (as replay.ts).
  const trusted = new Set<string>();
  {
    const e = newEngine();
    e.setInferParams({ repair: false });
    run(e, null, null, (_T, fresh) => {
      for (const f of fresh)
        if (f.trajetoId && net.trajetoById.has(f.trajetoId) && e.fixMatch(f.id))
          trusted.add(`${f.id}@${f.transmittedAt}`);
    });
  }
  const everAssigned = new Set<string>();
  for (const [id, h] of history)
    if (h.some((f) => f.trajetoId && net.trajetoById.has(f.trajetoId))) everAssigned.add(id);
  const hide = (f: VehicleFix): VehicleFix =>
    everAssigned.has(f.id)
      ? { ...f, trajetoId: null, sentido: null, lineId: null, lineNumber: null }
      : f;
  const weight = (id: string, t: number): number => {
    const h = history.get(id)!;
    const k = h.findIndex((x) => x.transmittedAt === t);
    const next = h[k + 1];
    return next ? Math.min(90, (next.transmittedAt - t) / 1000) : 30;
  };

  interface Inf {
    all: number; // hidden bus-seconds whose truth is the line
    acc: number; // of those, with an accepted inference
    ok: number; // of those, on the right public line
    fp: number; // bus-seconds of other lines' buses accepted onto the line
  }
  const zero = (): Inf => ({ all: 0, acc: 0, ok: 0, fp: 0 });
  /** Inference scores per requested line from one run. */
  function inference(
    keep: ((f: VehicleFix) => boolean) | null,
    params: Record<string, unknown>,
    only: string | null,
  ): Map<string, Inf> {
    const out = new Map<string, Inf>();
    const get = (l: string) => {
      let x = out.get(l);
      if (!x) out.set(l, (x = zero()));
      return x;
    };
    const e = newEngine();
    e.setInferParams(params);
    run(e, keep, hide, (_T, fresh, orig) => {
      for (const g of fresh) {
        const f = orig.get(g.id)!;
        if (!everAssigned.has(f.id)) continue;
        const truthT = f.trajetoId && net.trajetoById.has(f.trajetoId) ? f.trajetoId : null;
        if (!truthT || !trusted.has(`${f.id}@${f.transmittedAt}`)) continue;
        const truth = publicLine(lineOfTraj(truthT)!);
        const r = e.trajetoOf(f.id);
        const got = r?.inferred && r.trajetoId ? lineOfTraj(r.trajetoId) : null;
        const gotNum = got ? publicLine(got) : null;
        const w = weight(f.id, f.transmittedAt);
        const truthLine = lineOfTraj(truthT)!;
        if (!only || only === truthLine) {
          const x = get(only ?? truthLine);
          x.all += w;
          if (gotNum) {
            x.acc += w;
            if (gotNum === truth) x.ok += w;
          }
        }
        if (got && gotNum !== truth && (!only || publicLine(only) === gotNum))
          get(only ?? got).fp += w;
      }
    });
    return out;
  }

  const lines = [...new Set(snaps.flatMap((s) => s.fixes.map((f) => f.lineId)))]
    .filter((l): l is string => !!l && net.lineById.has(l))
    .sort();

  const wholePrec = precision(null, new Set(lines));
  const wholeInf = inference(null, {}, null);
  const pool = () => ({ pos: [] as number[], eta: ETA_BUCKETS.map(() => [] as number[]) });
  const W = pool();
  const addPrec = (dst: ReturnType<typeof pool>, p: Prec | undefined) => {
    if (!p) return;
    dst.pos.push(...p.pos);
    p.eta.forEach((xs, i) => dst.eta[i]!.push(...xs));
  };
  for (const l of lines) addPrec(W, wholePrec.get(l));
  const sumInf = (m: Map<string, Inf>, ls: string[]) => {
    const t = zero();
    for (const l of ls) {
      const x = m.get(l);
      if (!x) continue;
      t.all += x.all;
      t.acc += x.acc;
      t.ok += x.ok;
      t.fp += x.fp;
    }
    return t;
  };
  // The whole run's scores restricted to the lines' truth (each hidden bus counts for its own line).
  const wholeI = sumInf(wholeInf, lines);

  const perMargin = CONFIGS.map(({ margin, probe }) => {
    const S = pool();
    const near = zero();
    const only = zero();
    const buses: number[] = [];
    for (const l of lines) {
      const keep = keepFor(l, margin, probe);
      addPrec(S, precision(keep, new Set([l])).get(l));
      const a = inference(keep, {}, l).get(l);
      const b = inference(keep, { candidateLines: new Set([l]) }, l).get(l);
      for (const [dst, x] of [
        [near, a],
        [only, b],
      ] as const) {
        if (!x) continue;
        dst.all += x.all;
        dst.acc += x.acc;
        dst.ok += x.ok;
        dst.fp += x.fp;
      }
      buses.push(snaps[snaps.length >> 1]!.fixes.filter(keep).length);
    }
    return { margin, probe, S, near, only, busesP50: pct(buses, 0.5) };
  });

  const precJson = (p: ReturnType<typeof pool>) => ({
    position_p50_m: r0(pct(p.pos, 0.5)),
    position_p90_m: r0(pct(p.pos, 0.9)),
    n_position: p.pos.length,
    eta_2min_p90_s: r0(pct(p.eta[0]!, 0.9)),
    eta_5min_p90_s: r0(pct(p.eta[1]!, 0.9)),
    eta_10min_p90_s: r0(pct(p.eta[2]!, 0.9)),
    n_eta: p.eta.map((x) => x.length),
  });
  const infJson = (x: Inf) => ({
    coverage: r3(x.acc / Math.max(1e-9, x.all)),
    accuracy_line: r3(x.ok / Math.max(1e-9, x.acc)),
    false_positive_min: r0(x.fp / 60),
    hidden_min: r0(x.all / 60),
  });
  return {
    recording: file.replace(/\\/g, '/').split('/').at(-1)!,
    lines: lines.length,
    whole: { precision: precJson(W), inference: infJson(wholeI) },
    subset: perMargin.map((m) => ({
      margin_m: m.margin,
      probe_every: m.probe,
      buses_per_request_p50: m.busesP50,
      precision: precJson(m.S),
      inference_near_lines: infJson(m.near),
      inference_requested_only: infJson(m.only),
    })),
  };
}

const reports = recordings.map(evaluate);
if (JSON_OUT) console.log(JSON.stringify(reports, null, 2));
else {
  for (const r of reports) {
    console.log(`${r.recording}: ${r.lines} lines, each requested alone`);
    const p = (x: ReturnType<typeof evaluate>['whole']['precision']) =>
      `pos p50/p90 ${x.position_p50_m}/${x.position_p90_m} m (n=${x.n_position}); ETA p90 2/5/10 min ${x.eta_2min_p90_s}/${x.eta_5min_p90_s}/${x.eta_10min_p90_s} s (n=${x.n_eta.join('/')})`;
    const i = (x: ReturnType<typeof evaluate>['whole']['inference']) =>
      `cov ${x.coverage} acc ${x.accuracy_line} false+ ${x.false_positive_min} min of ${x.hidden_min} hidden min`;
    console.log(`  whole fleet      ${p(r.whole.precision)}`);
    console.log(`                   inference ${i(r.whole.inference)}`);
    for (const s of r.subset) {
      console.log(
        `  subset +${s.margin_m} m, probes 1/${s.probe_every || '-'}: ${p(s.precision)}; buses/request p50 ${s.buses_per_request_p50}`,
      );
      console.log(`                   inference, every near line ${i(s.inference_near_lines)}`);
      console.log(`                   inference, requested only  ${i(s.inference_requested_only)}`);
    }
  }
}
