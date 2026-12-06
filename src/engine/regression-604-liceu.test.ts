/**
 * Regression of the night of 2026-12-05 (docs/precisao-linha-nao-informada.md): bus 4114 ran the
 * 23:14 trip of line 604 from Liceu Cuiabano with no line in the feed and was never attributed.
 * Real network and timetable; the bus is driven along 604's volta shape (trajeto 80) at 25 km/h.
 */
import { describe, expect, it } from 'vitest';
import networkRaw from '../../public/data/network.json?raw';
import schedulesRaw from '../../public/data/schedules.json?raw';
import type { VehicleFix } from '../core/types';
import { decodeNetwork, decodeSchedules } from '../data/codec';
import type { EncodedNetwork, EncodedSchedules } from '../data/codec';
import { getGeom, pointAt } from './geometry';
import { createEngine, pacePriorFromSchedules } from './index';

const net = decodeNetwork(JSON.parse(networkRaw) as EncodedNetwork);
const schedules = decodeSchedules(JSON.parse(schedulesRaw) as EncodedSchedules);
const LIVE_VOLTA = net.trajetoById.get('80')!; // 604 volta, "Liceu Cuiabano", Saturday 23:14
const DEPART = Date.parse('2026-12-06T03:14:00Z'); // Saturday 2026-12-05 23:14 in Cuiabá

function fixAt(distM: number, t: number, speedKmh: number | null): VehicleFix {
  const p = { trajetoId: '', distM: 0, lat: 0, lng: 0, bearingDeg: 0, offsetM: 0 };
  pointAt(getGeom(LIVE_VOLTA), distM, p);
  return {
    id: '144999',
    prefixo: '4114',
    lat: p.lat,
    lng: p.lng,
    headingDeg: null,
    speedKmh,
    transmittedAt: t,
    receivedAt: t + 20_000,
    lineId: null,
    lineNumber: null,
    trajetoId: null,
    sentido: null,
    progressPct: null,
    passengers: null,
    etaByStopSec: {},
    ignition: true,
    offRoute: false,
    offline: false,
  };
}

describe('line attribution without a reported line', () => {
  it("a bus that leaves Liceu Cuiabano at the 604's scheduled time and follows its route is attributed to 604 as provável", () => {
    const engine = createEngine(net, {
      pacePrior: pacePriorFromSchedules(net, schedules, 'sabado'),
    });
    engine.setTimetable(schedules);
    const lineOf = (t: number) => {
      const v = engine.view('144999', t)!;
      const tid = v.inferredTrajetoId;
      return { v, numero: tid ? net.lineById.get(net.trajetoById.get(tid)!.lineId)!.numero : null };
    };
    // Parked at the first stop for 3 min before departure: no line.
    for (let t = DEPART - 180_000; t < DEPART; t += 30_000) {
      engine.ingest([fixAt(0, t, null)]);
      expect(lineOf(t + 20_000).numero).toBeNull();
    }
    // Leaves at 23:14 and follows the shape at 25 km/h, a fix every 30 s.
    let attributedAt: number | null = null;
    for (let k = 0; k <= 12; k++) {
      const t = DEPART + k * 30_000;
      engine.ingest([fixAt((25 / 3.6) * k * 30, t, 25)]);
      const { v, numero } = lineOf(t + 20_000);
      if (numero !== null) {
        expect(numero).toBe('604');
        // Inferred, never reported: the feed fields stay empty, the line comes from the engine.
        expect(v.fix.lineId).toBeNull();
        expect(engine.trajetoOf('144999')).toEqual({ trajetoId: '80', inferred: true });
        attributedAt ??= t;
      }
    }
    // Within 6 min of departure (2.5 km), as the night replay measures for 4114.
    expect(attributedAt).not.toBeNull();
    // Its arrivals are capped below "alta" (provável, never a plain live time).
    const stop = LIVE_VOLTA.stops.at(-2)!;
    const arr = engine
      .arrivals(stop.stopId, DEPART + 12 * 30_000 + 20_000)
      .find((a) => a.vehicleId === '144999');
    expect(arr).toBeDefined();
    expect(arr!.confidence).not.toBe('alta');
  });
});
