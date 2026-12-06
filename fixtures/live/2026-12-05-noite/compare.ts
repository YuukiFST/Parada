/**
 * Replays upstream.ndjson through the real engine and compares, bus by bus, the line our engine
 * infers with the line the competitor's feed (competitor.ndjson, Cittati "sinotico") reports.
 *
 *   node fixtures/live/2026-12-05-noite/compare.ts [--json]
 *
 * Time base: upstream `updatedAt` and competitor `geradoEm` (server clocks); the local clock that
 * wrote `fetchedAt` runs about 2 min slow, so it is not used. Buses are joined on fleet number
 * (upstream `label` = competitor `prefixoVeiculo`).
 */
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VehicleFix, VehicleView } from '../../../src/core/types';
import type { EncodedNetwork, EncodedSchedules } from '../../../src/data/codec';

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

const here = import.meta.dirname;
const root = resolve(here, '../../..');
const load = async <T>(rel: string): Promise<T> =>
  (await import(pathToFileURL(join(root, rel)).href)) as T;
const { createEngine, pacePriorFromSchedules } =
  await load<typeof import('../../../src/engine/index')>('src/engine/index.ts');
const { decodeNetwork, decodeSchedules, dayTypeOf } =
  await load<typeof import('../../../src/data/codec')>('src/data/codec.ts');
const { slimUpstream } =
  await load<typeof import('../../../src/realtime/wire')>('src/realtime/wire.ts');

const net = decodeNetwork(
  JSON.parse(readFileSync(join(root, 'public/data/network.json'), 'utf8')) as EncodedNetwork,
);
const schedules = decodeSchedules(
  JSON.parse(readFileSync(join(root, 'public/data/schedules.json'), 'utf8')) as EncodedSchedules,
);

const ndjson = (f: string) =>
  readFileSync(join(here, f), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { fetchedAt: number; payload: any });

// Competitor snapshots: T -> prefixo -> {numero, sentido, pct, lat, lng}
interface Comp {
  numero: string;
  sentido: string;
  pct: number;
  lat: number;
  lng: number;
  tx: number;
}
const comp: { T: number; byPref: Map<string, Comp> }[] = [];
for (const r of ndjson('competitor.ndjson')) {
  const p = r.payload;
  if (!p?.data) continue;
  const T = Date.parse(p.geradoEm);
  const byPref = new Map<string, Comp>();
  for (const v of p.data) {
    const s = v.sinotico;
    if (!s?.numeroLinha) continue;
    byPref.set(String(v.prefixoVeiculo), {
      numero: s.numeroLinha,
      sentido: s.sentidoTrajeto,
      pct: s.percentTrajeto,
      lat: v.gps.latitude,
      lng: v.gps.longitude,
      tx: Date.parse(v.dataTransmissao),
    });
  }
  comp.push({ T, byPref });
}
comp.sort((a, b) => a.T - b.T);
const compAt = (T: number) => {
  let best = comp[0];
  for (const c of comp) if (Math.abs(c.T - T) < Math.abs(best!.T - T)) best = c;
  return best && Math.abs(best.T - T) <= 20_000 ? best : null;
};

const ups = ndjson('upstream.ndjson').filter((r) => r.payload?.vehicles);
ups.sort((a, b) => Date.parse(a.payload.updatedAt) - Date.parse(b.payload.updatedAt));
const day = dayTypeOf(new Date(Date.parse(ups[0]!.payload.updatedAt) - 4 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ''));
const pacePrior = pacePriorFromSchedules(net, schedules, day);
const engine = createEngine(net, { pacePrior });

/** Upstream record -> fixes not seen before (by id and fix time). */
function freshFixes(payload: any, lastTs: Map<string, number>): { T: number; fixes: VehicleFix[] } | null {
  const T = Date.parse(payload.updatedAt);
  const slim = slimUpstream(payload);
  if (!slim) return null;
  const fixes: VehicleFix[] = [];
  for (const v of slim.v) {
    const ts = v.t * 1000;
    if (lastTs.get(v.i) === ts) continue;
    lastTs.set(v.i, ts);
    fixes.push({
      id: v.i, prefixo: v.l, lat: v.a, lng: v.o, headingDeg: v.b, speedKmh: v.s,
      transmittedAt: Math.min(ts, T), receivedAt: T, lineId: v.r, lineNumber: v.n, trajetoId: v.p,
      sentido: v.d === 0 ? 'ida' : v.d === 1 ? 'volta' : null, progressPct: null, passengers: null,
      etaByStopSec: {}, ignition: true, offRoute: false, offline: false,
    });
  }
  return { T, fixes };
}

