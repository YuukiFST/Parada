import { describe, expect, it } from 'vitest';
import type { Arrival, Line, Network, Sentido, Stop, Trajeto } from '../core/types';
import type { DaySchedule, Schedules } from '../data/codec';
import { cumulativeM } from '../data/codec';
import { haversineM } from '../core/geo';
import { buildPlanIndex, enrichWithLive, planTrips, stopsServing } from './index';
import { TABLE_PACE_BIAS } from './router-time';
import type { LatLng, PlanQuery, RideLeg } from './types';

// Synthetic networks on a local grid near Cuiabá: one unit = 0.004° (about 430 m).
const LAT0 = -15.6;
const LNG0 = -56.1;
const U = 0.004;
const at = (x: number, y: number): LatLng => ({ lat: LAT0 + y * U, lng: LNG0 + x * U });
/** Monday 2026-12-07 08:00 in Cuiabá (UTC-4). */
const MONDAY_8H = Date.parse('2026-12-07T12:00:00Z');

interface TrajSpec {
  id: string;
  lineId: string;
  stops: string[];
  sentido?: Sentido;
}

function makeNetwork(
  stopXY: Record<string, [number, number]>,
  lines: { id: string; numero: string }[],
  trajs: TrajSpec[],
): Network {
  const stops: Stop[] = Object.entries(stopXY).map(([id, [x, y]]) => ({
    id,
    nome: `Ponto ${id}`,
    ...at(x, y),
    trajetoIds: [],
  }));
  const stopById = new Map(stops.map((s) => [s.id, s]));
  const lineList: Line[] = lines.map((l) => ({ ...l, nome: `Linha ${l.numero}`, trajetoIds: [] }));
  const trajetos: Trajeto[] = trajs.map((t) => {
    const shape = t.stops.flatMap((id) => [stopById.get(id)!.lng, stopById.get(id)!.lat]);
    const cumM = cumulativeM(shape);
    for (const id of t.stops) stopById.get(id)!.trajetoIds.push(t.id);
    lineList.find((l) => l.id === t.lineId)!.trajetoIds.push(t.id);
    return {
      id: t.id,
      lineId: t.lineId,
      sentido: t.sentido ?? 'ida',
      headsign: `Destino ${t.id}`,
      shape,
      cumM,
      lengthM: cumM[cumM.length - 1]!,
      stops: t.stops.map((stopId, k) => ({ stopId, distM: cumM[k]! })),
    };
  });
  return {
    builtAt: 'test',
    lines: lineList,
    stops,
    trajetos,
    lineById: new Map(lineList.map((l) => [l.id, l])),
    stopById,
    trajetoById: new Map(trajetos.map((t) => [t.id, t])),
  };
}

function schedulesFor(byTrajeto: Record<string, number[]>): Schedules {
  const day = (deps: number[]): DaySchedule => ({ depSecs: deps, durMin: deps.map(() => 30) });
  return {
    builtAt: 'test',
    feed: { publisher: '', version: '', start: '', end: '', loadedAt: '', bbox: [0, 0, 0, 0] },
    dates: { util: '20261207', sabado: '20261205', domingo: '20261206' },
    byTrajeto: new Map(
      Object.entries(byTrajeto).map(([id, deps]) => [
        id,
        { util: day(deps), sabado: day(deps), domingo: day(deps) },
      ]),
    ),
  };
}

const every15min = Array.from({ length: 72 }, (_, k) => 5 * 3600 + k * 900);

function plan(net: Network, from: LatLng, to: LatLng, extra: Partial<PlanQuery> = {}) {
  return planTrips(buildPlanIndex(net), { from, to, departAtMs: MONDAY_8H, ...extra });
}

const ridesOf = (legs: { kind: string }[]) => legs.filter((l): l is RideLeg => l.kind === 'ride');

/** A straight east-west line: stops a0..a6 at x = 0..6, y = 0. */
const straight = (sentido: Sentido = 'ida', reversed = false) => {
  const ids = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
  return makeNetwork(
    Object.fromEntries(ids.map((id, k) => [id, [k, 0] as [number, number]])),
    [{ id: 'L1', numero: '101' }],
    [{ id: 'T1', lineId: 'L1', stops: reversed ? [...ids].reverse() : ids, sentido }],
  );
};

