/**
 * Replays the recordings through the fence of a server alert (src/aviso/cerca.ts, docs/avisos.md) and
 * scores when it would have fired against when the bus really got there.
 *
 *   node scripts/eval/cerca.ts [recording.ndjson ...] [--check] [--json]
 *
 * For every bus the feed labelled and that the recording follows past a stop of its trajeto, two
 * alerts are set, as the app sets them, and replayed on the recorded reads (the fleet, as the Durable
 * Object reads it):
 *
 * - "ponto": fires when the bus passes the stop the app suggests (`pontoSugerido`, 8 min upstream).
 *   Target instant: the bus's recorded crossing of that stop.
 * - "faltar 5 min": the fence is set when the bus is 10 min away, from the bus's own measured speed
 *   (the engine's ETA, as the device uses). Target instant: the bus's recorded arrival
 *   minus 5 min.
 *
 * The crossing instants are interpolated between recorded fixes on the whole trajeto, apart from
 * the fence's simplified stretch. Score: the share of fired alerts within 2 min of the target and the
 * share of buses whose alert never fired. `--check` fails under 80 % within 2 min (ROTEIRO A3).
 */
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Trajeto, VehicleFix } from '../../src/core/types';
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
        /* not a file: fall through */
      }
    }
    return nextResolve(specifier, context);
  },
});

const root = resolve(import.meta.dirname, '../..');
const load = async <T>(rel: string): Promise<T> =>
  (await import(pathToFileURL(join(root, rel)).href)) as T;
const { decodeNetwork, decodeSchedules, dayTypeOf } =
  await load<typeof import('../../src/data/codec')>('src/data/codec.ts');
const { createEngine, pacePriorFromSchedules } =
  await load<typeof import('../../src/engine/index')>('src/engine/index.ts');
const { feedTrajetoResolver } = await load<typeof import('../../src/engine/feedTrajeto')>(
  'src/engine/feedTrajeto.ts',
);
const { slimUpstream } =
  await load<typeof import('../../src/realtime/wire')>('src/realtime/wire.ts');
const cerca = await load<typeof import('../../src/aviso/cerca')>('src/aviso/cerca.ts');

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const JSON_OUT = args.includes('--json');
const files = args.filter((a) => !a.startsWith('--'));
if (files.length === 0) {
  for (const f of readdirSync(join(root, 'fixtures/live')).sort())
    if (f.endsWith('.ndjson')) files.push(join(root, 'fixtures/live', f));
}

const net = decodeNetwork(
  JSON.parse(readFileSync(join(root, 'public/data/network.json'), 'utf8')) as EncodedNetwork,
);
const schedules = decodeSchedules(
  JSON.parse(readFileSync(join(root, 'public/data/schedules.json'), 'utf8')) as EncodedSchedules,
);
const labelled = feedTrajetoResolver(net);

type Leitura = import('../../src/aviso/cerca').Leitura;
interface Read extends Leitura {
  /** Feed label after resolving the trajeto. */
  trajetoId: string | null;
}
interface Snap {
  /** Our clock when the read arrived, seconds. */
  T: number;
  rows: Read[];
  fixes: VehicleFix[];
}

function readRecording(path: string): Snap[] {
  const snaps: Snap[] = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const { fetchedAt, payload } = JSON.parse(line) as { fetchedAt: number; payload: unknown };
    const slim = slimUpstream(payload);
    if (!slim) continue;
    const fixes = slim.v.map((v) =>
      labelled({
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
      } as VehicleFix),
    );
    const rows = slim.v.map((v, k): Read => ({
      i: v.i,
      a: v.a,
      o: v.o,
      b: v.b,
      t: v.t,
      r: v.r,
      trajetoId: fixes[k]!.trajetoId,
    }));
    snaps.push({ T: fetchedAt / 1000, rows, fixes });
  }
  return snaps.sort((x, y) => x.T - y.T);
}

interface Pt {
  t: number;
  s: number;
}