// --seed: learn the id -> last line memory from the daytime fixtures first (what a server-side
// last-known-line table would hand every client), then replay the night with it.
if (process.argv.includes('--seed')) {
  const dayEngine = createEngine(net, { pacePrior: pacePriorFromSchedules(net, schedules, day) });
  const seen = new Map<string, number>();
  for (const f of ['../vehicles-2026-12-05.ndjson', '../vehicles-2026-12-05-b.ndjson']) {
    for (const r of ndjson(f)) {
      const x = r.payload?.vehicles ? freshFixes(r.payload, seen) : null;
      if (x) {
        dayEngine.ingest(x.fixes);
        dayEngine.views(x.T);
      }
    }
  }
  engine.importModel(dayEngine.exportModel());
}
// --margin=N / --prior=N: acceptance margin and remembered-line prior (params.ts defaults 12 / 8).
const argNum = (k: string) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`));
  return a ? Number(a.split('=')[1]) : undefined;
};
const margin = argNum('margin');
const prior = argNum('prior');
if (margin !== undefined || prior !== undefined) {
  (engine as any).setInferParams({
    ...(margin !== undefined ? { acceptMargin: margin } : {}),
    ...(prior !== undefined ? { linePrior: prior } : {}),
  });
}

const numeroOfLine = (lineId: string) => net.lineById.get(lineId)?.numero ?? '?';
const lastTs = new Map<string, number>();

// Per competitor-labelled bus, per snapshot: outcome of our engine.
const tally = { snaps: 0, compBuses: 0, same: 0, sameDir: 0, other: 0, none: 0, notInFeed: 0 };
const perBus = new Map<string, { numero: string; outcomes: string[] }>();
const linesZero = new Map<string, number>(); // competitor line with a bus, our line view count 0
const lineSnaps = new Map<string, number>();
const track604: string[] = [];

for (const r of ups) {
  const T = Date.parse(r.payload.updatedAt);
  const slim = slimUpstream(r.payload);
  if (!slim) continue;
  const fresh: VehicleFix[] = [];
  for (const v of slim.v) {
    const ts = v.t * 1000;
    if (lastTs.get(v.i) === ts) continue;
    lastTs.set(v.i, ts);
    fresh.push({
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
  engine.ingest(fresh);
  const views: VehicleView[] = engine.views(T);
  const c = compAt(T);
  if (!c) continue;
  tally.snaps++;
  const byPref = new Map(views.map((v) => [v.fix.prefixo, v]));
  // Our line-view count per line number (what LineView would count: feed line or inferred).
  const ourCount = new Map<string, number>();
  for (const v of views) {
    const tid = v.inferredTrajetoId ?? v.fix.trajetoId;
    const lid = tid ? net.trajetoById.get(tid)?.lineId : v.fix.lineId;
    if (!lid || v.stale) continue;
    const n = numeroOfLine(lid);
    ourCount.set(n, (ourCount.get(n) ?? 0) + 1);
  }
  const compLines = new Set<string>();
  for (const [pref, cb] of c.byPref) {
    if (T - cb.tx > 180_000) continue;
    compLines.add(cb.numero);
    tally.compBuses++;
    const v = byPref.get(pref);
    let out: string;
    if (!v || v.stale) {
      out = 'notInFeed';
      tally.notInFeed++;
    } else {
      const tid = v.inferredTrajetoId ?? v.fix.trajetoId;
      const t = tid ? net.trajetoById.get(tid) : undefined;
      if (!t) {
        out = 'none';
        tally.none++;
      } else if (numeroOfLine(t.lineId) === cb.numero) {
        out = t.sentido === cb.sentido ? 'same+dir' : 'same-line,other-dir';
        tally.same++;
        if (t.sentido === cb.sentido) tally.sameDir++;
      } else {
        out = `other:${numeroOfLine(t.lineId)}`;
        tally.other++;
      }
    }
    const b = perBus.get(pref) ?? { numero: cb.numero, outcomes: [] };
    b.outcomes.push(out);
    perBus.set(pref, b);
    if (cb.numero === '604') {
      track604.push(
        `${new Date(T - 4 * 3600e3).toISOString().slice(11, 19)} ${pref} comp=${cb.sentido} ${cb.pct}% ` +
          `ours=${out} state=${v?.displayState ?? '-'} pos=${cb.lat.toFixed(5)},${cb.lng.toFixed(5)}`,
      );
    }
  }
  for (const n of compLines) {
    lineSnaps.set(n, (lineSnaps.get(n) ?? 0) + 1);
    if (!ourCount.get(n)) linesZero.set(n, (linesZero.get(n) ?? 0) + 1);
  }
}

const pc = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
const lastOutcome = [...perBus.values()].map((b) => b.outcomes.at(-1)!);
const everSame = [...perBus.values()].filter((b) => b.outcomes.some((o) => o.startsWith('same'))).length;
const zeroShare = [...lineSnaps].reduce((a, [n, k]) => a + (linesZero.get(n) ?? 0), 0);
const lineSnapTotal = [...lineSnaps.values()].reduce((a, b) => a + b, 0);
const report = {
  snapshots_joined: tally.snaps,
  competitor_bus_snapshots: tally.compBuses,
  ours_same_line: pc(tally.same, tally.compBuses),
  ours_same_line_and_dir: pc(tally.sameDir, tally.compBuses),
  ours_other_line: pc(tally.other, tally.compBuses),
  ours_no_line: pc(tally.none, tally.compBuses),
  not_in_our_feed_or_stale: pc(tally.notInFeed, tally.compBuses),
  buses: perBus.size,
  buses_ever_same_line: everSame,
  buses_same_line_at_end: lastOutcome.filter((o) => o.startsWith('same')).length,
  line_snapshots_where_ours_shows_zero: `${zeroShare}/${lineSnapTotal} (${pc(zeroShare, lineSnapTotal)})`,
  lines_with_competitor_bus: lineSnaps.size,
  lines_zero_whole_time: [...lineSnaps].filter(([n, k]) => linesZero.get(n) === k).length,
};
if (process.argv.includes('--json')) console.log(JSON.stringify({ report, track604 }, null, 1));
else {
  console.log(report);
  console.log('604 track:\n' + track604.join('\n'));
  const others = [...perBus].filter(([, b]) => b.outcomes.some((o) => o.startsWith('other')));
  console.log('other-line examples:', others.slice(0, 10).map(([p, b]) => `${p} comp=${b.numero} ours=${b.outcomes.at(-1)}`).join('; '));
}
