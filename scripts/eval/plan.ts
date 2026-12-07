/**
 * Evaluates the "Como chegar" router (src/plan) on the real network.
 *
 *   node scripts/eval/plan.ts [--json] [--at=2026-12-07T08:00-04:00] [--transfers=1]
 *
 * - 44 origin-destination pairs across Cuiabá and Várzea Grande. Terminals and shoppings are the
 *   last stop of a trajeto whose headsign names them; other places are named stops or known
 *   coordinates (the airport has no stop of its own).
 * - Counts direct / one transfer / none, walking and duration distributions, query time p50/p95,
 *   index build time and memory; prints ten itineraries in pt-BR for a human to check.
 * - Flags: a ride that ends farther from the destination than it starts, an alight stop farther
 *   from the destination than the board stop, a walking transfer across the Rio Cuiabá (by an
 *   approximate river line), a trip slower than walking, walking above the limit.
 * - Ride time on fixtures/live/: stop passages of buses with a feed trajeto, interpolated between
 *   matched fixes, against the router's estimate (timetable pace, default speed); upstream `delay`.
 */
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { MatchedPosition, VehicleFix } from '../../src/core/types';
import type { EncodedNetwork, EncodedSchedules } from '../../src/data/codec';
import type { Itinerary, LatLng, LiveBus, PlanResult, RideLeg } from '../../src/plan/types';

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
const { pacePriorFromSchedules, matchToTrajeto } =
  await load<typeof import('../../src/engine/index')>('src/engine/index.ts');
const { buildPlanIndex, planTrips, enrichWithLive } =
  await load<typeof import('../../src/plan/index')>('src/plan/index.ts');
const { createEngine } = await load<typeof import('../../src/engine/index')>('src/engine/index.ts');
const { slimUpstream } =
  await load<typeof import('../../src/realtime/wire')>('src/realtime/wire.ts');
const time = await load<typeof import('../../src/plan/router-time')>('src/plan/router-time.ts');
const { haversineM } = await load<typeof import('../../src/core/geo')>('src/core/geo.ts');

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  return a ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : '') : null;
};
const JSON_OUT = flag('json') !== null;
const DEPART = Date.parse(flag('at') || '2026-12-07T08:00:00-04:00');
const TRANSFERS = Number(flag('transfers') ?? 1);

const readJson = <T>(rel: string): T => JSON.parse(readFileSync(join(root, rel), 'utf8')) as T;
const net = decodeNetwork(readJson<EncodedNetwork>('public/data/network.json'));
const schedules = decodeSchedules(readJson<EncodedSchedules>('public/data/schedules.json'));
const prior = pacePriorFromSchedules(net, schedules, dayTypeOf(new Date(DEPART)));

const pct = (xs: number[], p: number): number => {
  if (xs.length === 0) return NaN;
  const s = Float64Array.from(xs).sort();
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};
const r1 = (x: number) => Math.round(x * 10) / 10;
const P10_50_90 = [0.1, 0.5, 0.9];

// ── Index build and memory ────────────────────────────────────────────────────────────────
setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;
const builds: number[] = [];
for (let i = 0; i < 7; i++) builds.push(buildPlanIndex(net).buildMs);
gc();
const heap0 = process.memoryUsage().heapUsed;
const ix = buildPlanIndex(net);
gc();
const heapBytes = process.memoryUsage().heapUsed - heap0;
const suspectTrajetos = ix.trajetos.filter((_, t) => ix.suspect[t] === 1).map((t) => t.id);

