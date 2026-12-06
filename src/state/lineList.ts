/**
 * Track 1D (Linhas). What the lines browser lists and how it filters, from data already on the
 * phone: the network, the timetable (`schedules.json`, loaded once per content version) and, for
 * favourite lines only, the buses the feed already polls. No request of its own.
 * docs/design/r4/LACUNAS-PONTOOS.md, 3.c.
 */
import { computed } from '@preact/signals';
import { normalizeText } from '../core/geo';
import type { Line, Network, VehicleView } from '../core/types';
import type { Schedules } from '../data';
import { byLineNumber } from '../ui/LineChips';
import { localNow, network } from './app';
import { dayTypeOfYmd } from './schedule';
import { displayStateOf, vehicleLine } from './vehicles';

interface Entry {
  line: Line;
  /** Number, accent- and case-folded, spaces and punctuation removed ("501." → "501"). */
  num: string;
  /** `num` without leading zeros ("007" → "7"). */
  numBare: string;
  /** Name, folded, words separated by one space. */
  name: string;
  nameWords: string[];
  /** The trajetos' headsigns, folded, joined by " | ". */
  heads: string;
  headWords: string[];
}

export interface LineIndex {
  /** Every line in natural order of its number (004, 040, 9xx, A02). */
  lines: readonly Line[];
  entries: readonly Entry[];
}

