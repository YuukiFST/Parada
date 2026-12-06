/**
 * Development stand-ins for src/data, src/realtime and src/engine, matching the contracts in
 * src/core/contracts.ts. A hand-made network around MAP_CENTER (5 lines, 2 trajetos each) and
 * a simulated fleet (40 by default, `&frota=<n>` in src/state/deps.ts) that reports every 10-20 s. Not shipped once src/state/deps.ts points
 * at the real modules.
 *
 * Every 20 vehicles, some exercise the engine's display states (`SCENARIO_BY_SLOT`): one the
 * engine is unsure of, one 240 m off its trajeto, one with no line, one whose feed direction
 * label is wrong and corrected by the engine, two that go quiet for minutes (stale), one already
 * stale when the app opens, and one with no line whose line the engine infers ("linha provável").
 *
 * Line 620 (`TIMETABLE_ONLY_LINE`) has no bus at all: only its fake timetable (`loadSchedules`,
 * every line has one), with no departure on Sundays, for the "não está rodando agora" state.
 * `&lento=<s>` holds the network and the first fleet snapshot back by s seconds (loading states).
 */
import { MAP_CENTER } from '../core/config';
import type { CreateEngine, Feed, FeedHandlers, LoadNetwork } from '../core/contracts';
import type { Subset } from '../realtime/subset';
import { bearingDeg, haversineM } from '../core/geo';
import type { DaySchedule, DayType, Schedules } from '../data';
import type {
  Arrival,
  Confidence,
  Line,
  Network,
  Stop,
  Trajeto,
  VehicleFix,
  VehicleView,
} from '../core/types';

// ---------------------------------------------------------------- shape helpers

export interface ShapePoint {
  lat: number;
  lng: number;
  bearingDeg: number;
}

