/**
 * Regression of "line views read as empty while the bus is running" (2026-12-10): a bus the feed
 * sends without a line, following the line it reported earlier the same day, belongs to that
 * line's view as provável. Real network; fixes and memory row of bus 2167 (line 319) from
 * fixtures/live/2026-12-10-dia, with its reported line left out.
 */
import { describe, expect, it } from 'vitest';
import networkRaw from '../../public/data/network.json?raw';
import type { VehicleFix } from '../core/types';
import { decodeNetwork } from '../data/codec';
import type { EncodedNetwork } from '../data/codec';
import { createEngine } from './index';

const net = decodeNetwork(JSON.parse(networkRaw) as EncodedNetwork);

/** [fix time (epoch s), lat, lon, bearing, km/h], from 07:01 in Cuiabá. */
const FIXES = [
  [1796900475, -15.59194, -56.068729, 209, null],
  [1796900504, -15.59213, -56.069191, 202, 11],
  [1796900535, -15.59224, -56.069439, 204, 2],
  [1796900565, -15.59275, -56.070709, 196, 16], // 200 m from the first fix reached here
] as const;
const MEMORY_AT_S = 1796900428;

/** Line number and direction of the bus's inferred trajeto after each fix. */
function linesShown(
  minutesAgo: number,
  metresSeenByCollector?: number,
  [routeId, patternKey]: [string, string | null] = ['40738', 'pzb'],
  way: string | null = 'ida',
): (string | null)[] {
  const engine = createEngine(net, {});
  const row = [
    routeId,
    patternKey,
    minutesAgo,
    ...(metresSeenByCollector ? [metresSeenByCollector, way] : []),
  ];
  engine.importLineMemory(JSON.stringify({ t: MEMORY_AT_S, m: { '144664': row } }));
  return FIXES.map(([ts, lat, lng, headingDeg, speedKmh]) => {
    const fix: VehicleFix = {
      id: '144664',
      prefixo: '2167',
      lat,
      lng,
      headingDeg,
      speedKmh,
      transmittedAt: ts * 1000,
      receivedAt: ts * 1000,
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
    const id = engine.view('144664', ts * 1000)!.inferredTrajetoId;
    const trajeto = id ? net.trajetoById.get(id)! : null;
    return trajeto && `${net.lineById.get(trajeto.lineId)!.numero} ${trajeto.sentido}`;
  });
}

describe('line remembered for a bus the feed sends without one', () => {
  it('appears on that line as provável once it has followed it for 200 m, same service day only', () => {
    expect(linesShown(0)).toEqual([null, null, null, '319 ida']);
    // 600 minutes before 07:00 is the evening before: another service day.
    expect(linesShown(600)).toEqual([null, null, null, null]);
  });

  it('appears at its first fix when the collector already saw it follow the line', () => {
    expect(linesShown(0, 260)[0]).toBe('319 ida');
    expect(linesShown(600, 260)[0]).toBeNull();
  });

  it('waits for the movement when the collector could not tell the direction', () => {
    expect(linesShown(0, 260, ['40738', 'pzb'], null)).toEqual([null, null, null, '319 ida']);
  });

  it('does not jump onto a collector-followed line it is already off when it crosses it', () => {
    // Line 721 is nowhere near the first two fixes and crosses the third.
    expect(linesShown(0, 260, ['40774', null])).toEqual([null, null, null, null]);
  });
});