// ── Places ────────────────────────────────────────────────────────────────────────────────
function terminal(re: RegExp): LatLng {
  const t = net.trajetos.find((x) => re.test(x.headsign));
  if (!t) throw new Error(`no trajeto with headsign ${re}`);
  const s = net.stopById.get(t.stops[t.stops.length - 1]!.stopId)!;
  return { lat: s.lat, lng: s.lng };
}
const P = {
  centro: { lat: -15.596, lng: -56.0968 }, // Praça Alencastro
  prainha: { lat: -15.5975, lng: -56.0931 },
  rodoviaria: { lat: -15.5815, lng: -56.085 }, // R. Jules Rimet
  ufmt: { lat: -15.6101, lng: -56.0624 }, // stop "Fac. Direito UFMT / Biblioteca"
  aeroporto: { lat: -15.6527, lng: -56.1172 }, // Marechal Rondon, Várzea Grande
  porto: { lat: -15.6108, lng: -56.1188 },
  arena: { lat: -15.6067, lng: -56.1219 },
  shopPantanal: terminal(/Shopping Pantanal/),
  shopEstacao: terminal(/Shopping Estação/),
  goiabeiras: { lat: -15.5869, lng: -56.1125 },
  termCpa1: terminal(/Terminal CPA1/),
  termCpa3: terminal(/Term\. CPA 3/),
  termPaiAndre: { lat: -15.71991, lng: -56.13771 },
  termAndreMaggi: terminal(/André Maggi/),
  termSaoSebastiao: { lat: -15.634, lng: -55.9892 },
  coxipo: { lat: -15.6282, lng: -56.0559 },
  pedra90: { lat: -15.6197, lng: -55.9518 },
  tijucal: { lat: -15.6309, lng: -56.0092 },
  jdImperial: { lat: -15.6078, lng: -56.0319 },
  pqCuiaba: { lat: -15.6643, lng: -56.0415 },
  distrito: { lat: -15.6525, lng: -55.9938 },
  cpa4: { lat: -15.5726, lng: -56.0394 },
  planalto: { lat: -15.562, lng: -56.05 },
  despraiado: { lat: -15.5699, lng: -56.0966 },
  santaIsabel: { lat: -15.573, lng: -56.12 },
  tresBarras: { lat: -15.553, lng: -56.095 },
  vgFeb: { lat: -15.6269, lng: -56.1125 },
  vgCentro: { lat: -15.6465, lng: -56.1325 },
  vgCristoRei: { lat: -15.6413, lng: -56.0843 },
  vgCanelas: { lat: -15.6639, lng: -56.156 },
  vgCapaoGrande: terminal(/^Capão Grande$/),
  vgMatoGrosso: { lat: -15.63, lng: -56.16 },
} satisfies Record<string, LatLng>;
type Place = keyof typeof P;
const PAIRS = `
centro>ufmt ufmt>rodoviaria rodoviaria>aeroporto aeroporto>centro porto>vgFeb
vgFeb>porto centro>vgCentro vgCentro>shopPantanal pedra90>centro centro>pedra90
tijucal>ufmt jdImperial>shopEstacao pqCuiaba>centro distrito>rodoviaria cpa4>centro
planalto>ufmt despraiado>coxipo santaIsabel>shopPantanal tresBarras>centro
goiabeiras>ufmt termSaoSebastiao>centro vgCanelas>centro vgCapaoGrande>aeroporto
vgCristoRei>coxipo coxipo>vgCristoRei arena>ufmt shopPantanal>termAndreMaggi
termCpa1>termPaiAndre termCpa3>centro termPaiAndre>ufmt ufmt>aeroporto
aeroporto>shopEstacao pedra90>termAndreMaggi vgMatoGrosso>rodoviaria tijucal>pqCuiaba
jdImperial>pedra90 centro>despraiado rodoviaria>shopPantanal centro>prainha
shopEstacao>termCpa1 distrito>tijucal santaIsabel>vgFeb vgCentro>vgCanelas
termAndreMaggi>ufmt`
  .split(/\s+/)
  .filter(Boolean)
  .map((p) => p.split('>') as [Place, Place]);

// Approximate course of the Rio Cuiabá between the two cities, north to south (lat, lng).
// Hand-placed: Porto, Arena and Coxipó on the Cuiabá side, Av. da FEB and Cristo Rei on the
// Várzea Grande side. Used only to flag walking transfers across it.
const RIVER: [number, number][] = [
  [-15.5, -56.15],
  [-15.57, -56.142],
  [-15.595, -56.132],
  [-15.607, -56.127],
  [-15.618, -56.118],
  [-15.625, -56.1],
  [-15.632, -56.084],
  [-15.638, -56.072],
  [-15.655, -56.065],
  [-15.7, -56.07],
  [-15.76, -56.08],
];
function crossesRiver(a: LatLng, b: LatLng): boolean {
  const cross = (o: number[], p: number[], q: number[]) =>
    (p[0]! - o[0]!) * (q[1]! - o[1]!) - (p[1]! - o[1]!) * (q[0]! - o[0]!);
  const A = [a.lat, a.lng];
  const B = [b.lat, b.lng];
  for (let i = 1; i < RIVER.length; i++) {
    const C = RIVER[i - 1]!;
    const D = RIVER[i]!;
    if (cross(A, B, C) * cross(A, B, D) < 0 && cross(C, D, A) * cross(C, D, B) < 0) return true;
  }
  return false;
}
const riverCheck = (['porto', 'arena', 'coxipo', 'centro'] as Place[]).flatMap((c) =>
  (['vgFeb', 'vgCristoRei', 'vgCentro', 'aeroporto'] as Place[])
    .filter((v) => !crossesRiver(P[c], P[v]))
    .map((v) => `${c}-${v}`),
);

