/** Display formatting helpers (pt-BR). Pure. */
import type { EtaRange } from './etaRange';

/** Non-breaking space: a number never wraps away from its unit. */
export const NBSP = ' ';

const plural = new Intl.PluralRules('pt-BR');
const km = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

/** "1 minuto", "5 minutos": the form chosen by the pt-BR plural rules. */
const count = (n: number, one: string, other: string): string =>
  `${n}${NBSP}${plural.select(n) === 'one' ? one : other}`;

export interface EtaText {
  /** Large numeral or word, e.g. "5", "agora", "1h05". */
  value: string;
  /** Unit shown next to the value, empty when the value is self-describing. */
  unit: string;
  /** Full sentence for screen readers. */
  label: string;
}

/** Minutes are floored: 0-59 s reads "agora", 60-119 s reads "1 min". */
export function formatEta(sec: number): EtaText {
  if (!Number.isFinite(sec)) return { value: '—', unit: '', label: 'sem previsão' };
  if (sec < 60) return { value: 'agora', unit: '', label: 'chegando agora' };
  const min = Math.floor(sec / 60);
  if (min < 60) {
    return { value: String(min), unit: 'min', label: `em ${count(min, 'minuto', 'minutos')}` };
  }
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hours = count(h, 'hora', 'horas');
  return {
    value: `${h}h${String(m).padStart(2, '0')}`,
    unit: '',
    label: m === 0 ? `em ${hours}` : `em ${hours} e ${count(m, 'minuto', 'minutos')}`,
  };
}

/** "6 a 9 min"; "até 4 min" when the bus may already be arriving. Always in minutes. */
export function formatEtaRange({ lowMin, highMin }: EtaRange): EtaText {
  const value = lowMin > 0 ? `${lowMin} a ${highMin}` : `até ${highMin}`;
  return { value, unit: 'min', label: `em ${value.replace(/ /g, NBSP)}${NBSP}minutos` };
}

/** Age of a GPS fix: "agora", "12 s", "3 min", "2 h" (number and unit never split). */
export function formatAge(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  if (sec < 5) return 'agora';
  if (sec < 60) return `${Math.floor(sec)}${NBSP}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}${NBSP}min`;
  return `${Math.floor(sec / 3600)}${NBSP}h`;
}

/** "350 m", "1,2 km". */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m) || m < 0) return '—';
  if (m < 1000) return `${int.format(Math.max(10, Math.round(m / 10) * 10))}${NBSP}m`;
  return `${km.format(m / 1000)}${NBSP}km`;
}

/** "23 a bordo" or null when the operator does not report it. */
export function formatPassengers(p: number | null): string | null {
  if (p === null || !Number.isFinite(p) || p < 0) return null;
  return `${int.format(Math.round(p))}${NBSP}a bordo`;
}

export const CONFIDENCE_LABEL = {
  alta: 'Previsão confiável',
  media: 'Previsão aproximada',
  baixa: 'Previsão incerta',
} as const;

/** "agora" / "há 45 s" / "há 3 min" for the age of a GPS fix. */
export const ageAgo = (sec: number): string => (sec < 5 ? 'agora' : `há${NBSP}${formatAge(sec)}`);

/** "32 km/h" or null when the bus does not report speed. */
export function formatSpeed(kmh: number | null): string | null {
  if (kmh === null || !Number.isFinite(kmh) || kmh < 0) return null;
  return `${int.format(Math.round(kmh))}${NBSP}km/h`;
}

/** "~48 min de viagem" for a planned trip duration. */
export const formatTripMin = (min: number): string => `~${min}${NBSP}min de viagem`;

/** "6 ônibus", "1 ônibus" (the noun is invariable; the number stays with it). */
export const formatBusCount = (n: number): string => `${n}${NBSP}ônibus`;
