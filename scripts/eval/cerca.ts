/**
 * Replays the recordings through the fence of a server alert (src/aviso/cerca.ts, docs/avisos.md) and
 * scores when it would have fired against when the bus really got there.
 *
 *   node scripts/eval/cerca.ts [recording.ndjson ...] [--check] [--json]
 *
 * "chegada": for every bus the feed labelled and that the recording follows past a stop of its
 * trajeto (up to three stops per bus, over 3 km apart), the alert of that stop is set 20 min before
 * and replayed on the recorded reads of that bus. Target instant: the bus's recorded crossing of the
 * stop, interpolated on the whole trajeto, apart from the fence's simplified stretch. Score: the
 * share that fired, the share of those within 1 and 2 min of the target, and where the bus was.
 * `--check` fails under 98 % fired or 90 % within 1 min.
 *
 * "outro sentido": the same fences against the whole recorded fleet but the buses of that trajeto:
 * how many rang by a bus the feed placed on another trajeto of the line. `--check` fails over 2 %.
 *
 * "provavel": the alert of a stop every 1.5 km, set 10 min ahead, with every label hidden, so only
 * the "linha provável" path can fire: a bus counts for the line it last reported at least
 * `SEM_LINHA_S` earlier, as one that lost its label that long ago. Score: the share of fired alerts
 * whose bus was in fact reporting another line at that read (reads where it reported none are left
 * out). Information, not gated.
 */
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Trajeto, VehicleFix } from '../../src/core/types';
import type { EncodedNetwork } from '../../src/data/codec';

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
const { decodeNetwork } = await load<typeof import('../../src/data/codec')>('src/data/codec.ts');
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
      d: v.d,
      trajetoId: fixes[k]!.trajetoId,
    }));
    snaps.push({ T: fetchedAt / 1000, rows });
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
  /** Seconds between when the alert fired and the bus's recorded crossing of the stop; null: never fired. */
  erro: number | null;
  /** Metres of the bus past the stop (negative: before it) when the alert fired. */
  distM: number | null;
}

/** Alerts are set this long before the bus gets to the stop. */
const SET_BEFORE_S = 20 * 60;
/** Stops nearer than this to the start of the line leave no room to follow a bus up to them. */
const STOP_MIN_M = 1500;
/** How long before each read the hidden labels were last seen. */
const SEM_LINHA_S = 300;

type Cerca = import('../../src/aviso/cerca').Cerca;

/** The read at which the fence fired and the bus that fired it. */
function replay(
  snaps: readonly Snap[],
  cerc: Cerca,
  from: number,
  until: number,
  keep: (r: Read) => boolean,
): { T: number; row: Read } | null {
  const memo: import('../../src/aviso/cerca').Memoria = new Map();
  for (const sn of snaps) {
    if (sn.T < from) continue;
    if (sn.T > until) break;
    const d = cerca.passo(cerc, memo, sn.rows.filter(keep), new Map(), cerca.maisRecente(sn.rows));
    if (d) return { T: sn.T, row: sn.rows.find((r) => r.i === d.veiculo)! };
  }
  return null;
}

/** The fence with every label hidden: whether it fired, and the line the firing bus really reported. */
function replaySemLinha(
  snaps: readonly Snap[],
  cerc: Cerca,
  from: number,
  until: number,
): { linha: string | null } | null {
  const memo: import('../../src/aviso/cerca').Memoria = new Map();
  const ultima = new Map<string, string>();
  let seen = 0;
  for (const sn of snaps) {
    while (seen < snaps.length && snaps[seen]!.T <= sn.T - SEM_LINHA_S)
      for (const r of snaps[seen++]!.rows) if (r.r) ultima.set(r.i, r.r);
    if (sn.T < from) continue;
    if (sn.T > until) break;
    const hidden = sn.rows.map((r) => ({ ...r, r: null }));
    const d = cerca.passo(cerc, memo, hidden, ultima);
    if (d) return { linha: sn.rows.find((r) => r.i === d.veiculo)?.r ?? null };
  }
  return null;
}

/** Where the track is, metres along the trajeto, at time `t`. */
function posAt(track: readonly Pt[], t: number): number | null {
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1]!;
    const b = track[i]!;
    if (a.t <= t && b.t >= t && b.t - a.t <= 90)
      return a.s + ((t - a.t) / Math.max(1, b.t - a.t)) * (b.s - a.s);
  }
  return null;
}

