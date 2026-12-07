/**
 * How many different ways to get there "Como chegar" lists, and why the others are missing.
 *
 *   node scripts/eval/plan-options.ts [--json] [--pairs] [--at=2026-12-07T10:00:00-04:00]
 *                                     [--root=<another checkout>] [--runs=7]
 *                                     [--par=<lat,lng>:<lat,lng>]
 *
 * 60 origin-destination pairs (centre, neighbourhoods, both cities, terminals) on a fixed weekday
 * mid-morning clock. The list counted is the rider's: router, live enrichment with no bus on the
 * road, the UI's order. A brute-force reference (every direct line and every pair of lines with one
 * transfer, by the router's own times) says which line combinations exist with the fewest buses,
 * and each one not listed is charged to the rule that dropped it. `oneMoreBus` compares the list
 * with the trips that take one more bus, which the rule "fewest buses only" hides.
 *
 * Exits 1 when a listed trip leaves later than an earlier service of the same lines and stops would
 * allow (`earlierService`): "Primeira saída" must be the first one.
 *
 * `--root` measures another checkout with this same script (the "before" column in
 * docs/como-chegar-roteador.md); rules and `oneMoreBus` need this version's router.
 */
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { EncodedNetwork, EncodedSchedules } from '../../src/data/codec';
import type { Itinerary, LatLng, LiveItinerary, PlanQuery, RideLeg } from '../../src/plan/types';
import type { RideSpec } from '../../src/plan/router-build';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\//.test(specifier) && !/\.[a-z]+$/i.test(specifier)) {
      for (const tail of ['.ts', '/index.ts']) {
        try {
          return nextResolve(specifier + tail, context);
        } catch {
          /* try the next form */
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  return a ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : '') : null;
};
const root = resolve(flag('root') || join(import.meta.dirname, '../..'));
const AT = Date.parse(flag('at') || '2026-12-07T10:00:00-04:00');
const RUNS = Number(flag('runs') || 7);
const load = async <T>(rel: string): Promise<T> =>
  (await import(pathToFileURL(join(root, rel)).href)) as T;
const readJson = <T>(rel: string): T => JSON.parse(readFileSync(join(root, rel), 'utf8')) as T;

const { decodeNetwork, decodeSchedules, dayTypeOf } =
  await load<typeof import('../../src/data/codec')>('src/data/codec.ts');
const { nextPlanned } =
  await load<typeof import('../../src/state/schedule')>('src/state/schedule.ts');
const { pacePriorFromSchedules } =
  await load<typeof import('../../src/engine/prior')>('src/engine/prior.ts');
const { buildPlanIndex, planTrips, enrichWithLive } =
  await load<typeof import('../../src/plan/index')>('src/plan/index.ts');
const router = await load<typeof import('../../src/plan/router')>('src/plan/router.ts');
const build = await load<typeof import('../../src/plan/router-build')>('src/plan/router-build.ts');
const rank = await load<typeof import('../../src/plan/router-rank')>('src/plan/router-rank.ts');
const search = await load<typeof import('../../src/plan/router-search')>(
  'src/plan/router-search.ts',
);
const time = await load<typeof import('../../src/plan/router-time')>('src/plan/router-time.ts');
const { forEachStopWithin } =
  await load<typeof import('../../src/plan/index-build')>('src/plan/index-build.ts');
/** What src/state/plan.ts had before the order moved to src/ui/trip/options.ts. */
interface OldOrder {
  orderOptions?: <T>(options: readonly T[]) => T[];
}
const state = await load<typeof import('../../src/state/plan') & OldOrder>('src/state/plan.ts');
/** The list's order lives in src/ui/trip/options.ts; older checkouts had it in src/state/plan.ts. */
const ui = existsSync(join(root, 'src/ui/trip/options.ts'))
  ? await load<typeof import('../../src/ui/trip/options')>('src/ui/trip/options.ts')
  : null;

const net = decodeNetwork(readJson<EncodedNetwork>('public/data/network.json'));
const schedules = decodeSchedules(readJson<EncodedSchedules>('public/data/schedules.json'));
const prior = pacePriorFromSchedules(net, schedules, dayTypeOf(new Date(AT)));
const ix = buildPlanIndex(net);

