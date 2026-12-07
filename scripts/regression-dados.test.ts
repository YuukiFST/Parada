/**
 * Regression (2026-12-06): the timetable said "~1470 min de viagem" for lines 031 and A14, put 113
 * departures after 28:00, and sent the 711 to "M. Luz", where it does not end.
 */
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { EncodedNetwork, EncodedSchedules } from '../src/data/codec';
import { staticDataProblems } from './guard';
import { cleanTrips, destinationOf, type ApiPattern, type ApiRoute } from './network';

const read = (f: string): unknown =>
  JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'));
const net = read('network') as EncodedNetwork;
const sched = read('schedules') as EncodedSchedules;

it('the committed network and timetable hold no impossible time, line or destination', () => {
  expect(staticDataProblems(net, sched)).toEqual([]);
});

it('a departure published a day late and a terminal wait published as a trip are undone', () => {
  const dep = (depSecs: number, from: string, to: string) => ({
    dir: 0,
    patternId: 1,
    dep: from,
    arr: to,
    depSecs,
  });
  const util = [
    dep(38 * 3600, '14:00', '14:30'),
    dep(6 * 3600, '06:00', '06:07'),
    dep(6 * 3600 + 420, '06:07', '06:37'),
    dep(24 * 3600, '00:00', '00:30'),
  ];
  const fixes = { shifted: 0, layovers: [], durations: [] };
  const out = cleanTrips({ util, sabado: [], domingo: [] }, 6000, false, 'x', fixes);
  expect(out.util).toEqual([
    { depSec: 6 * 3600 + 420, min: 30 },
    { depSec: 14 * 3600, min: 30 },
    { depSec: 24 * 3600, min: 30 },
  ]);
});

it('the destination is where the line ends, not a place it passes', () => {
  const pattern = (last: string) =>
    ({ headsign: 'Ida', stops: [{ id: 'a' }, { id: last }] }) as unknown as ApiPattern;
  const to = (long: string, last = 'z') =>
    destinationOf({ long } as ApiRoute, pattern(last), 0, 'R. X');
  expect(to('PEDRA 90 - ALENCASTRO ( BISPO - M. LUZ )')).toBe('Alencastro');
  expect(to('OSMAR CABRAL - BISPO (RES.ATHENAS/MILENIO)')).toBe('Bispo');
  expect(to('15 DE MAIO / JD.PRIMAVERA)', '204396357')).toBe('Terminal André Maggi');
});