/** One bus on one trajeto: its fixes as (GPS time, metres along the whole trajeto), advancing only. */
function followed(snaps: readonly Snap[], trajeto: Trajeto): Map<string, Pt[]> {
  const out = new Map<string, Pt[]>();
  const local = cerca.localizar(trajeto.shape);
  for (const sn of snaps) {
    for (const r of sn.rows) {
      if (r.trajetoId !== trajeto.id || r.r !== trajeto.lineId) continue;
      const p = cerca.projetar(trajeto.shape, r.a, r.o, local);
      if (p.lateralM > 50) continue;
      const list = out.get(r.i) ?? [];
      const last = list.at(-1);
      if (last && (r.t <= last.t || p.s < last.s - 30)) continue;
      if (last && p.s - last.s > 600) continue;
      list.push({ t: r.t, s: Math.max(p.s, last?.s ?? 0) });
      out.set(r.i, list);
    }
  }
  return out;
}

/** When the track passes `s`: interpolated between the two fixes that straddle it, within 60 s. */
function crossing(track: readonly Pt[], s: number): number | null {
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1]!;
    const b = track[i]!;
    if (a.s < s && b.s >= s && b.t - a.t <= 60)
      return a.t + ((s - a.s) / (b.s - a.s)) * (b.t - a.t);
  }
  return null;
}

interface Case {
  mode: 'ponto' | 'min5';
  /** Seconds between when the alert fired and the bus's recorded crossing of the fence's target; null: never fired. */
  erro: number | null;
  /** "min5" only: seconds between when it fired and 5 min before the bus's recorded arrival. */
  erroAteOPonto?: number | null;
}

const LEAD_MIN = 5;
/** Alerts are set when the bus is this far (minutes of its own speed) from the stop. */
const SET_AT_MIN = 10;

function replay(
  snaps: readonly Snap[],
  cerc: import('../../src/aviso/cerca').Cerca,
  from: number,
  until: number,
): { firedAt: number } | null {
  const memo: import('../../src/aviso/cerca').Memoria = new Map();
  for (const sn of snaps) {
    if (sn.T < from) continue;
    if (sn.T > until) break;
    const d = cerca.passo(cerc, memo, sn.rows);
    if (d) return { firedAt: sn.T };
  }
  return null;
}