const stopName = (id: string) => net.stopById.get(id)?.nome ?? id;
const dist = (a: LatLng, stopId: string) => {
  const s = net.stopById.get(stopId)!;
  return haversineM(a.lat, a.lng, s.lat, s.lng);
};
interface Row {
  pair: string;
  directKm: number;
  result: PlanResult;
  best: Itinerary | null;
  kind: 'direta' | '1 baldeação' | '2 baldeações' | 'a pé' | 'nenhuma';
  noRouteWith2: boolean | null;
  flags: string[];
}
/** Per pair: median of 7 timed runs (robust to other processes' load spikes). */
const queryMs: number[] = [];
const firstQueryMs: number[] = [];
let slowest = { pair: '', ms: 0 };
const cpuMs = (f: () => void) => {
  const c0 = process.cpuUsage();
  f();
  const c = process.cpuUsage(c0);
  return (c.user + c.system) / 1000;
};
const queryOf = (a: Place, b: Place) => {
  return {
    from: P[a],
    to: P[b],
    departAtMs: DEPART,
    maxTransfers: TRANSFERS,
    schedules,
    pace: { prior },
  };
};
/** Percentiles of xs, rounded to `step`. */
const pcts = (xs: number[], ps: number[], step = 1) =>
  ps.map((p) => Math.round(pct(xs, p) / step) / Math.round(1 / step));
const rows: Row[] = PAIRS.map(([a, b]) => {
  const q = queryOf(a, b);
  const t0 = performance.now();
  const result = planTrips(ix, q);
  firstQueryMs.push(performance.now() - t0);
  const runs = Array.from({ length: 7 }, () => {
    const t1 = performance.now();
    planTrips(ix, q);
    return performance.now() - t1;
  });
  queryMs.push(pct(runs, 0.5));
  if (pct(runs, 0.5) > slowest.ms) slowest = { pair: `${a} → ${b}`, ms: r1(pct(runs, 0.5)) };
  const buses = result.itineraries.filter((i) => !i.walkOnly);
  const best = buses[0] ?? result.itineraries[0] ?? null;
  const minTr = buses.length ? Math.min(...buses.map((i) => i.totals.transfers)) : -1;
  const byTransfers = ['direta', '1 baldeação', '2 baldeações'] as const;
  const kind: Row['kind'] = byTransfers[minTr] ?? (result.itineraries.length ? 'a pé' : 'nenhuma');
  const noRouteWith2 =
    result.itineraries.length === 0
      ? planTrips(ix, { ...q, maxTransfers: 2 }).noRoute !== null
      : null;
  const flags: string[] = [];
  for (const it of buses) {
    const tag = it.legs
      .filter((l) => l.kind === 'ride')
      .map((l) => l.lineNumber)
      .join('+');
    it.legs.forEach((l, k) => {
      if (l.kind === 'ride') {
        const gain = dist(q.to, l.boardStopId) - dist(q.to, l.alightStopId);
        if (gain < -300)
          flags.push(`${tag}: linha ${l.lineNumber} afasta ${Math.round(-gain)} m do destino`);
        if (l.suspectTrajeto) flags.push(`${tag}: trajeto ${l.trajetoId} com dados suspeitos`);
      } else if (k > 0 && k < it.legs.length - 1 && crossesRiver(l.from, l.to)) {
        flags.push(`${tag}: baldeação a pé atravessa o rio`);
      }
    });
    const kmh = (result.directM / it.totals.durationS) * 3.6;
    // Walking in the router's model covers straight-line distance at speed / detour.
    const walkKmh = (time.DEFAULT_WALK.speedMps / time.DEFAULT_WALK.detourFactor) * 3.6;
    if (kmh < walkKmh) flags.push(`${tag}: ${r1(kmh)} km/h em linha reta, mais lento que andar`);
    for (const l of it.legs)
      if (l.kind === 'ride' && l.shapeEstimated)
        flags.push(
          `${tag}: linha ${l.lineNumber} desenhada ponto a ponto (pontos fora do trajeto)`,
        );
  }
  return {
    pair: `${a} → ${b}`,
    directKm: r1(result.directM / 1000),
    result,
    best,
    kind,
    noRouteWith2,
    flags,
  };
});

