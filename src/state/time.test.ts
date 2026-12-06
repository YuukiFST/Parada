import { describe, expect, it } from 'vitest';
import { addDaysYmd, formatClock, formatYmd } from './time';

describe('formatClock matches Intl pt-BR (conflict/intl-format)', () => {
  const intl = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  });
  it('agrees with Intl for every minute of the day', () => {
    for (let s = 0; s < 86_400; s += 60) expect(formatClock(s)).toBe(intl.format(s * 1000));
  });
  it('wraps past midnight and before it', () => {
    expect(formatClock(86_400 + 5 * 60)).toBe('00:05');
    expect(formatClock(-60)).toBe('23:59');
  });
});

describe('formatYmd / addDaysYmd', () => {
  it('formats a YYYYMMDD date the pt-BR way', () => {
    expect(formatYmd('20270329')).toBe('29/03/2027');
  });
  it('steps calendar days across month and year ends', () => {
    expect(addDaysYmd('20261231', 1)).toBe('20270101');
    expect(addDaysYmd('20270301', -1)).toBe('20270228');
  });
});