interface Request {
  trajeto: Trajeto;
  stopId: string;
  stopDistM: number;
  busId: string;
  /** GPS time at which the rider sets the alert. */
  setAt: number;
  arrive: number;
  busS: number;
  track: readonly Pt[];
}
const cases: Case[] = [];
for (const path of files) {
  const requests: Request[] = [];
  const snaps = readRecording(path);
  for (const trajeto of net.trajetos) {
    if (trajeto.stops.length < 8) continue;
    const buses = followed(snaps, trajeto);
    for (const [busId, track] of buses) {
      if (track.length < 12) continue;
      // One alert of each kind per bus and trajeto: the cases are about different buses, not neighbouring stops.
      let doneUp = false;
      let doneMin = 0;
      let lastMinStop = -Infinity;
      for (const stop of trajeto.stops) {
        const arrive = crossing(track, stop.distM);
        if (arrive === null || stop.distM < 2500) continue;

        const up = cerca.pontoSugerido(trajeto.stops, stop.distM, 8);
        const upCross = up && crossing(track, up.distM);
        if (!doneUp && up && upCross) {
          doneUp = true;
          const c = cerca.construirCerca(trajeto.lineId, trajeto, up.distM);
          const r = c && replay(snaps, c, upCross - 20 * 60, upCross + 5 * 60);
          if (c) cases.push({ mode: 'ponto', erro: r ? r.firedAt - upCross : null });
        }

        // Faltar 5 min: set when the bus is 10 min away; the engine's ETA says how fast it goes.
        const v0 = track.find((p) => p.t >= arrive - SET_AT_MIN * 60);
        if (doneMin < 3 && stop.distM - lastMinStop > 3000 && v0 && v0.s < stop.distM - 600) {
          doneMin++;
          lastMinStop = stop.distM;
          requests.push({
            trajeto,
            stopId: stop.stopId,
            stopDistM: stop.distM,
            busId,
            setAt: v0.t,
            arrive,
            busS: v0.s,
            track,
          });
        }
        if (doneUp && doneMin >= 3) break;
      }
    }
  }

  // The engine, fed the recording as the app is, gives each bus's distance and ETA at the stop.
  const engine = createEngine(net, {
    pacePrior: pacePriorFromSchedules(net, schedules, dayTypeOf(new Date(snaps[0]!.T * 1000))),
  });
  const prev = new Map<string, number>();
  const pending = requests.slice().sort((x, y) => x.setAt - y.setAt);
  let next = 0;
  for (const sn of snaps) {
    const fresh = sn.fixes.filter((f) => {
      const p = prev.get(f.id);
      if (p !== undefined && f.transmittedAt <= p) return false;
      prev.set(f.id, f.transmittedAt);
      return true;
    });
    engine.ingest(fresh);
    while (next < pending.length && pending[next]!.setAt <= sn.T - 1) {
      const q = pending[next++]!;
      const a = engine
        .arrivals(q.stopId, sn.T * 1000)
        .find((x) => x.vehicleId === q.busId && x.trajetoId === q.trajeto.id);
      if (!a || a.etaSec < LEAD_MIN * 60 + 120) continue;
      const alvo = cerca.alvoPorMinutos(
        q.stopDistM,
        LEAD_MIN,
        a.distM / a.etaSec,
        cerca.LATENCIA_TIPICA_S,
      );
      if (alvo === null || alvo < q.busS) continue;
      const c = cerca.construirCerca(q.trajeto.lineId, q.trajeto, alvo);
      if (!c) continue;
      const cross = crossing(q.track, alvo);
      if (cross === null) continue;
      const r = replay(snaps, c, sn.T, q.arrive + 5 * 60);
      cases.push({
        mode: 'min5',
        erro: r ? r.firedAt - cross : null,
        erroAteOPonto: r ? r.firedAt - (q.arrive - LEAD_MIN * 60) : null,
      });
    }
  }
}

const pct = (xs: number[], p: number): number => {
  const s = Float64Array.from(xs).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN;
};
const report = (['ponto', 'min5'] as const).map((mode) => {
  const mine = cases.filter((c) => c.mode === mode);
  const fired = mine.filter((c) => c.erro !== null).map((c) => c.erro!);
  const within = fired.filter((e) => Math.abs(e) <= 120).length;
  return {
    mode,
    cases: mine.length,
    fired: fired.length,
    firedPct: mine.length ? (100 * fired.length) / mine.length : NaN,
    within2minPct: fired.length ? (100 * within) / fired.length : NaN,
    medianErrorS: pct(fired, 0.5),
    p90AbsErrorS: pct(fired.map(Math.abs), 0.9),
    ...(mode === 'min5'
      ? {
          // Information, not gated: the engine's ETA error over the 10 min before the stop.
          endToEndWithin2minPct: (() => {
            const e = mine.flatMap((c) => (c.erroAteOPonto == null ? [] : [c.erroAteOPonto]));
            return e.length ? (100 * e.filter((x) => Math.abs(x) <= 120).length) / e.length : NaN;
          })(),
        }
      : {}),
  };
});

if (JSON_OUT) console.log(JSON.stringify(report));
else {
  for (const r of report)
    console.log(
      `${r.mode.padEnd(6)} cases ${r.cases}  fired ${r.firedPct.toFixed(0)} %  within 2 min ${r.within2minPct.toFixed(0)} %  median ${r.medianErrorS.toFixed(0)} s  p90 |erro| ${r.p90AbsErrorS.toFixed(0)} s` +
        ('endToEndWithin2minPct' in r
          ? `  (vs 5 min before arrival: ${r.endToEndWithin2minPct.toFixed(0)} % within 2 min)`
          : ''),
    );
}
if (CHECK && report.some((r) => !(r.cases >= 20 && r.within2minPct >= 80))) {
  console.error('cerca: under 80 % of alerts within 2 min of the target, or too few cases');
  process.exit(1);
}