describe('planTrips', () => {
  it('finds a direct trip: board near the origin, alight near the destination', () => {
    const res = plan(straight(), at(0, 0.2), at(6, 0.2));
    expect(res.noRoute).toBeNull();
    const rides = ridesOf(res.itineraries[0]!.legs);
    expect(rides).toHaveLength(1);
    expect(rides[0]).toMatchObject({ lineId: 'L1', boardStopId: 'a0', alightStopId: 'a6' });
    expect(rides[0]!.stopIds).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
    expect(rides[0]!.ridingBasis).toBe('padrao');
    expect(rides[0]!.waitBasis).toBe('desconhecido');
    const first = res.itineraries[0]!.legs[0]!;
    expect(first.kind).toBe('walk');
  });

  it('never rides a trajeto against its stop order', () => {
    const res = plan(straight('volta', true), at(0, 0.2), at(6, 0.2));
    expect(res.itineraries.filter((i) => !i.walkOnly)).toHaveLength(0);
    expect(res.noRoute).toBe('sem-conexao');
  });

  it('rides through the terminal of a circular line', () => {
    const net = makeNetwork(
      { c0: [0, 0], c1: [3, 0], c2: [3, 3], c3: [0, 3] },
      [{ id: 'LC', numero: 'C01' }],
      [{ id: 'TC', lineId: 'LC', stops: ['c0', 'c1', 'c2', 'c3', 'c0'], sentido: 'unico' }],
    );
    const res = plan(net, at(0, 3), at(3, 0));
    const rides = ridesOf(res.itineraries[0]!.legs);
    expect(rides[0]).toMatchObject({ boardStopId: 'c3', alightStopId: 'c1', passesTerminal: true });
    expect(rides[0]!.stopIds).toEqual(['c3', 'c0', 'c1']);
  });

  const transferNet = (walk: boolean) =>
    makeNetwork(
      {
        a0: [0, 0],
        a1: [2, 0],
        a2: [4, 0],
        m0: walk ? [4.35, 0] : [9, 9], // 150 m east of a2 when walking
        n1: [4, 2],
        n2: [4, 4],
      },
      [
        { id: 'L1', numero: '101' },
        { id: 'L2', numero: '202' },
      ],
      [
        { id: 'T1', lineId: 'L1', stops: ['a0', 'a1', 'a2'] },
        { id: 'T2', lineId: 'L2', stops: [walk ? 'm0' : 'a2', 'n1', 'n2'] },
      ],
    );

  it('transfers at the same stop', () => {
    const res = plan(transferNet(false), at(0, -0.2), at(4, 4.2));
    const it0 = res.itineraries[0]!;
    expect(it0.totals.transfers).toBe(1);
    expect(it0.legs.map((l) => l.kind)).toEqual(['walk', 'ride', 'ride', 'walk']);
    const [r1, r2] = ridesOf(it0.legs);
    expect(r1!.alightStopId).toBe('a2');
    expect(r2!.boardStopId).toBe('a2');
  });

  it('transfers on foot between nearby stops', () => {
    const res = plan(transferNet(true), at(0, -0.2), at(4, 4.2));
    const it0 = res.itineraries[0]!;
    expect(it0.legs.map((l) => l.kind)).toEqual(['walk', 'ride', 'walk', 'ride', 'walk']);
    const mid = it0.legs[2]!;
    expect(mid).toMatchObject({ kind: 'walk', fromStopId: 'a2', toStopId: 'm0' });
  });

  it('returns no transfer trip when transfers are not allowed', () => {
    const res = plan(transferNet(false), at(0, -0.2), at(4, 4.2), { maxTransfers: 0 });
    expect(res.noRoute).toBe('sem-conexao');
  });

  it('keeps two lines that share a public number apart', () => {
    const net = makeNetwork(
      { a0: [0, 0], a1: [3, 0], b1: [0, 3] },
      [
        { id: 'L409a', numero: '409' },
        { id: 'L409b', numero: '409' },
      ],
      [
        { id: 'Ta', lineId: 'L409a', stops: ['a0', 'a1'] },
        { id: 'Tb', lineId: 'L409b', stops: ['a0', 'b1'] },
      ],
    );
    const toA1 = ridesOf(plan(net, at(0, 0), at(3, 0)).itineraries[0]!.legs);
    expect(toA1[0]).toMatchObject({ lineId: 'L409a', lineNumber: '409', trajetoId: 'Ta' });
    const toB1 = ridesOf(plan(net, at(0, 0), at(0, 3)).itineraries[0]!.legs);
    expect(toB1[0]).toMatchObject({ lineId: 'L409b', trajetoId: 'Tb' });
  });

  it('offers walking when the destination is within the walking limit', () => {
    const res = plan(straight(), at(1, 0.3), at(2, 0.3));
    const walkOnly = res.itineraries.find((i) => i.walkOnly);
    expect(walkOnly).toBeDefined();
    expect(walkOnly!.legs).toHaveLength(1);
    expect(res.noRoute).toBeNull();
    // With no timetable the bus waits 15 min: slower than walking 430 m, so it is not offered.
    expect(res.itineraries.every((i) => i.walkOnly)).toBe(true);
    for (const it of res.itineraries) expect(it.totals.walkM).toBeLessThanOrEqual(res.directWalkM);
  });

  it('says why there is no route', () => {
    const net = straight();
    expect(plan(net, at(0, 10), at(6, 0)).noRoute).toBe('sem-ponto-na-origem');
    expect(plan(net, at(0, 0), at(6, 10)).noRoute).toBe('sem-ponto-no-destino');
    expect(plan(net, at(6, 0.2), at(0, 0.2)).noRoute).toBe('sem-conexao');
    // Last planned departure at 05:00: at 08:00 nothing runs within three hours.
    const schedules = schedulesFor({ T1: [5 * 3600] });
    expect(plan(net, at(0, 0.2), at(6, 0.2), { schedules }).noRoute).toBe('sem-servico-no-horario');
  });

  it('waits half the planned interval and labels it', () => {
    const schedules = schedulesFor({ T1: every15min });
    const rides = ridesOf(plan(straight(), at(0, 0), at(6, 0), { schedules }).itineraries[0]!.legs);
    expect(rides[0]).toMatchObject({ waitS: 450, waitBasis: 'intervalo-tabela', busesPerHour: 4 });
  });

  it('uses the schedule pace prior for riding time and says so', () => {
    const net = straight();
    const pace = { prior: new Map([['T1', 0.1]]) }; // 10 s per metre
    const ride = ridesOf(plan(net, at(0, 0), at(6, 0), { pace }).itineraries[0]!.legs)[0]!;
    expect(ride.ridingBasis).toBe('tabela');
    // The timetable pace runs slow on the recordings: corrected by TABLE_PACE_BIAS (0.85).
    expect(ride.ridingS).toBeCloseTo(ride.distanceM * 0.1 * TABLE_PACE_BIAS, -1);
  });
});