/** Point at distM metres along a trajeto shape (clamped to its ends). */
export function pointAlong(t: Trajeto, distM: number): ShapePoint {
  const n = t.cumM.length;
  const d = Math.min(Math.max(distM, 0), t.lengthM);
  let i = 1;
  while (i < n - 1 && (t.cumM[i] ?? 0) < d) i++;
  const c0 = t.cumM[i - 1] ?? 0;
  const c1 = t.cumM[i] ?? c0;
  const f = c1 > c0 ? (d - c0) / (c1 - c0) : 0;
  const lng0 = t.shape[(i - 1) * 2] ?? 0;
  const lat0 = t.shape[(i - 1) * 2 + 1] ?? 0;
  const lng1 = t.shape[i * 2] ?? lng0;
  const lat1 = t.shape[i * 2 + 1] ?? lat0;
  return {
    lat: lat0 + (lat1 - lat0) * f,
    lng: lng0 + (lng1 - lng0) * f,
    bearingDeg: bearingDeg(lat0, lng0, lat1, lng1),
  };
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- network

interface LineDef {
  numero: string;
  nome: string;
  from: string;
  to: string;
  pts: [number, number][]; // km offsets [east, north] from MAP_CENTER
}

const LINE_DEFS: LineDef[] = [
  {
    numero: '101',
    nome: 'Centro / CPA III',
    from: 'Centro',
    to: 'CPA III',
    pts: [
      [0, 0],
      [0.8, 1.5],
      [1.5, 3],
      [2.6, 4.2],
      [3.2, 5.5],
    ],
  },
  {
    numero: '205',
    nome: 'Várzea Grande / Centro',
    from: 'Várzea Grande',
    to: 'Centro',
    pts: [
      [-6, -1.5],
      [-4, -1],
      [-2.5, -0.6],
      [-1, -0.2],
      [0, 0],
    ],
  },
  {
    numero: '306',
    nome: 'Coxipó / Centro',
    from: 'Coxipó',
    to: 'Centro',
    pts: [
      [0.2, -5.5],
      [0.5, -3.5],
      [0.3, -2],
      [0.1, -0.8],
      [0, 0.2],
    ],
  },
  {
    numero: '407',
    nome: 'Boa Esperança / Porto',
    from: 'Boa Esperança',
    to: 'Porto',
    pts: [
      [4, 0.5],
      [2.5, 0.8],
      [1, 0.4],
      [-0.5, 0.6],
      [-2, -0.4],
    ],
  },
  {
    numero: '512',
    nome: 'Morada da Serra / UFMT',
    from: 'Morada da Serra',
    to: 'UFMT',
    pts: [
      [2, 6],
      [2.5, 3.5],
      [3, 1.5],
      [3.3, -0.5],
      [3.4, -2],
    ],
  },
  {
    numero: '620',
    nome: 'Distrito Industrial / Centro',
    from: 'Distrito Industrial',
    to: 'Centro',
    pts: [
      [-3.5, 4.5],
      [-2.6, 3.4],
      [-1.8, 2.2],
      [-1, 1.2],
      [-0.3, 0.4],
    ],
  },
];

/** The line with no bus, only a timetable (the last of LINE_DEFS). */
export const TIMETABLE_ONLY_LINE = String(9100 + LINE_DEFS.length - 1);

/** `&lento=<s>`: extra delay for the network and the first fleet snapshot, in ms. */
const slowMs = (): number => {
  const s = Number(
    new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('lento'),
  );
  return Number.isFinite(s) && s > 0 ? Math.min(s, 120) * 1000 : 0;
};

const STREETS = [
  'Av. Getúlio Vargas',
  'Rua Barão de Melgaço',
  'Av. Isaac Póvoas',
  'Av. do CPA',
  'Rua Joaquim Murtinho',
  'Av. Fernando Corrêa',
  'Rua Comandante Costa',
  'Av. Miguel Sutil',
  'Rua 13 de Junho',
  'Av. Coronel Escolástico',
  'Rua Pedro Celestino',
  'Av. Tenente Coronel Duarte',
  'Av. Beira Rio',
  'Rua Presidente Marques',
  'Av. Carmindo de Campos',
  'Av. Archimedes Pereira Lima',
  'Rua Batista das Neves',
  'Av. Dom Bosco',
  'Av. Mato Grosso',
  'Rua Estevão de Mendonça',
];

function km2ll(east: number, north: number): [number, number] {
  const lat = MAP_CENTER.lat + north / 110.574;
  const lng = MAP_CENTER.lng + east / (111.32 * Math.cos((lat * Math.PI) / 180));
  return [lng, lat];
}

function buildShape(def: LineDef, rand: () => number): number[] {
  const out: number[] = [];
  for (let i = 0; i < def.pts.length; i++) {
    const p = def.pts[i]!;
    const q = def.pts[i + 1];
    out.push(...km2ll(p[0], p[1]));
    if (!q) break;
    // Densify with a gentle wiggle so arrows visibly turn.
    for (let k = 1; k < 5; k++) {
      const f = k / 5;
      const wob = (rand() - 0.5) * 0.25;
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const len = Math.hypot(dx, dy) || 1;
      out.push(...km2ll(p[0] + dx * f - (dy / len) * wob, p[1] + dy * f + (dx / len) * wob));
    }
  }
  return out;
}

function cumulative(shape: number[]): number[] {
  const cum = [0];
  for (let i = 2; i < shape.length; i += 2) {
    const d = haversineM(shape[i - 1]!, shape[i - 2]!, shape[i + 1]!, shape[i]!);
    cum.push(cum[cum.length - 1]! + d);
  }
  return cum;
}

function reverseShape(shape: number[]): number[] {
  const out: number[] = [];
  for (let i = shape.length - 2; i >= 0; i -= 2) out.push(shape[i]!, shape[i + 1]!);
  return out;
}

export function buildFakeNetwork(): Network {
  const rand = rng(7);
  const lines: Line[] = [];
  const stops: Stop[] = [];
  const trajetos: Trajeto[] = [];
  let streetIdx = 0;

  const findOrCreateStop = (lat: number, lng: number): Stop => {
    const near = stops.find((s) => haversineM(s.lat, s.lng, lat, lng) < 140);
    if (near) return near;
    const street = STREETS[streetIdx++ % STREETS.length]!;
    const nome = `${street}, ${100 + Math.floor(rand() * 30) * 50}`;
    const s: Stop = { id: String(5000 + stops.length), nome, lat, lng, trajetoIds: [] };
    stops.push(s);
    return s;
  };

  LINE_DEFS.forEach((def, li) => {
    const lineId = String(9100 + li);
    const ida = buildShape(def, rand);
    const volta = reverseShape(ida);
    const idaCum = cumulative(ida);
    const L = idaCum[idaCum.length - 1]!;
    const idaT: Trajeto = {
      id: `${lineId}-I`,
      lineId,
      sentido: 'ida',
      headsign: def.to,
      shape: ida,
      cumM: idaCum,
      lengthM: L,
      stops: [],
    };
    const voltaCum = cumulative(volta);
    const voltaT: Trajeto = {
      id: `${lineId}-V`,
      lineId,
      sentido: 'volta',
      headsign: def.from,
      shape: volta,
      cumM: voltaCum,
      lengthM: voltaCum[voltaCum.length - 1]!,
      stops: [],
    };
    const ds: number[] = [];
    for (let d = 0; d < L - 200; d += 520) ds.push(d);
    ds.push(L);
    for (const d of ds) {
      const p = pointAlong(idaT, d);
      const s = findOrCreateStop(p.lat, p.lng);
      if (!idaT.stops.some((x) => x.stopId === s.id)) idaT.stops.push({ stopId: s.id, distM: d });
    }
    voltaT.stops = [...idaT.stops].reverse().map((x) => ({ stopId: x.stopId, distM: L - x.distM }));
    for (const t of [idaT, voltaT]) {
      for (const ts of t.stops) {
        const s = stops.find((x) => x.id === ts.stopId)!;
        if (!s.trajetoIds.includes(t.id)) s.trajetoIds.push(t.id);
      }
      trajetos.push(t);
    }
    lines.push({
      id: lineId,
      numero: def.numero,
      nome: def.nome,
      trajetoIds: [idaT.id, voltaT.id],
    });
  });

  return {
    builtAt: new Date().toISOString(),
    lines,
    stops,
    trajetos,
    lineById: new Map(lines.map((l) => [l.id, l])),
    stopById: new Map(stops.map((s) => [s.id, s])),
    trajetoById: new Map(trajetos.map((t) => [t.id, t])),
  };
}

let shared: Network | null = null;
const fakeNetwork = (): Network => (shared ??= buildFakeNetwork());

export const loadNetwork: LoadNetwork = () =>
  new Promise((resolve) => setTimeout(() => resolve(fakeNetwork()), 300 + slowMs()));

// ---------------------------------------------------------------- timetable

const H = 3600;
const every = (from: number, to: number, stepMin: number): number[] => {
  const out: number[] = [];
  for (let t = from; t <= to; t += stepMin * 60) out.push(t);
  return out;
};
const day = (depSecs: number[], durMin: number): DaySchedule => ({
  depSecs,
  durMin: depSecs.map(() => durMin),
});

/**
 * A timetable for every fake trajeto (the real schedules.json does not know the fake ids): every
 * 15 min on weekdays, 20 on Saturdays, 30 on Sundays, 05:00 to 23:00. Line 620 runs only at the
 * rush hours on weekdays, Saturday mornings, and not on Sundays.
 */
export const loadSchedules = (): Promise<Schedules> => {
  const net = fakeNetwork();
  const byTrajeto = new Map<string, Record<DayType, DaySchedule>>();
  for (const t of net.trajetos) {
    const dur = Math.max(10, Math.round((t.lengthM / 1000 / 17) * 60));
    byTrajeto.set(
      t.id,
      t.lineId === TIMETABLE_ONLY_LINE
        ? {
            util: day([...every(5.5 * H, 8.5 * H, 30), ...every(16.5 * H, 19.5 * H, 30)], dur),
            sabado: day(every(6 * H, 12 * H, 60), dur),
            domingo: day([], dur),
          }
        : {
            util: day(every(5 * H, 23 * H, 15), dur),
            sabado: day(every(5 * H, 23 * H, 20), dur),
            domingo: day(every(5 * H, 23 * H, 30), dur),
          },
    );
  }
  return Promise.resolve({
    builtAt: net.builtAt,
    feed: {
      publisher: 'fake',
      version: 'fake',
      start: '',
      end: '',
      loadedAt: '',
      bbox: [0, 0, 0, 0],
    },
    dates: { util: '20261207', sabado: '20261205', domingo: '20261206' },
    byTrajeto,
  });
};

// ---------------------------------------------------------------- feed

/**
 * What a simulated bus demonstrates, by its index modulo 20 (index 0, "Carro 10100", stays plain:
 * the e2e specs follow it). `quiet` buses report every 4 min and turn stale after 180 s.
 */
type Scenario =
  | 'normal'
  | 'uncertain'
  | 'off-route'
  | 'unassigned'
  | 'corrected'
  | 'quiet'
  | 'stale'
  | 'inferred';
const SCENARIO_BY_SLOT: Partial<Record<number, Scenario>> = {
  3: 'uncertain',
  5: 'off-route',
  7: 'unassigned',
  9: 'quiet',
  11: 'corrected',
  13: 'stale',
  15: 'inferred',
  19: 'quiet',
};
export const scenarioOf = (i: number): Scenario => SCENARIO_BY_SLOT[i % 20] ?? 'normal';
/** Lateral offset of the `off-route` bus from its trajeto (the view's `offsetM`). */
const OFF_ROUTE_M = 240;
/** Age of the `stale` bus's only fix: past the 180 s limit from the first frame. */
const STALE_AT_OPEN_S = 200;

/**
 * Ground truth the fake engine "recovers" for a bus: its scenario and, for a mislabelled bus,
 * the trajeto and distance it really runs on (the real engine learns these from movement).
 */
interface Truth {
  scenario: Scenario;
  trajetoId: string;
  distM: number;
}
const truth = new Map<string, Truth>();

interface SimVehicle {
  scenario: Scenario;
  id: string;
  prefixo: string;
  line: Line;
  trajeto: Trajeto;
  distM: number;
  speedMs: number;
  t: number; // sim time of distM
  nextFixAt: number;
  intervalMs: number;
  passengers: number | null;
  lastFix: VehicleFix | null;
}

export const DEFAULT_FLEET = 40;

/** The fake feed with `size` vehicles; seeded, so the first 40 start where they do at any size. */
export const createFakeFeed =
  (
    size: number,
  ): ((
    handlers: FeedHandlers,
  ) => Feed & { setSubset(s: Subset | null): void; setSaver(on: boolean): void }) =>
  (handlers) => {
    const net = fakeNetwork();
    const rand = rng(42);
    const now0 = Date.now();
    const sims: SimVehicle[] = [];
    // Line 620 has no bus: the fleet runs on the other lines, as it did before 620 existed.
    const live = net.trajetos.filter((t) => t.lineId !== TIMETABLE_ONLY_LINE);
    for (let i = 0; i < size; i++) {
      const t = live[i % live.length]!;
      const scenario = scenarioOf(i);
      sims.push({
        scenario,
        id: `v${1000 + i}`,
        prefixo: String(10100 + i * 7),
        line: net.lineById.get(t.lineId)!,
        trajeto: t,
        distM: rand() * t.lengthM * 0.9,
        speedMs: 4 + rand() * 5,
        t: now0,
        nextFixAt: now0 - 1,
        // Quiet vehicles report every 4 min, to exercise the stale state.
        // The stale bus reports once (already old) and never again.
        intervalMs:
          scenario === 'quiet'
            ? 240_000
            : scenario === 'stale'
              ? Infinity
              : 10_000 + rand() * 10_000,
        passengers: rand() < 0.3 ? null : Math.floor(rand() * 70),
        lastFix: null,
      });
    }

    let lines: string[] = [];
    /** Like the real feed's subset (src/realtime/subset.ts); null = the whole fleet. */
    let subset: Subset | null = null;
    let idle = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let closed = false;
    let wanted = false;
    let first = true;
    const inScope = (v: SimVehicle) => {
      if (subset && !subset.all) {
        if (subset.ids.includes(v.id) || subset.ids.includes(v.prefixo)) return true;
        // Buses with no line come with any line request (the real feed sends those in its boxes).
        if (v.scenario === 'unassigned' || v.scenario === 'inferred')
          return subset.lines.length > 0;
        if (!subset.lines.includes(v.line.id)) return false;
      }
      return lines.length === 0 || lines.includes(v.line.id);
    };

    const advance = (v: SimVehicle, now: number) => {
      v.distM += (v.speedMs * (now - v.t)) / 1000;
      v.t = now;
      while (v.distM >= v.trajeto.lengthM) {
        v.distM -= v.trajeto.lengthM;
        const other = v.line.trajetoIds.find((id) => id !== v.trajeto.id);
        v.trajeto = (other && net.trajetoById.get(other)) || v.trajeto;
      }
    };

    const makeFix = (v: SimVehicle, now: number): VehicleFix => {
      const p = pointAlong(v.trajeto, v.distM);
      const jitter = () => (rand() - 0.5) * 0.00012;
      truth.set(v.id, { scenario: v.scenario, trajetoId: v.trajeto.id, distM: v.distM });
      // Off-route: the bus runs parallel to its trajeto, OFF_ROUTE_M to its right.
      const side = v.scenario === 'off-route' ? OFF_ROUTE_M : 0;
      const rad = ((p.bearingDeg + 90) * Math.PI) / 180;
      const lat = p.lat + (side * Math.cos(rad)) / 110_574;
      const lng = p.lng + (side * Math.sin(rad)) / (111_320 * Math.cos((p.lat * Math.PI) / 180));
      // Corrected: the feed labels the bus with the sibling trajeto (the other direction).
      const label =
        v.scenario === 'corrected'
          ? (net.trajetoById.get(v.line.trajetoIds.find((id) => id !== v.trajeto.id) ?? '') ??
            v.trajeto)
          : v.trajeto;
      const none = v.scenario === 'unassigned' || v.scenario === 'inferred';
      const at = v.scenario === 'stale' ? now - STALE_AT_OPEN_S * 1000 : now;
      return {
        id: v.id,
        prefixo: v.prefixo,
        lat: lat + jitter(),
        lng: lng + jitter(),
        headingDeg: (p.bearingDeg + (rand() - 0.5) * 10 + 360) % 360,
        speedKmh: v.speedMs * 3.6,
        transmittedAt: at,
        receivedAt: at,
        lineId: none ? null : v.line.id,
        lineNumber: none ? null : v.line.numero,
        trajetoId: none ? null : label.id,
        sentido: none ? null : label.sentido,
        progressPct: none
          ? null
          : label === v.trajeto
            ? (v.distM / v.trajeto.lengthM) * 100
            : (1 - v.distM / v.trajeto.lengthM) * 100,
        passengers: v.passengers,
        etaByStopSec: {},
        ignition: true,
        offRoute: v.scenario === 'off-route',
        offline: false,
      };
    };

    const tick = () => {
      const now = Date.now();
      const up: VehicleFix[] = [];
      for (const v of sims) {
        if (now < v.nextFixAt) continue;
        advance(v, now);
        v.nextFixAt = now + v.intervalMs;
        v.lastFix = makeFix(v, now);
        if (inScope(v)) up.push(v.lastFix);
      }
      if (up.length) handlers.onUpsert(up);
    };

    const snapshot = () => {
      const now = Date.now();
      for (const v of sims)
        if (!v.lastFix) {
          advance(v, now);
          v.lastFix = makeFix(v, now);
        }
      handlers.onSnapshot(sims.filter(inScope).map((v) => v.lastFix!));
    };

    const start = () => {
      if (timer || closed || wanted || idle) return;
      wanted = true;
      handlers.onStatus('connecting');
      setTimeout(
        () => {
          if (closed || timer || !wanted) return;
          snapshot();
          handlers.onStatus('live');
          timer = setInterval(tick, 1000);
        },
        500 + (first ? slowMs() : 0),
      );
      first = false;
    };
    const stop = () => {
      wanted = false;
      if (timer) clearInterval(timer);
      timer = null;
    };

    start();
    return {
      setLines(ids) {
        lines = [...ids];
        if (timer) snapshot();
      },
      setSubset(next: Subset | null) {
        const empty = !next || (!next.all && next.lines.length === 0 && next.ids.length === 0);
        subset = empty ? null : next;
        if (empty) {
          idle = true;
          stop();
          handlers.onSnapshot([]);
          handlers.onStatus('paused');
          return;
        }
        if (idle) {
          idle = false;
          start();
        } else if (timer) snapshot();
      },
      setSaver() {
        /* the fakes tick locally: nothing to save */
      },
      pause() {
        stop();
        handlers.onStatus('paused');
      },
      resume() {
        if (!idle) start();
      },
      close() {
        closed = true;
        stop();
      },
    };
  };

// ---------------------------------------------------------------- engine

/** Same limit as the real engine (`DisplayState` in src/core/types.ts). */
const STALE_SEC = 180;

export const createEngine: CreateEngine = (network) => {
  const fixes = new Map<string, VehicleFix>();

  const viewOf = (fix: VehicleFix, now: number): VehicleView => {
    const ageSec = Math.max(0, (now - fix.transmittedAt) / 1000);
    const stale = ageSec > STALE_SEC;
    const known = truth.get(fix.id);
    const scenario = known?.scenario ?? 'normal';
    const corrected = scenario === 'corrected' && !!known;
    // No line in the feed; the engine infers it from movement (the truth, here).
    const inferredLine = scenario === 'inferred' && !!known;
    const fromTruth = corrected || inferredLine;
    const t = fromTruth
      ? network.trajetoById.get(known!.trajetoId)
      : fix.trajetoId
        ? network.trajetoById.get(fix.trajetoId)
        : undefined;
    if (!t || (fix.progressPct === null && !inferredLine) || scenario === 'off-route') {
      return {
        fix,
        match: null,
        lat: fix.lat,
        lng: fix.lng,
        bearingDeg: fix.headingDeg,
        ageSec,
        stale,
        inferredTrajetoId: null,
        displayState: stale ? 'stale' : t ? 'off-route' : 'unassigned',
        offsetM: t ? OFF_ROUTE_M : null,
      };
    }
    const uncertain = scenario === 'uncertain';
    const base = fromTruth ? known!.distM : ((fix.progressPct ?? 0) / 100) * t.lengthM;
    // An uncertain bus is held at its reported point, never moved along the shape.
    const travel = stale || uncertain ? 0 : ((fix.speedKmh ?? 0) / 3.6) * Math.min(ageSec, 60);
    const distM = Math.min(t.lengthM, base + travel);
    const p = pointAlong(t, distM);
    return {
      fix,
      match: {
        trajetoId: t.id,
        distM,
        lat: p.lat,
        lng: p.lng,
        bearingDeg: p.bearingDeg,
        offsetM: 0,
      },
      lat: p.lat,
      lng: p.lng,
      bearingDeg: uncertain ? fix.headingDeg : p.bearingDeg,
      ageSec,
      stale,
      inferredTrajetoId: fromTruth ? t.id : null,
      displayState: stale ? 'stale' : uncertain ? 'uncertain' : 'on-route',
      offsetM: 4,
    };
  };

  return {
    ingestSnapshot(list) {
      fixes.clear();
      for (const f of list) fixes.set(f.id, f);
    },
    ingest(list) {
      for (const f of list) fixes.set(f.id, f);
    },
    remove(ids) {
      for (const id of ids) fixes.delete(id);
    },
    views(now) {
      const out: VehicleView[] = [];
      for (const f of fixes.values()) out.push(viewOf(f, now));
      return out;
    },
    view(id, now) {
      const f = fixes.get(id);
      return f ? viewOf(f, now) : null;
    },
    arrivals(stopId, now) {
      const out: Arrival[] = [];
      for (const f of fixes.values()) {
        const v = viewOf(f, now);
        // Like the real engine: only buses placed on their trajeto enter arrivals.
        if (!v.match || v.displayState === 'uncertain') continue;
        const t = network.trajetoById.get(v.match.trajetoId);
        const ts = t?.stops.find((s) => s.stopId === stopId);
        if (!t || !ts || ts.distM < v.match.distM - 10) continue;
        const distM = Math.max(0, ts.distM - v.match.distM);
        const etaSec = distM / Math.max((f.speedKmh ?? 0) / 3.6, 4);
        const confidence: Confidence = v.stale
          ? 'baixa'
          : distM < 1500
            ? 'alta'
            : distM < 4000
              ? 'media'
              : 'baixa';
        out.push({
          vehicleId: f.id,
          prefixo: f.prefixo,
          lineId: t.lineId,
          lineNumber: f.lineNumber ?? '',
          trajetoId: t.id,
          headsign: t.headsign,
          stopId,
          etaSec,
          distM,
          confidence,
          source: 'modelo',
          passengers: f.passengers,
        });
      }
      return out.sort((a, b) => a.etaSec - b.etaSec);
    },
  };
};
