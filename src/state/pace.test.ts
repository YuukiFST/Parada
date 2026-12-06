import { describe, expect, it } from 'vitest';
import type { DayType } from '../data';
import { pacePriorFromSchedules } from '../engine';
import { dayTypeAt, dayTypeSwitch, pacePriorFor } from './pace';
import { testNet } from './testNet';

// Cuiabá is UTC−4 all year. 2026-12-05 is a Saturday.
const local = (iso: string) => Date.parse(`${iso}-04:00`);

describe('day type in America/Cuiaba', () => {
  it('switches at local midnight, not UTC midnight', () => {
    expect(dayTypeAt(local('2026-12-04T23:59:59'))).toBe('util'); // Friday, already Saturday in UTC
    expect(dayTypeAt(local('2026-12-05T00:00:00'))).toBe('sabado');
    expect(dayTypeAt(local('2026-12-06T23:59:59'))).toBe('domingo');
    expect(dayTypeAt(local('2026-12-07T00:00:01'))).toBe('util');
  });
  it('dayTypeSwitch applies once per change', () => {
    const applied: DayType[] = [];
    const tick = dayTypeSwitch((d) => applied.push(d));
    tick(local('2026-12-05T23:58:00'));
    tick(local('2026-12-05T23:59:00'));
    tick(local('2026-12-06T00:00:30'));
    tick(local('2026-12-06T12:00:00'));
    tick(local('2026-12-07T00:00:00'));
    expect(applied).toEqual(['sabado', 'domingo', 'util']);
  });
});

describe('pacePriorFor', () => {
  const net = testNet(); // T1 12 km, T2 20 km
  const tripMin = new Map([
    ['T1', { util: 40, sabado: 30 }],
    ['T2', { domingo: 50 }],
  ]);
  it('uses the day type’s median, falling back like the engine', () => {
    const sab = pacePriorFor(net, tripMin, 'sabado');
    expect(sab.get('T1')).toBeCloseTo((30 * 60) / 12_000);
    expect(sab.get('T2')).toBeCloseTo((50 * 60) / 20_000); // no Saturday trips: falls back
    expect(pacePriorFor(net, tripMin, 'util').get('T1')).toBeCloseTo((40 * 60) / 12_000);
  });
  it('matches the prior built from full schedules with the same median', () => {
    const day = (durMin: number[]) => ({ depSecs: durMin.map((_, i) => i * 600), durMin });
    const empty = day([]);
    const full = {
      byTrajeto: new Map([
        ['T1', { util: day([38, 40, 45]), sabado: day([28, 30, 31, 35]), domingo: empty }],
        ['T2', { util: empty, sabado: empty, domingo: day([50]) }],
      ]),
    } as Parameters<typeof pacePriorFromSchedules>[1];
    for (const d of ['util', 'sabado', 'domingo'] as const) {
      // Builder's table: upper median of positive durations (see scripts/network.ts tripMedians).
      const table = new Map([
        ['T1', { util: 40, sabado: 31 }],
        ['T2', { domingo: 50 }],
      ]);
      expect(pacePriorFor(net, table, d)).toEqual(pacePriorFromSchedules(net, full, d));
    }
  });
});