describe('stopsServing', () => {
  it('lists the stops near the rider with the lines that reach the destination', () => {
    const net = makeNetwork(
      { a0: [0, 0], a1: [0.5, 0], a2: [6, 0], z0: [0.3, 0.3], z1: [0.3, 6] },
      [
        { id: 'L1', numero: '101' },
        { id: 'L9', numero: '909' },
      ],
      [
        { id: 'T1', lineId: 'L1', stops: ['a0', 'a1', 'a2'] },
        { id: 'T9', lineId: 'L9', stops: ['z0', 'z1'] },
      ],
    );
    const res = stopsServing(buildPlanIndex(net), {
      near: at(0.2, 0),
      to: at(6, 0),
      departAtMs: MONDAY_8H,
    });
    expect(res.noRoute).toBeNull();
    expect(res.stops.map((s) => s.stopId).sort()).toEqual(['a0', 'a1']);
    expect(res.stops[0]!.options[0]).toMatchObject({
      lineNumber: '101',
      alightStopId: 'a2',
      needsTransfer: false,
    });
  });
});

describe('enrichWithLive', () => {
  const net = straight();
  const ix = buildPlanIndex(net);
  const schedules = schedulesFor({ T1: every15min });
  const itinerary = planTrips(ix, {
    from: at(0, 0),
    to: at(6, 0),
    departAtMs: MONDAY_8H,
    schedules,
  }).itineraries[0]!;
  const arrival = (over: Partial<Arrival>): Arrival => ({
    vehicleId: 'v1',
    prefixo: '1001',
    lineId: 'L1',
    lineNumber: '101',
    trajetoId: 'T1',
    headsign: 'Destino T1',
    stopId: 'a0',
    etaSec: 300,
    distM: 1500,
    confidence: 'alta',
    source: 'modelo',
    passengers: null,
    ...over,
  });

  it('uses live buses when the engine has them, and only them', () => {
    const live = enrichWithLive(ix, itinerary, () => [arrival({})], schedules, MONDAY_8H);
    const deps = live.rides[0]!.departures;
    expect(deps.kind).toBe('ao-vivo');
    expect(deps.kind === 'ao-vivo' && deps.items.map((d) => d.vehicleId)).toEqual(['v1']);
    expect(live.basis).toBe('ao-vivo');
  });

  it('falls back to the timetable, ignoring live buses of another trajeto', () => {
    const other = arrival({ trajetoId: 'T-other', lineId: 'L-other' });
    const live = enrichWithLive(ix, itinerary, () => [other], schedules, MONDAY_8H);
    const deps = live.rides[0]!.departures;
    expect(deps.kind).toBe('programado');
    expect(live.basis).toBe('programado');
  });

  it('never rests a departure on a bus whose line was inferred', () => {
    const inferred = (id: string) => id === 'v1';
    const live = enrichWithLive(ix, itinerary, () => [arrival({})], schedules, MONDAY_8H, inferred);
    expect(live.rides[0]!.departures.kind).toBe('programado');
  });

  it('says when it has neither', () => {
    const live = enrichWithLive(ix, itinerary, () => [], null, MONDAY_8H);
    expect(live.rides[0]!.departures.kind).toBe('sem-dados');
    expect(live.basis).toBe('estimado');
  });
});

