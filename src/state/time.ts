/** Wall-clock helpers in the network's timezone (not the device's). Pure. */
import { TIMEZONE } from '../core/config';

const partsFmt = new Map<string, Intl.DateTimeFormat>();
function fmt(timeZone: string): Intl.DateTimeFormat {
  let f = partsFmt.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    partsFmt.set(timeZone, f);
  }
  return f;
}

export interface LocalTime {
  /** YYYYMMDD */
  date: string;
  /** Seconds since local midnight. */
  secOfDay: number;
}

export function localTime(ms: number, timeZone = TIMEZONE): LocalTime {
  const p: Record<string, string> = {};
  for (const x of fmt(timeZone).formatToParts(ms)) p[x.type] = x.value;
  return {
    date: `${p.year}${p.month}${p.day}`,
    secOfDay: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second),
  };
}

/** "07:05" from seconds after midnight; wraps past 24 h. */
export function formatClock(secOfDay: number): string {
  const s = (((Math.round(secOfDay / 60) * 60) % 86400) + 86400) % 86400;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const ymdToUtc = (ymd: string): number =>
  Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8));

const dateFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' });

/** "29/03/2027" from YYYYMMDD. */
export function formatYmd(ymd: string): string {
  return dateFmt.format(ymdToUtc(ymd));
}

/** YYYYMMDD `days` after `ymd` (calendar days; the date carries no time zone). */
export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(ymdToUtc(ymd) + days * 86_400_000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}