// ── Ride time against recordings ──────────────────────────────────────────────────────────
interface RawV {
  id: string;
  lat: number;
  lon: number;
  ts: number;
  patternId?: number | null;
  delay?: number | null;
}
const liveDir = join(root, 'fixtures/live');
const byVehicle = new Map<string, RawV[]>();
const delays: number[] = [];
const seenDelay = new Set<string>();
for (const f of readdirSync(liveDir).filter((x) => x.endsWith('.ndjson'))) {
  for (const line of readFileSync(join(liveDir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const { payload } = JSON.parse(line) as { payload: { vehicles?: RawV[] } };
    for (const v of payload.vehicles ?? []) {
      const key = `${f}|${v.id}`;
      if (typeof v.delay === 'number' && !seenDelay.has(`${key}|${v.ts}`)) {
        seenDelay.add(`${key}|${v.ts}`);
        delays.push(v.delay);
      }
      if (v.patternId === null || v.patternId === undefined) continue;
      let list = byVehicle.get(key);
      if (!list) byVehicle.set(key, (list = []));
      if (list.at(-1)?.ts !== v.ts) list.push(v);
    }
  }
}
const recDay = dayTypeOf(new Date(1796487207022));
const recPrior = pacePriorFromSchedules(net, schedules, recDay);
const ride = {
  tabela: [] as number[],
  padrao: [] as number[],
  errTabela: [] as number[],
  errPadrao: [] as number[],
  km: [] as number[],
};
for (const fixes of byVehicle.values()) {
  fixes.sort((a, b) => a.ts - b.ts);
  let prev: { v: RawV; m: MatchedPosition } | null = null;
  let passes: { k: number; t: number; d: number }[] = [];
  let trajId = '';
  const flush = () => {
    const tIdx = ix.trajIdx.get(trajId);
    if (tIdx === undefined || ix.suspect[tIdx]) return void (passes = []);
    for (let i = 0; i < passes.length; i += 3) {
      for (const minM of [2000, 6000]) {
        const j = passes.find((p) => p.d - passes[i]!.d >= minM);
        if (!j) continue;
        const obs = j.t - passes[i]!.t;
        const est = (pace: object) => {
          const ctx = time.makeCtx(ix, { x: 0, y: 0 }, passes[i]!.t * 1000, undefined, pace, null);
          time.ensureRide(ctx, tIdx);
          const n = ix.trajStart[tIdx + 1]! - ix.trajStart[tIdx]!;
          return time.rideAt(ctx, tIdx, n, j.k) - time.rideAt(ctx, tIdx, n, passes[i]!.k);
        };
        const eT = est({ prior: recPrior });
        const eP = est({});
        ride.tabela.push(obs / eT);
        ride.padrao.push(obs / eP);
        ride.errTabela.push(Math.abs(obs - eT));
        ride.errPadrao.push(Math.abs(obs - eP));
        ride.km.push((j.d - passes[i]!.d) / 1000);
      }
    }
    passes = [];
  };
  for (const v of fixes) {
    const id = String(v.patternId);
    const traj = net.trajetoById.get(id);
    if (!traj) continue;
    if (id !== trajId || (prev && v.ts - prev.v.ts > 300)) {
      flush();
      prev = null;
      trajId = id;
    }
    const fix = {
      lat: v.lat,
      lng: v.lon,
      headingDeg: null,
      speedKmh: null,
      progressPct: null,
    } as unknown as VehicleFix;
    const m = matchToTrajeto(traj, fix, prev?.m ?? null);
    if (!m) continue;
    if (prev && m.distM > prev.m.distM && v.ts - prev.v.ts <= 150) {
      const d0 = prev.m.distM;
      const t0 = prev.v.ts;
      traj.stops.forEach((s, k) => {
        if (s.distM > d0 && s.distM <= m.distM)
          passes.push({ k, d: s.distM, t: t0 + ((s.distM - d0) / (m.distM - d0)) * (v.ts - t0) });
      });
    }
    if (prev && m.distM < prev.m.distM - 200) flush();
    prev = { v, m };
  }
  flush();
}

// ── Night: trips past the timetable (fixtures/live/2026-12-05-noite, 23:20) ───────────────────
// Upstream snapshots are replayed through the real engine up to 23:20 by the server clock
// (`updatedAt`; the recorder's own clock ran 2 min slow). The competitor's feed, which carries the
// operator's line for every bus, is the truth for "this bus really runs this line".
const NIGHT_DIR = join(root, 'fixtures/live/2026-12-05-noite');
const NIGHT_AT = Date.parse('2026-12-05T23:20:00-04:00');
const ndjson = (f: string) =>
  readFileSync(join(NIGHT_DIR, f), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { payload: any }); // eslint-disable-line @typescript-eslint/no-explicit-any
const nightDay = dayTypeOf(new Date(NIGHT_AT));
const nightPrior = pacePriorFromSchedules(net, schedules, nightDay);
const engine = createEngine(net, { pacePrior: nightPrior });
{
  const ups = ndjson('upstream.ndjson').filter((r) => r.payload?.vehicles);
  ups.sort((a, b) => Date.parse(a.payload.updatedAt) - Date.parse(b.payload.updatedAt));
  const lastTs = new Map<string, number>();
  for (const r of ups) {
    const T = Date.parse(r.payload.updatedAt);
    if (T > NIGHT_AT) break;
    const slim = slimUpstream(r.payload);
    if (!slim) continue;
    const fixes: VehicleFix[] = [];
    for (const v of slim.v) {
      const ts = v.t * 1000;
      if (lastTs.get(v.i) === ts) continue;
      lastTs.set(v.i, ts);
      fixes.push({
        id: v.i,
        prefixo: v.l,
        lat: v.a,
        lng: v.o,
        headingDeg: v.b,
        speedKmh: v.s,
        transmittedAt: Math.min(ts, T),
        receivedAt: T,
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
      });
    }
    engine.ingest(fixes);
    engine.views(T);
  }
}
/** Competitor truth at 23:20: fleet number -> line number, for buses with a fresh fix. */
const truthLine = new Map<string, string>();
{
  let best: { T: number; data: any[] } | null = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const r of ndjson('competitor.ndjson')) {
    const T = Date.parse(r.payload?.geradoEm);
    if (!r.payload?.data || !(T <= NIGHT_AT + 20_000)) continue;
    if (!best || Math.abs(T - NIGHT_AT) < Math.abs(best.T - NIGHT_AT))
      best = { T, data: r.payload.data };
  }
  for (const v of best?.data ?? []) {
    const fresh = best!.T - Date.parse(v.dataTransmissao) <= 180_000;
    if (v.sinotico?.numeroLinha && fresh)
      truthLine.set(String(v.prefixoVeiculo), v.sinotico.numeroLinha);
  }
}
const liveBuses: LiveBus[] = [];
const prefixoOf = new Map<string, string>();
const inferredIds = new Set<string>();
for (const v of engine.views(NIGHT_AT)) {
  prefixoOf.set(v.fix.id, v.fix.prefixo);
  const trajetoId = v.inferredTrajetoId ?? v.fix.trajetoId;
  const reported = !!(v.fix.lineId || v.fix.trajetoId);
  if (!reported && v.inferredTrajetoId) inferredIds.add(v.fix.id);
  if (v.displayState !== 'on-route' || !v.match || !trajetoId) continue;
  liveBuses.push({ vehicleId: v.fix.id, trajetoId, distM: v.match.distM, lineReported: reported });
}
const lineNumberOfTrajeto = (id: string) =>
  net.lineById.get(net.trajetoById.get(id)?.lineId ?? '')?.numero ?? '';
const busTruth = liveBuses.map((b) => {
  const truth = truthLine.get(prefixoOf.get(b.vehicleId) ?? '');
  return { ...b, ours: lineNumberOfTrajeto(b.trajetoId), truth: truth ?? null };
});
/**
 * Lines that serve a pair directly: a trajeto with a stop within `maxM` of the origin and a later
 * stop within `maxM` of the destination.
 */
const linesServing = (from: LatLng, to: LatLng, maxM = 800) =>
  new Set(
    net.trajetos
      .filter((t) => {
        const near = (p: LatLng) =>
          t.stops.map((s, i) => (dist(p, s.stopId) <= maxM ? i : -1)).filter((i) => i >= 0);
        const a = near(from);
        const b = near(to);
        return a.length > 0 && b.some((j) => j > Math.min(...a));
      })
      .map((t) => lineNumberOfTrajeto(t.id)),
  );
/** Buses the competitor places on a line serving the observed pair, and what our engine had. */
const observed = (() => {
  // The competitor's four options that night: 103+031, 525+031, 503, 330+308B.
  const serving = new Set([
    ...linesServing(P.ufmt, P.shopPantanal),
    '103',
    '031',
    '525',
    '503',
    '330',
    '308B',
  ]);
  const byPref = new Map([...prefixoOf].map(([id, pref]) => [pref, id]));
  return [...truthLine]
    .filter(([, line]) => serving.has(line))
    .map(([pref, line]) => {
      const id = byPref.get(pref);
      const ours = liveBuses.find((b) => b.vehicleId === id);
      return { prefixo: pref, line, ours: ours ? lineNumberOfTrajeto(ours.trajetoId) : null };
    });
})();
const nightRides = (it: Itinerary) => it.legs.filter((l): l is RideLeg => l.kind === 'ride');
const fmtMin = (lo: number, hi: number) => `${Math.round(lo / 60)}–${Math.round(hi / 60)} min`;
const clock = (ms: number) => new Date(ms - 4 * 3_600_000).toISOString().slice(11, 16);
// The pair observed against the competitor on 2026-12-05 at 23:20 comes first.
const NIGHT_PAIRS: [Place, Place][] = [['ufmt', 'shopPantanal'], ...PAIRS];
const nightRows = NIGHT_PAIRS.map(([a, b]) => {
  const base = {
    from: P[a],
    to: P[b],
    departAtMs: NIGHT_AT,
    schedules,
    pace: { prior: nightPrior },
  };
  // Before: no live buses; the app replanned at 05:00 tomorrow and timed the trip from now.
  const before = planTrips(ix, base);
  let beforeText: string =
    before.noRoute ?? `${before.itineraries.filter((i) => !i.walkOnly).length} opções`;
  if (before.noRoute === 'sem-servico-no-horario') {
    const lt = (NIGHT_AT / 1000 - 4 * 3600) % 86_400;
    const t5 = NIGHT_AT + (86_400 - lt) * 1000 + 5 * 3_600_000;
    const m = planTrips(ix, { ...base, departAtMs: t5 }).itineraries.find((i) => !i.walkOnly);
    if (m) {
      const lv = enrichWithLive(ix, m, () => [], schedules, t5);
      beforeText = `amanhã, ${fmtMin((lv.arriveAt.earliestMs - NIGHT_AT) / 1000, (lv.arriveAt.latestMs - NIGHT_AT) / 1000)}`;
    }
  }
  const after = planTrips(ix, { ...base, live: { buses: liveBuses }, nextDay: true });
  const noLive = planTrips(ix, { ...base, live: { buses: [] }, nextDay: true });
  const arrivals = (stopId: string) => engine.arrivals(stopId, NIGHT_AT);
  const opts = after.itineraries.map((it) => {
    const lv = enrichWithLive(ix, it, arrivals, schedules, NIGHT_AT, (id) => inferredIds.has(id));
    const sameNight = nightRides(it).some((r) => r.afterTimetable !== null);
    // Every same-night ride must rest on a bus the competitor places on that line right now.
    const truthOk = nightRides(it)
      .filter((r) => r.afterTimetable !== null)
      .every((r) => busTruth.some((x) => x.trajetoId === r.trajetoId && x.truth === r.lineNumber));
    const liveFromInferred = lv.rides.some(
      (r) =>
        r.departures.kind === 'ao-vivo' &&
        r.departures.items.some((d) => inferredIds.has(d.vehicleId)),
    );
    return { it, lv, sameNight, truthOk, liveFromInferred };
  });
  return { pair: `${a} → ${b}`, before, beforeText, after, noLive, opts };
});
const nightSummary = (r: (typeof nightRows)[number]) =>
  r.opts.map(({ it, lv, sameNight }) => {
    const lines =
      nightRides(it)
        .map((l) => l.lineNumber)
        .join('+') || 'a pé';
    const trip = lv.tripS ? fmtMin(lv.tripS.lo, lv.tripS.hi) : '';
    const when = lv.startsLater
      ? `primeira saída ${lv.startsLater.tomorrow ? 'amanhã ' : ''}às ${clock(lv.startsLater.departureMs)}`
      : sameNight
        ? `hoje, ${it.provavel ? 'linha provável' : 'linha informada'}`
        : it.walkOnly
          ? 'agora'
          : lv.basis;
    return `${lines}: ${trip} (${when})`;
  });
const sameNightPairs = nightRows.filter((r) => r.opts.some((o) => o.sameNight));
const nextDayOpts = nightRows.flatMap((r) => r.opts.filter((o) => o.lv.startsLater));
const night = {
  at: '2026-12-05T23:20-04:00',
  /** Buses the competitor places on a line with a fix under 180 s old. */
  competitorRunning: truthLine.size,
  liveBuses: liveBuses.length,
  liveReported: liveBuses.filter((b) => b.lineReported).length,
  liveInferredTruthAgrees: busTruth.filter((b) => !b.lineReported && b.truth === b.ours).length,
  liveInferredTruthDiffers: busTruth.filter((b) => !b.lineReported && b.truth && b.truth !== b.ours)
    .length,
  liveInferredNoTruth: busTruth.filter((b) => !b.lineReported && !b.truth).length,
  beforeNoService: nightRows.filter((r) => r.before.noRoute === 'sem-servico-no-horario').length,
  afterSameNight: sameNightPairs.map((r) => r.pair),
  afterNextService: nightRows.filter((r) => r.after.nextService).length,
  checks: {
    /** Same-night option rests on a bus the competitor places on that line. */
    sameNightOnTrueLine: sameNightPairs.every((r) =>
      r.opts.filter((o) => o.sameNight).every((o) => o.truthOk),
    ),
    /** With no bus on the road, no same-night option appears. */
    noBusNoSameNight: nightRows.every((r) =>
      r.noLive.itineraries.every((it) => nightRides(it).every((l) => l.afterTimetable === null)),
    ),
    /** An inferred-line bus never gives a live (`Eta`) departure. */
    noLiveFromInferred: nightRows.every((r) => r.opts.every((o) => !o.liveFromInferred)),
    /** Same-night options on inferred buses are marked provável. */
    inferredMarkedProvavel: nightRows.every((r) =>
      r.opts.every(
        (o) =>
          !o.sameNight ||
          o.it.provavel === !nightRides(o.it).some((l) => l.afterTimetable === 'linha-informada'),
      ),
    ),
    /** Next-day options: the trip range excludes the wait (never 3 h or more). */
    nextDayTripUnder3h: nextDayOpts.every((o) => o.lv.tripS!.hi < 3 * 3600),
    nextDayOptions: nextDayOpts.length,
    nextDayTripHiMaxMin: Math.round(Math.max(0, ...nextDayOpts.map((o) => o.lv.tripS!.hi)) / 60),
  },
  /** UFMT → Pantanal Shopping: running buses on lines serving it directly (competitor truth). */
  observedPair: observed,
  rows: nightRows.map((r) => ({ pair: r.pair, before: r.beforeText, after: nightSummary(r) })),
};

// ── Report ────────────────────────────────────────────────────────────────────────────────
const count = (k: Row['kind']) => rows.filter((r) => r.kind === k).length;
const bests = rows.map((r) => r.best).filter((b): b is Itinerary => b !== null && !b.walkOnly);
const report = {
  departAt: new Date(DEPART).toISOString(),
  maxTransfers: TRANSFERS,
  index: {
    buildMsMedian: r1(pct(builds, 0.5)),
    buildMsMin: r1(Math.min(...builds)),
    typedArrayKB: Math.round(ix.bytes / 1024),
    heapKB: Math.round(heapBytes / 1024),
    stops: ix.stopIds.length,
    stopPositions: ix.posStop.length,
    transferLinks: ix.trStop.length,
    repairedGaps: ix.repairedGaps,
    suspectTrajetos,
  },
  pairs: rows.length,
  counts: {
    direta: count('direta'),
    umaBaldeacao: count('1 baldeação'),
    duasBaldeacoes: count('2 baldeações'),
    soAPe: count('a pé'),
    nenhuma: count('nenhuma'),
  },
  nenhumaAlcancavelCom2: rows.filter((r) => r.noRouteWith2 === false).map((r) => r.pair),
  best: {
    walkM: pcts(
      bests.map((b) => b.totals.walkM),
      P10_50_90,
    ),
    durationMin: pcts(
      bests.map((b) => b.totals.durationS / 60),
      P10_50_90,
    ),
  },
  queryMs: {
    p50: r1(pct(queryMs, 0.5)),
    p95: r1(pct(queryMs, 0.95)),
    firstP95: r1(pct(firstQueryMs, 0.95)),
    slowest,
    /** Mean process CPU per query over 10 passes of every pair (load-independent). */
    cpuMean: r1(
      cpuMs(() => {
        for (let i = 0; i < 10; i++) for (const [a, b] of PAIRS) planTrips(ix, queryOf(a, b));
      }) /
        (10 * PAIRS.length),
    ),
  },
  riverLineMisplaced: riverCheck,
  rideTime: {
    pairs: ride.tabela.length,
    kmP50: r1(pct(ride.km, 0.5)),
    tabela: {
      ratioP10P50P90: pcts(ride.tabela, P10_50_90, 0.01),
      absErrP50P90S: pcts(ride.errTabela, [0.5, 0.9]),
    },
    padrao: {
      ratioP10P50P90: pcts(ride.padrao, P10_50_90, 0.01),
      absErrP50P90S: pcts(ride.errPadrao, [0.5, 0.9]),
    },
  },
  upstreamDelayS: {
    n: delays.length,
    over1h: delays.filter((d) => Math.abs(d) > 3600).length,
    within1hP10P25P50P75P90: pcts(
      delays.filter((d) => Math.abs(d) <= 3600),
      [0.1, 0.25, 0.5, 0.75, 0.9],
    ),
  },
  night,
  rows: rows.map((r) => ({
    pair: r.pair,
    km: r.directKm,
    kind: r.kind,
    noRoute: r.result.noRoute,
    min: r.best ? Math.round(r.best.totals.durationS / 60) : null,
    walkM: r.best?.totals.walkM ?? null,
    lines: r.best?.legs.filter((l) => l.kind === 'ride').map((l) => l.lineNumber) ?? [],
    options: r.result.itineraries.length,
    flags: r.flags,
  })),
};

const ptMin = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;
const BASIS = {
  aprendido: 'velocidade aprendida',
  tabela: 'ritmo da tabela',
  padrao: 'velocidade padrão',
};
const WAIT = {
  'intervalo-tabela': 'metade do intervalo programado',
  'proxima-tabela': 'até o próximo programado',
  desconhecido: 'intervalo desconhecido',
  'onibus-na-rua': 'ônibus na rua depois da tabela',
};
function ptBr(it: Itinerary): string {
  const out: string[] = [];
  for (const l of it.legs) {
    if (l.kind === 'walk') {
      const to = l.toStopId ? `até o ponto "${stopName(l.toStopId)}"` : 'até o destino';
      out.push(`Ande ${l.distanceM} m ${to} (${ptMin(l.durationS)}).`);
    } else {
      out.push(
        `Espere a linha ${l.lineNumber} sentido ${l.headsign} (~${ptMin(l.waitS)}, ${WAIT[l.waitBasis]}); ` +
          `desça em "${stopName(l.alightStopId)}" depois de ${l.stopsCount} pontos (~${ptMin(l.ridingS)}, ${BASIS[l.ridingBasis]}).`,
      );
    }
  }
  out.push(`Total estimado: ${ptMin(it.totals.durationS)}.`);
  return out.join(' ');
}

if (JSON_OUT) {
  console.log(JSON.stringify(report));
} else {
  const { rows: rr, ...head } = report;
  console.log(JSON.stringify(head, null, 1));
  console.log('\npar | km | tipo | min | a pé m | linhas | avisos');
  for (const r of rr)
    console.log(
      `${r.pair} | ${r.km} | ${r.kind}${r.noRoute ? ` (${r.noRoute})` : ''} | ${r.min ?? '–'} | ${r.walkM ?? '–'} | ${r.lines.join('+')} | ${r.flags.join('; ')}`,
    );
  console.log('\nDez itinerários para conferência:');
  for (const r of rows
    .filter((x) => x.best && !x.best.walkOnly)
    .filter((_, k) => k % 4 === 0)
    .slice(0, 10))
    console.log(`\n${r.pair} (${r.directKm} km): ${ptBr(r.best!)}`);
}