// Same places as scripts/eval/plan.ts, by coordinate; terminals by the headsign that names them.
function terminal(re: RegExp): LatLng {
  const t = net.trajetos.find((x) => re.test(x.headsign));
  if (!t) throw new Error(`no trajeto with headsign ${String(re)}`);
  const s = net.stopById.get(t.stops[t.stops.length - 1]!.stopId)!;
  return { lat: s.lat, lng: s.lng };
}
const at = (lat: number, lng: number): LatLng => ({ lat, lng });
const P: Record<string, LatLng> = {
  centro: at(-15.596, -56.0968),
  prainha: at(-15.5975, -56.0931),
  rodoviaria: at(-15.5815, -56.085),
  ufmt: at(-15.6101, -56.0624),
  aeroporto: at(-15.6527, -56.1172),
  porto: at(-15.6108, -56.1188),
  arena: at(-15.6067, -56.1219),
  shopPantanal: terminal(/Shopping Pantanal/),
  shopEstacao: terminal(/Shopping Estação/),
  goiabeiras: at(-15.5869, -56.1125),
  termCpa1: terminal(/Terminal CPA1/),
  termCpa3: terminal(/Term\. CPA 3/),
  termPaiAndre: at(-15.71991, -56.13771),
  termAndreMaggi: terminal(/André Maggi/),
  termSaoSebastiao: at(-15.634, -55.9892),
  coxipo: at(-15.6282, -56.0559),
  pedra90: at(-15.6197, -55.9518),
  tijucal: at(-15.6309, -56.0092),
  jdImperial: at(-15.6078, -56.0319),
  pqCuiaba: at(-15.6643, -56.0415),
  distrito: at(-15.6525, -55.9938),
  cpa4: at(-15.5726, -56.0394),
  planalto: at(-15.562, -56.05),
  despraiado: at(-15.5699, -56.0966),
  santaIsabel: at(-15.573, -56.12),
  tresBarras: at(-15.553, -56.095),
  vgFeb: at(-15.6269, -56.1125),
  vgCentro: at(-15.6465, -56.1325),
  vgCristoRei: at(-15.6413, -56.0843),
  vgCanelas: at(-15.6639, -56.156),
  vgCapaoGrande: terminal(/^Capão Grande$/),
  vgMatoGrosso: at(-15.63, -56.16),
};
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
termAndreMaggi>ufmt cpa4>shopEstacao cpa4>coxipo planalto>goiabeiras tresBarras>ufmt
pqCuiaba>shopPantanal tijucal>shopPantanal jdImperial>cpa4 pedra90>shopPantanal
vgCentro>ufmt vgCristoRei>centro vgMatoGrosso>shopEstacao vgCanelas>ufmt
santaIsabel>coxipo despraiado>tijucal coxipo>cpa4 termCpa3>aeroporto`
  .split(/\s+/)
  .filter(Boolean)
  .map((p) => p.split('>') as [string, string]);
// `--par=lat,lng:lat,lng`: one pair given on the command line instead of the sample.
const own = flag('par');
if (own) {
  const [from, to] = own.split(':').map((e) => e.split(',').map(Number));
  P['partida'] = at(from![0]!, from![1]!);
  P['destino'] = at(to![0]!, to![1]!);
  PAIRS.splice(0, PAIRS.length, ['partida', 'destino']);
}

const ridesOf = (it: Itinerary) => it.legs.filter((l): l is RideLeg => l.kind === 'ride');
const seqOf = (it: Itinerary) =>
  ridesOf(it)
    .map((r) => r.lineId)
    .join('>');
const numbersOf = (it: Itinerary) =>
  it.walkOnly
    ? 'a pé'
    : ridesOf(it)
        .map((r) => r.lineNumber)
        .join('+');
const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))]! : NaN;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

const queryOf = (a: string, b: string, extra: Partial<PlanQuery> = {}): PlanQuery => ({
  from: P[a]!,
  to: P[b]!,
  departAtMs: AT,
  schedules,
  pace: { prior },
  nextDay: true,
  ...extra,
});

/** The rider's list: planner.ts `optionsAt` with no bus on the road, then the UI's order. */
function listOf(q: PlanQuery) {
  const rows = planTrips(ix, q).itineraries.map((it) => {
    const s = it.totals.durationS;
    const live: LiveItinerary = it.walkOnly
      ? {
          itinerary: it,
          rides: [],
          arriveAt: { earliestMs: AT + s * 900, latestMs: AT + s * 1300 },
          arriveEstMs: AT + s * 1000,
          basis: 'estimado',
          tripS: { lo: s * 0.9, hi: s * 1.3 },
        }
      : enrichWithLive(ix, it, () => [], schedules, AT);
    const first = ridesOf(it)[0];
    const waitS = live.startsLater ? Math.max(0, (live.startsLater.leaveAtMs - AT) / 1000) : 0;
    return {
      key: state.optionKey(it),
      walkOnly: it.walkOnly,
      transfers: it.totals.transfers,
      walkM: it.totals.walkM,
      loS: live.tripS!.lo + waitS,
      hiS: live.tripS!.hi + waitS,
      arriveMs: live.arriveEstMs,
      firstLine: first?.lineId ?? '',
      boardStopId: first?.boardStopId ?? '',
      it,
      live,
    };
  });
  return ui ? ui.orderByWalking(rows) : (state.orderOptions?.(rows) ?? rows);
}

/**
 * The first pass before the listed departure from which every connection is surely made and leaves
 * within an hour, walking every pass of the timetable one by one; null when the listed one is the
 * first. Shares only the timetable lookup with the router.
 */
function earlierService(it: Itinerary, live: LiveItinerary): number | null {
  const HOUR = 3_600_000;
  const passes = (leg: RideLeg, fromMs: number, untilMs: number): number[] => {
    const t = net.trajetoById.get(leg.trajetoId)!;
    const at = t.stops.findIndex(
      (s, i) => s.stopId === leg.boardStopId && t.stops[i + 1]?.stopId === leg.stopIds[1],
    );
    const out: number[] = [];
    for (let ms = fromMs; ;) {
      const local = new Date(ms - 4 * HOUR);
      const midnight = ms - (local.getTime() % (24 * HOUR));
      const ymd = local.toISOString().slice(0, 10).replaceAll('-', '');
      const distM = at === 0 ? 0 : t.stops[at]!.distM;
      for (const p of nextPlanned(schedules, t, distM, ymd, 0, 1000)) {
        const abs = midnight + p.secOfDay * 1000;
        if (p.secOfDay >= 0 && p.secOfDay < 86_400 && abs >= fromMs && abs < untilMs) out.push(abs);
      }
      ms = midnight + 24 * HOUR;
      if (ms >= untilMs) return out;
    }
  };
  const rides = ridesOf(it);
  const first = it.legs.indexOf(rides[0]!);
  const walkMs = (l: Itinerary['legs'][number]) => (l.kind === 'walk' ? l.durationS * 1300 : 0);
  const ready = AT + it.legs.slice(0, first).reduce((ms, l) => ms + walkMs(l), 0);
  const listed = live.startsLater?.departureMs ?? live.rides[0]!.boardAt.earliestMs;
  for (const start of passes(rides[0]!, ready, listed - 1000)) {
    let at: number | undefined = start;
    for (const l of it.legs.slice(first)) {
      if (l.kind === 'walk') at += walkMs(l);
      else {
        if (l !== rides[0]) {
          at += 60_000;
          at = passes(l, at, at + HOUR)[0];
          if (at === undefined) break;
        }
        at += l.ridingS * 1400;
      }
    }
    if (at !== undefined) return start;
  }
  return null;
}

/** Every line sequence with up to one transfer, by brute force: its cheapest itinerary. */
function reference(q: PlanQuery, index = ix, walkM = router.DEFAULT_MAX_WALK_M) {
  const from = router.toLocal(q.from);
  const to = router.toLocal(q.to);
  const ctx = time.makeCtx(index, from, q.departAtMs, undefined, q.pace, schedules);
  const radius = search.straightRadius(ctx, walkM);
  const weigh = (m: number) => search.walkSeconds(ctx, m) * ctx.p.walkReluctance;
  const egress = new Map<number, number>();
  forEachStopWithin(index, to.x, to.y, radius, (s, d) => void egress.set(s, weigh(d)));
  const stopAt = (t: number, n: number, i: number) =>
    index.rideStop[index.trajStart[t]! + time.localPos(n, i)]!;
  /** Per stop, per trajeto: the cheapest way to finish boarding there. */
  const finish = new Map<number, { ride: RideSpec; cost: number }[]>();
  index.trajetos.forEach((_, t) => {
    const { n, len } = time.scanLength(index, t);
    if (n < 2) return;
    time.ensureRide(ctx, t);
    for (let k = 0; k < n - 1; k++) {
      const s = stopAt(t, n, k);
      if (s < 0) continue;
      let best: { ride: RideSpec; cost: number } | null = null;
      for (let j = k + 1; j < Math.min(len, k + n - 1); j++) {
        const e = egress.get(stopAt(t, n, j));
        if (e === undefined || stopAt(t, n, j) === s) continue;
        const cost = time.rideAt(ctx, t, n, j) - time.rideAt(ctx, t, n, k) + e;
        if (!best || cost < best.cost) best = { ride: { t, k, j }, cost };
      }
      if (!best) continue;
      const guess =
        ctx.depLocalS +
        Math.hypot(index.sx[s]! - from.x, index.sy[s]! - from.y) / ctx.p.doorToStopMps;
      const w = time.waitAt(ctx, t, k, guess);
      if (w === Infinity) continue;
      best.cost += w;
      finish.set(s, [...(finish.get(s) ?? []), best]);
    }
  });
  const best = new Map<string, { rides: RideSpec[]; cost: number }>();
  const offer = (rides: RideSpec[], cost: number) => {
    const key = rides.map((r) => index.trajetos[r.t]!.lineId).join('>');
    const cur = best.get(key);
    if (!cur || cost < cur.cost) best.set(key, { rides, cost });
  };
  forEachStopWithin(index, from.x, from.y, radius, (s, d) => {
    for (let g = index.spStart[s]!; g < index.spStart[s + 1]!; g++) {
      const t = index.posTraj[index.spPos[g]!]!;
      const k = index.spPos[g]! - index.trajStart[t]!;
      const { n, len } = time.scanLength(index, t);
      if (k >= n - 1) continue;
      const w = time.waitAt(ctx, t, k, ctx.depLocalS + search.walkSeconds(ctx, d));
      if (w === Infinity) continue;
      for (let j = k + 1; j < Math.min(len, k + n - 1); j++) {
        const y = stopAt(t, n, j);
        if (y < 0 || y === s) continue;
        const c = weigh(d) + w + time.rideAt(ctx, t, n, j) - time.rideAt(ctx, t, n, k);
        if (egress.has(y)) offer([{ t, k, j }], c + egress.get(y)!);
        const change = (z: number, m: number) => {
          for (const f of finish.get(z) ?? [])
            if (index.trajetos[f.ride.t]!.lineId !== index.trajetos[t]!.lineId)
              offer(
                [{ t, k, j }, f.ride],
                c + ctx.p.minTransferS + ctx.p.transferPenaltyS + weigh(m) + f.cost,
              );
        };
        change(y, 0);
        for (let i = index.trStart[y]!; i < index.trStart[y + 1]!; i++)
          change(index.trStop[i]!, index.trDistM[i]!);
      }
    }
  });
  const walkAll = build.walkOnlyItinerary(ctx, q.from, q.to);
  const longWalkS = (walkAll.totals.walkS * rank.LONG_WALK_DETOUR) / ctx.walk.detourFactor;
  const its = [...best.values()]
    .map((b) => build.buildItinerary(ctx, q.from, q.to, b.rides))
    .filter((it): it is Itinerary => it !== null)
    .filter((it) => rank.isUseful(ctx, it, walkAll.totals.walkM, q.to))
    .filter((it) => it.totals.durationS < longWalkS);
  return its;
}

/** Trips with exactly `transfers` transfers as ranked, and the rule that dropped each other one. */
function ranked(q: PlanQuery, transfers: number) {
  const why = new Map<string, string>();
  const c = router.candidates(ix, q, time.DEFAULT_ROUTER_PARAMS, transfers);
  const built = c.chains.map(c.build).filter((it): it is Itinerary => it !== null);
  const { running, timeS } = router.timeByTimetable(ix, q, built, () => true);
  for (const it of built) if (!running.includes(it)) why.set(seqOf(it), 'sem ônibus por 3 h');
  const walkAll = build.walkOnlyItinerary(c.ctx, q.from, q.to);
  const its = rank
    .rankItineraries(c.ctx, running, walkAll, {
      directWalkM: c.directWalkM,
      to: q.to,
      timeS,
      onDrop: (it, rule) => void why.set(seqOf(it), rule),
    })
    .filter((it) => !it.walkOnly);
  return { its, why };
}

const min = (ms: number) => Math.round(ms / 60_000);
/** Soonest boarding and soonest arrival, in minutes from now. */
function soonest(lives: LiveItinerary[]) {
  return {
    leaves: min(Math.min(...lives.map((l) => l.rides[0]!.boardAt.earliestMs)) - AT),
    arrives: min(Math.min(...lives.map((l) => l.arriveEstMs)) - AT),
  };
}

const lost = new Map<string, number>();
const notFirst: string[] = [];
const queryMs: number[] = [];
const rows = PAIRS.map(([a, b]) => {
  const pair = `${a} → ${b}`;
  const q = queryOf(a, b);
  const list = listOf(q);
  const runs = Array.from({ length: RUNS }, () => {
    const t0 = performance.now();
    planTrips(ix, q);
    return performance.now() - t0;
  });
  queryMs.push(pct(runs, 0.5));
  const trips = list.filter((o) => !o.walkOnly);
  for (const o of trips) {
    if (o.live.basis !== 'programado') continue;
    const sooner = earlierService(o.it, o.live);
    const says = o.live.startsLater?.departureMs ?? o.live.rides[0]!.boardAt.earliestMs;
    if (sooner !== null)
      notFirst.push(
        `${pair}, ${numbersOf(o.it)}: +${min(says - AT)} min, mas há +${min(sooner - AT)} min`,
      );
  }
  const transfers = trips.length ? Math.min(...trips.map((o) => o.transfers)) : null;
  const ref = reference(q).filter((it) => it.totals.transfers === transfers);
  const listed = new Set(trips.map((o) => seqOf(o.it)));
  const missing = ref.filter((it) => !listed.has(seqOf(it)));
  const fastest = Math.min(...trips.map((o) => o.arriveMs - AT));
  let oneMoreBus = null;
  if (ui && transfers !== null) {
    const { why } = ranked(q, transfers);
    for (const it of missing) {
      const rule = why.get(seqOf(it)) ?? 'busca (combinação nunca montada)';
      lost.set(rule, (lost.get(rule) ?? 0) + 1);
    }
    const more = transfers < router.DEFAULT_MAX_TRANSFERS ? ranked(q, transfers + 1).its : [];
    if (more.length) {
      const shown = soonest(trips.map((o) => o.live));
      const hidden = soonest(more.map((it) => enrichWithLive(ix, it, () => [], schedules, AT)));
      oneMoreBus = { options: more.length, shown, hidden };
    }
  }
  return {
    pair,
    ms: queryMs.at(-1),
    options: list.length,
    buses: trips.length,
    minBuses: transfers === null ? null : transfers + 1,
    withTransfer: trips.filter((o) => o.transfers > 0).length,
    muchSlower: trips.filter(
      (o) => o.arriveMs - AT > Math.max(fastest * 1.75, fastest + 30 * 60_000),
    ).length,
    reference: ref.length,
    missing: missing.map(numbersOf),
    oneMoreBus,
    list: list.map((o) => `${numbersOf(o.it)} ${min(o.arriveMs - AT)} min, ${o.walkM} m`),
  };
});

const tally = (xs: (number | null)[]) =>
  Object.fromEntries(
    [...new Set(xs)]
      .sort((x, y) => (x ?? 0) - (y ?? 0))
      .map((x) => [String(x), xs.filter((y) => y === x).length]),
  );
const sizes = rows.map((r) => r.options);
const later = (by: 'leaves' | 'arrives', m: number) =>
  rows
    .filter((r) => r.oneMoreBus && r.oneMoreBus.shown[by] - r.oneMoreBus.hidden[by] >= m)
    .map((r) => `${r.pair} (${r.oneMoreBus!.shown[by]} × ${r.oneMoreBus!.hidden[by]} min)`);
const savedMin = rows
  .flatMap((r) => (r.oneMoreBus ? [r.oneMoreBus.shown.arrives - r.oneMoreBus.hidden.arrives] : []))
  .filter((m) => m >= 15)
  .sort((x, y) => x - y);
const mid = savedMin.length / 2;
const summary = {
  at: new Date(AT).toISOString(),
  pairs: rows.length,
  minBuses: tally(rows.map((r) => r.minBuses)),
  optionCounts: tally(sizes),
  options: { p50: pct(sizes, 0.5), p95: pct(sizes, 0.95), max: Math.max(...sizes) },
  directPairsWithTransferOption: rows.filter((r) => r.minBuses === 1 && r.withTransfer > 0).length,
  muchSlowerOptions: rows.reduce((n, r) => n + r.muchSlower, 0),
  queryMs: {
    p50: r2(pct(queryMs, 0.5)),
    p95: r2(pct(queryMs, 0.95)),
    max: r2(Math.max(...queryMs)),
  },
  missingByRule: Object.fromEntries(lost),
  leavesLaterThanFirst: notFirst,
  oneMoreBus: {
    pairs: rows.filter((r) => r.oneMoreBus).length,
    leaves30MinSooner: later('leaves', 30),
    arrives15MinSooner: later('arrives', 15),
    medianSavingMin: (savedMin[Math.ceil(mid) - 1]! + savedMin[Math.floor(mid)]!) / 2,
  },
};
if (flag('json') !== null) console.log(JSON.stringify({ summary, rows }, null, 2));
else {
  console.log(JSON.stringify(summary, null, 2));
  if (flag('pairs') !== null)
    for (const r of rows)
      console.log(`${r.pair} [${r.options}, ${r.reference} na referência]: ${r.list.join(' | ')}`);
}
if (notFirst.length) process.exitCode = 1;
