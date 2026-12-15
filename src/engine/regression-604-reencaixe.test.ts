/**
 * Regression of the morning of 2026-12-15: a bus the feed sent with no line ran the 604 and the
 * engine let go of its inferred line at 07:02, so the 604 opened with no bus for the rest of the
 * trip. By day the inferred line is now held through short detours, carried to the next trip and
 * kept when a re-anchor undoes a false forward jump along the looping shape. Real positions, real
 * network and timetable.
 */
import { describe, expect, it } from 'vitest';
import networkRaw from '../../public/data/network.json?raw';
import schedulesRaw from '../../public/data/schedules.json?raw';
import fixturaRaw from '../../fixtures/live/2026-12-15-604/onibus-sem-linha.json?raw';
import type { VehicleFix } from '../core/types';
import { decodeNetwork, decodeSchedules } from '../data/codec';
import type { EncodedNetwork, EncodedSchedules } from '../data/codec';
import { createEngine, pacePriorFromSchedules } from './index';
import type { InferParams } from './infer';

const net = decodeNetwork(JSON.parse(networkRaw) as EncodedNetwork);
const schedules = decodeSchedules(JSON.parse(schedulesRaw) as EncodedSchedules);
const { linhas } = JSON.parse(fixturaRaw) as {
  linhas: [at: number, t: number, lat: number, lng: number, bearing: number | null, line: null][];
};

const cuiaba = (s: number) => new Date((s - 4 * 3600) * 1000).toISOString().slice(11, 16);

/** Minutes between 06:57 and 07:10 at which the bus is not shown on the 604. */
function minutesWithout604(params?: Partial<InferParams>) {
  {
    const engine = createEngine(net, { pacePrior: pacePriorFromSchedules(net, schedules, 'util') });
    engine.setTimetable(schedules);
    if (params) engine.setInferParams(params);
    const shown: string[] = [];
    for (const [at, t, lat, lng, bearing] of linhas) {
      const fix: VehicleFix = {
        id: '144866',
        prefixo: '144866',
        lat,
        lng,
        headingDeg: bearing,
        speedKmh: null,
        transmittedAt: t * 1000,
        receivedAt: t * 1000,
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
      engine.ingest([fix]);
      const clock = cuiaba(at);
      if (clock < '06:57' || clock > '07:10') continue;
      const tid = engine.view('144866', at * 1000)?.inferredTrajetoId;
      const numero = tid ? net.lineById.get(net.trajetoById.get(tid)!.lineId)?.numero : null;
      if (numero !== '604') shown.push(`${clock}:${numero ?? '-'}`);
    }
    return shown;
  }
}

describe('line held by day for a bus with no reported line', () => {
  it('a bus with no line that follows the 604 keeps "linha provável" from 06:57 to 07:10, as the 604 morning of 15/12', () => {
    expect(minutesWithout604()).toEqual([]);
  });

  it("with the collector's stricter margin, the timetable does not hide a bus that followed 1.5 km of the 604", () => {
    expect(minutesWithout604({ acceptMargin: 20 })).not.toEqual([]);
    expect(minutesWithout604({ acceptMargin: 20, ttSpareFollowedM: 1500 })).toEqual([]);
  });
});
