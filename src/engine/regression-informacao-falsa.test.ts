/**
 * Regressions (2026-12-06, "no false information on screen"), on the real network.
 *
 * Upstream loaded a new GTFS file that day and numbered its patterns again: a 711 arrived with the
 * id our data had for the 517 and was drawn, and predicted, as the 517.
 */
import { expect, it } from 'vitest';
import raw from '../../public/data/network.json?raw';
import type { Trajeto, VehicleFix } from '../core/types';
import { decodeNetwork, type EncodedNetwork } from '../data/codec';
import { offPathStops } from '../data/offPath';
import { parsePayload } from '../realtime/feed';
import { createEngine } from './index';

const net = decodeNetwork(JSON.parse(raw) as EncodedNetwork);
const T0 = Date.parse('2026-12-06T23:30:00Z');
const lineOf = (numero: string) => net.lines.find((l) => l.numero === numero)!;

/** One upstream bus at `distM` of `t`, through the proxy's and the feed's own decoding. */
function upstreamFix(t: Trajeto, distM: number, extra: Record<string, unknown>): VehicleFix {
  let i = 0;
  while (t.cumM[i + 1]! < distM) i++;
  const k = (distM - t.cumM[i]!) / (t.cumM[i + 1]! - t.cumM[i]!);
  const at = (o: number) =>
    t.shape[2 * i + o]! + k * (t.shape[2 * i + 2 + o]! - t.shape[2 * i + o]!);
  const line = net.lineById.get(t.lineId)!;
  const v = parsePayload({
    updatedAt: new Date(T0).toISOString(),
    vehicles: [
      {
        id: 'bus',
        label: '1',
        lat: at(1),
        lon: at(0),
        speed: 20,
        ts: T0 / 1000,
        routeId: t.lineId,
        route: { id: t.lineId, short: line.numero },
        patternId: 9999,
        dir: t.sentido === 'volta' ? 1 : 0,
        headsign: t.headsign,
        ...extra,
      },
    ],
  })!.vehicles[0]!;
  const { ts, dir, ...rest } = v;
  return {
    ...rest,
    transmittedAt: ts * 1000,
    receivedAt: T0,
    sentido: dir === null ? null : dir === 1 ? 'volta' : 'ida',
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
  };
}
const trajetoFor = (t: Trajeto, extra: Record<string, unknown>) => {
  const e = createEngine(net);
  e.ingest([upstreamFix(t, t.lengthM / 2, extra)]);
  return { used: e.trajetoOf('bus'), fix: e.view('bus', T0)!.fix };
};
const of = (numero: string, sentido: string) =>
  net.trajetos.find((t) => t.lineId === lineOf(numero).id && t.sentido === sentido)!;

it('a bus keeps its line and direction when upstream numbers its patterns again', () => {
  const volta = of('711', 'volta');
  const other = of('517', 'ida');
  const { used, fix } = trajetoFor(volta, { patternId: Number(other.id), headsign: 'Volta' });
  expect(used).toEqual({ trajetoId: volta.id, inferred: false });
  expect(fix.trajetoId).toBe(volta.id);
});

it('each A02 variant is told apart by its headsign', () => {
  const variants = net.trajetos.filter((t) => t.lineId === lineOf('A02').id);
  expect(variants.length).toBeGreaterThan(2);
  for (const t of variants) expect(trajetoFor(t, {}).fix.trajetoId).toBe(t.id);
});

it("a bus whose routeId still names its last line is shown on its trip's line", () => {
  const t = of('319', 'volta');
  const { fix } = trajetoFor(t, { routeId: lineOf('206').id });
  expect([fix.lineId, fix.lineNumber, fix.trajetoId]).toEqual([t.lineId, '319', t.id]);
});

it('a bus silent for 180 s gives no arrival time', () => {
  const t = of('711', 'volta');
  const e = createEngine(net);
  e.ingest([upstreamFix(t, t.lengthM / 2, {})]);
  const last = t.stops.at(-1)!.stopId;
  expect(e.arrivals(last, T0 + 170_000)).toHaveLength(1);
  expect(e.arrivals(last, T0 + 181_000)).toEqual([]);
});

it('a stop registered away from the path gets no arrival time', () => {
  const off = offPathStops(net);
  const t = net.trajetos.find(
    (x) => net.lineById.get(x.lineId)!.numero === '330' && x.stops.some((s) => off.has(s)),
  )!;
  const e = createEngine(net);
  e.ingest([upstreamFix(t, 50, {})]);
  for (const s of t.stops.filter((x) => off.has(x) && x.distM > 300))
    expect(e.arrivals(s.stopId, T0 + 1000)).toEqual([]);
  expect(e.arrivals(t.stops.at(-1)!.stopId, T0 + 1000)).toHaveLength(1);
});