/** Letters and digits only: "A 07", "a-07" and "A07" compare equal. */
const compact = (s: string): string => normalizeText(s).replace(/[^a-z0-9]/g, '');
const stripZeros = (s: string): string => s.replace(/^0+(?=\d)/, '');
/** Folded text with punctuation turned into spaces, so "CPA/Centro" has the words "cpa" and "centro". */
const words = (s: string): string =>
  normalizeText(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const indexCache = new WeakMap<Network, LineIndex>();
export function lineIndexOf(net: Network): LineIndex {
  let idx = indexCache.get(net);
  if (idx) return idx;
  const lines = [...net.lines].sort(
    (a, b) => byLineNumber(a.numero, b.numero) || a.id.localeCompare(b.id),
  );
  const entries = lines.map((line): Entry => {
    const num = compact(line.numero);
    const name = words(line.nome);
    const hs: string[] = [];
    for (const id of line.trajetoIds) {
      const h = net.trajetoById.get(id)?.headsign;
      if (h) hs.push(words(h));
    }
    const heads = hs.join(' | ');
    return {
      line,
      num,
      numBare: stripZeros(num),
      name,
      nameWords: name.split(' '),
      heads,
      headWords: heads.split(/ \| | /),
    };
  });
  idx = { lines, entries };
  indexCache.set(net, idx);
  return idx;
}

/** The index of the loaded network (null while it loads). */
export const lineIndex = computed<LineIndex | null>(() => {
  const net = network.value;
  return net ? lineIndexOf(net) : null;
});

/** 0: every token is a word prefix; 1: every token is contained; -1: some token is missing. */
function tokensScore(text: string, ws: readonly string[], tokens: readonly string[]): number {
  let prefix = true;
  for (const t of tokens) {
    if (!text.includes(t)) return -1;
    if (prefix && !ws.some((w) => w.startsWith(t))) prefix = false;
  }
  return prefix ? 0 : 1;
}

export interface LineHit {
  line: Line;
  score: number;
}

/**
 * Lines matching a query, best first. Accents, case, extra spaces and punctuation never matter
 * ("Coxipo", "COXIPÓ", " a 07 "). Ranking:
 *   0 number exact, leading zeros optional ("7" and "007" find 007);
 *   1 number starts with the query ("60" finds 604, 605…);
 *   2 number contains it ("04" finds 404, 604);
 *   10 every word of the query starts a word of the name ("jd gram" finds Jd. Gramado);
 *   11 same, on a destination (headsign) of the line;
 *   12 every word is inside the name or a destination (queries with a letter only).
 * Ties keep the natural number order.
 */
export function filterLines(idx: LineIndex, query: string): LineHit[] {
  const q = words(query);
  if (!q) return [];
  const qc = q.replace(/ /g, '');
  const qBare = stripZeros(qc);
  const tokens = q.split(' ');
  // Digits alone inside a word ("60" in "Rua 1600") are noise: a number query matches names only
  // at a word's start.
  const letters = /[a-z]/.test(q);
  const out: LineHit[] = [];
  for (const e of idx.entries) {
    let score = -1;
    if (qc) {
      if (e.num === qc || e.numBare === qBare) score = 0;
      else if (e.num.startsWith(qc) || e.numBare.startsWith(qBare)) score = 1;
      else if (qc.length > 1 && e.num.includes(qc)) score = 2;
    }
    if (score < 0) {
      const n = tokensScore(e.name, e.nameWords, tokens);
      const h = tokensScore(e.heads, e.headWords, tokens);
      if (n === 0) score = 10;
      else if (h === 0) score = 11;
      else if (letters && (n === 1 || h === 1)) score = 12;
    }
    if (score >= 0) out.push({ line: e.line, score });
  }
  // Array.prototype.sort is stable: the natural order breaks ties.
  return out.sort((a, b) => a.score - b.score);
}

/** Digits of a fleet-number query ("4125", "carro 4125"); null for anything else. */
export function fleetDigits(query: string): string | null {
  const m = /^(?:carro\s*)?(\d{2,})$/.exec(normalizeText(query));
  return m ? stripZeros(m[1]!) : null;
}

/** Buses whose fleet number starts with the digits, exact first, then in fleet order. */
export function fleetHits(views: readonly VehicleView[], digits: string): VehicleView[] {
  const hits = views.filter((v) => stripZeros(compact(v.fix.prefixo)).startsWith(digits));
  const exact = (v: VehicleView) => (stripZeros(compact(v.fix.prefixo)) === digits ? 0 : 1);
  return hits.sort((a, b) => exact(a) - exact(b) || byLineNumber(a.fix.prefixo, b.fix.prefixo));
}

// ---------------------------------------------------------------- timetable

/** Today's timetable of a line, from its first stops' departures. */
export type DaySpan =
  | { kind: 'none' } // no timetable at all for this line
  | { kind: 'off' } // a timetable, but no departure today
  | { kind: 'span'; first: number; last: number; done: boolean }; // seconds after midnight

/** Minutes after local midnight, on the server-corrected clock: notifies once a minute. */
export const minuteNow = computed(() => Math.floor(localNow.value.secOfDay / 60));
/** Today's date (YYYYMMDD) in the network's timezone. */
export const today = computed(() => localNow.value.date);

/**
 * First and last departure today over every trajeto of the line; `done` once the last one has
 * left. A trip that started yesterday after midnight is not today's span.
 */
export function daySpan(s: Schedules, line: Line, ymd: string, minute: number): DaySpan {
  const dt = dayTypeOfYmd(ymd);
  let any = false;
  let first = Infinity;
  let last = -Infinity;
  for (const id of line.trajetoIds) {
    const rec = s.byTrajeto.get(id);
    if (!rec) continue;
    any = true;
    for (const dep of rec[dt].depSecs) {
      if (dep < first) first = dep;
      if (dep > last) last = dep;
    }
  }
  if (!any) return { kind: 'none' };
  if (first === Infinity) return { kind: 'off' };
  return { kind: 'span', first, last, done: minute * 60 > last };
}

/** "ida e volta", "circular" or "um sentido", from the line's trajetos. */
export function directionsOf(net: Network, line: Line): string {
  let unico = false;
  let ida = false;
  let volta = false;
  for (const id of line.trajetoIds) {
    const s = net.trajetoById.get(id)?.sentido;
    if (s === 'unico') unico = true;
    else if (s === 'ida') ida = true;
    else if (s === 'volta') volta = true;
  }
  if (unico) return 'circular';
  if (ida && volta) return 'ida e volta';
  return line.trajetoIds.length > 1 ? 'ida e volta' : 'um sentido';
}

// ---------------------------------------------------------------- live (favourites only)

export interface LiveCount {
  /** Buses whose feed reported this line, with a current position. */
  live: number;
  /** Buses the engine placed on this line without a reported line ("linha provável"). */
  probable: number;
}

/**
 * Live buses of one line, among the buses the feed already carries (the favourite lines on
 * Linhas). A bus silent past 180 s (`stale`) is not live; an inferred line is counted apart,
 * never as live (owner, 2026-12-05).
 */
export function liveCount(net: Network, views: readonly VehicleView[], lineId: string): LiveCount {
  let live = 0;
  let probable = 0;
  for (const v of views) {
    const l = vehicleLine(net, v);
    if (l.lineId !== lineId || displayStateOf(v) === 'stale') continue;
    if (l.kind === 'inferred') probable++;
    else live++;
  }
  return { live, probable };
}
