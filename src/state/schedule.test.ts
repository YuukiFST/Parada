import { describe, expect, it } from 'vitest';
import type { Schedules } from '../data';
import type { Trajeto } from '../core/types';
import { dayTypeOfYmd, nextPlanned } from './schedule';
import { formatClock, localTime } from './time';

const day = (depSecs: number[], dur = 60) => ({ depSecs, durMin: depSecs.map(() => dur) });
const t = { id: 'T', lengthM: 10_000 } as Trajeto;
const sch = {
  byTrajeto: new Map([
    [
      'T',
      { util: day([6 * 3600, 7 * 3600, 23.5 * 3600]), sabado: day([8 * 3600]), domingo: day([]) },
    ],
  ]),
} as unknown as Schedules;

describe('nextPlanned', () => {
  it('uses the day type of the local date (2026-12-07 is a Monday)', () => {
    expect(dayTypeOfYmd('20261207')).toBe('util');
    expect(dayTypeOfYmd('20261205')).toBe('sabado');
    expect(dayTypeOfYmd('20261206')).toBe('domingo');
    const next = nextPlanned(sch, t, 0, '20261207', 6.5 * 3600, 5);
    expect(next.map((n) => formatClock(n.secOfDay))).toEqual(['07:00', '23:30']);
  });
  it('interpolates the time at a stop by distance along the trajeto', () => {
    const [n] = nextPlanned(sch, t, 5_000, '20261207', 6 * 3600, 1);
    expect(formatClock(n!.secOfDay)).toBe('06:30');
  });
  it("includes yesterday's trips still running after midnight", () => {
    // Tuesday 00:10, Monday's 23:30 trip reaches the end of the line at 00:30.
    const [n] = nextPlanned(sch, t, 10_000, '20261208', 600, 1);
    expect(n!.secOfDay).toBe(1800);
  });
});

describe('localTime', () => {
  it('reads the wall clock in America/Cuiaba (UTC-4), not the device zone', () => {
    // 2026-12-05T03:30:00Z = 2026-12-04 23:30 in Cuiabá.
    expect(localTime(Date.UTC(2026, 11, 5, 3, 30), 'America/Cuiaba')).toEqual({
      date: '20261204',
      secOfDay: 23.5 * 3600,
    });
  });
});