describe('buildPlanIndex', () => {
  it('links stops within the transfer radius only', () => {
    const ix = buildPlanIndex(
      makeNetwork({ p: [0, 0], q: [0.5, 0], r: [2, 0] }, [{ id: 'L', numero: '1' }], []),
    );
    const p = ix.stopIdx.get('p')!;
    const linked = [...ix.trStop.subarray(ix.trStart[p]!, ix.trStart[p + 1]!)].map(
      (s) => ix.stopIds[s],
    );
    expect(linked).toEqual(['q']);
    const d = haversineM(at(0, 0).lat, at(0, 0).lng, at(0.5, 0).lat, at(0.5, 0).lng);
    expect(ix.trDistM[ix.trStart[p]!]).toBeCloseTo(d, -1);
  });
});

describe('planTrips: walking, riding away, broken shapes', () => {
  it('never offers a bus trip slower than a long walk, and offers the walk instead', () => {
    // 2.6 km at 2 s/m: the ride alone takes over an hour; walking takes about 49 min.
    const pace = { prior: new Map([['T1', 2]]) };
    const res = plan(straight(), at(0, 0), at(6, 0), { pace });
    expect(res.directWalkM).toBeGreaterThan(2000);
    expect(res.itineraries).toHaveLength(1);
    expect(res.itineraries[0]!.walkOnly).toBe(true);
    expect(res.noRoute).toBeNull();
  });

  it('does not offer a 3.5 km walk when a bus is clearly faster', () => {
    const res = plan(straight(), at(0, 0), at(6, 0));
    expect(res.itineraries.some((i) => i.walkOnly)).toBe(false);
  });

  // X rides away (L1 west to w) then back east on L2; Y rides east on L3 then L4.
  const awayNet = () =>
    makeNetwork(
      { o: [0, 0], w: [-2, 0], m: [3, 0.05], d: [6, 0], d2: [6, 0.05] },
      [
        { id: 'L1', numero: '101' },
        { id: 'L2', numero: '202' },
        { id: 'L3', numero: '303' },
        { id: 'L4', numero: '404' },
      ],
      [
        { id: 'T1', lineId: 'L1', stops: ['o', 'w'] },
        { id: 'T2', lineId: 'L2', stops: ['w', 'd'] },
        { id: 'T3', lineId: 'L3', stops: ['o', 'm'] },
        { id: 'T4', lineId: 'L4', stops: ['m', 'd2'] },
      ],
    );
  const firstLine = (it: { legs: { kind: string }[] }) => ridesOf(it.legs)[0]?.lineId;

  it('drops a first ride away from the destination when a comparable trip does not ride away', () => {
    const pace = {
      prior: new Map([
        ['T1', 0.01],
        ['T2', 0.01],
        ['T3', 0.2],
        ['T4', 0.2],
      ]),
    };
    const res = plan(awayNet(), at(0, 0), at(6, 0), { pace });
    const lines = res.itineraries.filter((i) => !i.walkOnly).map(firstLine);
    expect(lines).toContain('L3');
    expect(lines).not.toContain('L1');
  });

  it('keeps it, ranked lower, when it is much faster than every alternative', () => {
    const pace = {
      prior: new Map([
        ['T1', 0.01],
        ['T2', 0.01],
        ['T3', 1.2],
        ['T4', 1.2],
      ]),
    };
    const res = plan(awayNet(), at(0, 0), at(6, 0), { pace });
    expect(res.itineraries.filter((i) => !i.walkOnly).map(firstLine)).toContain('L1');
  });

  it('draws a ride stop to stop when its stops sit off the shape', () => {
    const net = straight();
    const t = net.trajetos[0]!;
    // a6 projected onto a2's place: the slice would end 1.7 km before the stop.
    t.stops[6] = { ...t.stops[6]!, distM: t.stops[2]!.distM + 1 };
    const ride = ridesOf(plan(net, at(0, 0.2), at(6, 0.2)).itineraries[0]!.legs)[0]!;
    expect(ride.alightStopId).toBe('a6');
    expect(ride.shapeEstimated).toBe(true);
    const stops = ride.stopIds.map((id) => net.stopById.get(id)!);
    expect(ride.shape).toEqual(stops.flatMap((st) => [st.lng, st.lat]));
  });

  it('keeps the shape when the stops are on it', () => {
    const ride = ridesOf(plan(straight(), at(0, 0.2), at(6, 0.2)).itineraries[0]!.legs)[0]!;
    expect(ride.shapeEstimated).toBe(false);
  });
});
