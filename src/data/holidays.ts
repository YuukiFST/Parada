/**
 * Holidays in Cuiabá and Várzea Grande. MTU publishes no holiday timetable: its API answers
 * 8 and 25 December and 1 January with the ordinary weekday table (checked on 6 lines, 2026-12-06).
 * On these days the screens say the times may differ instead of presenting them as that day's.
 *
 * Sources:
 * - national and Cuiabá: municipal decree 11.585/2025, as published by the city's press office
 *   (https://www.pontonacurva.com.br/executivo/decreto-fixa-datas-de-feriados-e-pontos-facultativos-para-2026/30610);
 * - Várzea Grande, 15 May: https://www.proximoferiado.net/dias/aniversario-de-varzea-grande
 *   (no official decree found).
 * Optional days off (Carnival, 24 and 31 December) are not holidays and are not here.
 */
export interface Holiday {
  name: string;
  /** Only in this city; null = national. */
  city: 'Cuiabá' | 'Várzea Grande' | null;
}

const FIXED: Record<string, Holiday> = {
  '0101': { name: 'Ano-Novo', city: null },
  '0408': { name: 'aniversário da cidade', city: 'Cuiabá' },
  '0421': { name: 'Tiradentes', city: null },
  '0501': { name: 'Dia do Trabalho', city: null },
  '0515': { name: 'aniversário da cidade', city: 'Várzea Grande' },
  '0907': { name: 'Independência', city: null },
  '1012': { name: 'Nossa Senhora Aparecida', city: null },
  '1102': { name: 'Finados', city: null },
  '1115': { name: 'Proclamação da República', city: null },
  '1120': { name: 'Consciência Negra', city: null },
  '1208': { name: 'Nossa Senhora da Conceição', city: 'Cuiabá' },
  '1225': { name: 'Natal', city: null },
};

/** Easter Sunday (UTC ms), Gregorian computus. */
function easter(y: number): number {
  const a = y % 19;
  const c = Math.floor(y / 100);
  const h = (19 * a + c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 15) % 30;
  const i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - a) / 11));
  const j = (y + Math.floor(y / 4) + i + 2 - c + Math.floor(c / 4)) % 7;
  const l = i - j;
  const month = 3 + Math.floor((l + 40) / 44);
  return Date.UTC(y, month - 1, l + 28 - 31 * Math.floor(month / 4));
}

/** The holiday on a local YYYYMMDD date, or null. */
export function holidayOf(ymd: string): Holiday | null {
  const fixed = FIXED[ymd.slice(4)];
  if (fixed) return fixed;
  const y = +ymd.slice(0, 4);
  const days = (Date.UTC(y, +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) - easter(y)) / 86_400_000;
  if (days === -2) return { name: 'Sexta-feira Santa', city: null };
  if (days === 60) return { name: 'Corpus Christi', city: 'Cuiabá' };
  return null;
}

/** "Feriado em Cuiabá hoje (Nossa Senhora da Conceição): os horários podem ser diferentes." */
export const holidayText = (h: Holiday, day: 'hoje' | 'amanhã' | 'nesse dia'): string =>
  `Feriado${h.city ? ` em ${h.city}` : ''} ${day} (${h.name}): os horários podem ser diferentes.`;