const cases: Case[] = [];
const outroSentido = { cases: 0, fired: 0 };
const provaveis: ({ linha: string | null; alerta: string } | null)[] = [];
for (const path of files) {
  const snaps = readRecording(path);
  for (const trajeto of net.trajetos) {
    if (trajeto.stops.length < 8) continue;
    for (const [busId, track] of followed(snaps, trajeto)) {
      if (track.length < 12) continue;
      let done = 0;
      let lastStop = -Infinity;
      let lastProvavel = -Infinity;
      for (const stop of trajeto.stops) {
        const arrive = crossing(track, stop.distM);
        if (arrive === null || stop.distM < STOP_MIN_M) continue;
        const fence = cerca.cercaDaParada(trajeto.lineId, trajeto, stop.distM);
        if (!fence?.servidor) continue;
        // Many more targets than "chegada": few buses give the history this one needs.
        if (
          stop.distM - lastProvavel > 1500 &&
          arrive - SET_BEFORE_S / 2 >= snaps[0]!.T + SEM_LINHA_S
        ) {
          lastProvavel = stop.distM;
          const p = replaySemLinha(snaps, fence.cerca, arrive - SET_BEFORE_S / 2, arrive + 5 * 60);
          provaveis.push(p && { linha: p.linha, alerta: trajeto.lineId });
        }
        // Few per bus: the cases are about different buses, not neighbouring stops.
        if (done >= 3 || stop.distM - lastStop <= 3000) continue;
        done++;
        lastStop = stop.distM;
        const from = arrive - SET_BEFORE_S;
        const hit = replay(snaps, fence.cerca, from, arrive + 5 * 60, (r) => r.i === busId);
        const s = hit && posAt(track, hit.T);
        cases.push({
          erro: hit ? hit.T - arrive : null,
          distM: s == null ? null : s - stop.distM,
        });
        outroSentido.cases++;
        const other = replay(
          snaps,
          fence.cerca,
          from,
          arrive + 5 * 60,
          (r) => r.trajetoId !== trajeto.id,
        );
        if (other?.row.trajetoId && other.row.r === trajeto.lineId) outroSentido.fired++;
      }
    }
  }
}

const pct = (xs: number[], p: number): number => {
  const s = Float64Array.from(xs).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN;
};
const fired = cases.flatMap((c) => (c.erro === null ? [] : [c.erro]));
const dist = cases.flatMap((c) => (c.distM === null ? [] : [c.distM]));
const within = (s: number): number =>
  (100 * fired.filter((e) => Math.abs(e) <= s).length) / fired.length;
const chegada = {
  mode: 'chegada',
  cases: cases.length,
  fired: fired.length,
  firedPct: (100 * fired.length) / cases.length,
  within1minPct: within(60),
  within2minPct: within(120),
  medianErrorS: pct(fired, 0.5),
  distP10M: pct(dist, 0.1),
  distMedianM: pct(dist, 0.5),
  distP90M: pct(dist, 0.9),
};

const disparados = provaveis.filter((p) => p !== null);
const conhecidos = disparados.filter((p) => p.linha !== null);
const provavel = {
  mode: 'provavel',
  cases: provaveis.length,
  fired: disparados.length,
  knownLine: conhecidos.length,
  wrongLine: conhecidos.filter((p) => p.linha !== p.alerta).length,
};

if (JSON_OUT)
  console.log(JSON.stringify([chegada, { mode: 'outro sentido', ...outroSentido }, provavel]));
else {
  const n = (x: number) => x.toFixed(0);
  console.log(
    `chegada cases ${chegada.cases}  fired ${n(chegada.firedPct)} %  within 1 min ${n(chegada.within1minPct)} %  within 2 min ${n(chegada.within2minPct)} %  median ${n(chegada.medianErrorS)} s  bus vs stop (10/50/90 %) ${n(chegada.distP10M)} / ${n(chegada.distMedianM)} / ${n(chegada.distP90M)} m`,
  );
  console.log(
    `outro sentido (bus of the line on another trajeto) rang ${outroSentido.fired} of ${outroSentido.cases}`,
  );
  console.log(
    `provavel (labels hidden) cases ${provavel.cases}  fired ${provavel.fired}  by a bus of another line ${provavel.wrongLine} of ${provavel.knownLine} with a known line`,
  );
}
if (CHECK && !(chegada.cases >= 20 && chegada.firedPct >= 98 && chegada.within1minPct >= 90)) {
  console.error(
    'cerca: under 98 % of alerts fired, or under 90 % within 1 min of the arrival, or too few cases',
  );
  process.exit(1);
}
if (CHECK && outroSentido.fired > 0.02 * outroSentido.cases) {
  console.error('cerca: over 2 % of alerts rang by a bus of the line going the other way');
  process.exit(1);
}
