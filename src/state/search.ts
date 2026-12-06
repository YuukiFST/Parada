import { normalizeText } from '../core/geo';
import type { Line, Stop } from '../core/types';

export type PlaceResult =
  { kind: 'line'; line: Line; score: number } | { kind: 'stop'; stop: Stop; score: number };
/** A bus found by its fleet number ("Carro 4125"): the keyboard path to buses with no line. */
export interface VehicleResult {
  kind: 'vehicle';
  id: string;
  prefixo: string;
  score: number;
}
export type SearchResult = PlaceResult | VehicleResult;
/** What vehicle search needs from a tracked bus (`VehicleView.fix`). */
export interface VehicleRef {
  id: string;
  prefixo: string;
}

interface LineEntry {
  line: Line;
  num: string;
  numBare: string; // without leading zeros
  text: string; // "num name"
  words: string[];
}
interface StopEntry {
  stop: Stop;
  text: string;
  words: string[];
}
export interface SearchIndex {
  lines: LineEntry[];
  stops: StopEntry[];
}

export const SEARCH_LIMIT = 30;

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const stripZeros = (s: string) => s.replace(/^0+(?=\d)/, '');

/** Pre-normalises names once so each keystroke only does string scans. */
export function buildSearchIndex(lines: readonly Line[], stops: readonly Stop[]): SearchIndex {
  const ls = lines
    .map((line) => {
      const num = normalizeText(line.numero);
      const text = `${num} ${normalizeText(line.nome)}`;
      return { line, num, numBare: stripZeros(num), text, words: text.split(' ') };
    })
    .sort((a, b) => collator.compare(a.line.numero, b.line.numero));
  const ss = stops
    .map((stop) => {
      const text = normalizeText(stop.nome);
      return { stop, text, words: text.split(' ') };
    })
    .sort((a, b) => collator.compare(a.stop.nome, b.stop.nome));
  return { lines: ls, stops: ss };
}

/** 0 = every token contained, as a word prefix; 1 = every token contained; -1 = no match. */
function textScore(text: string, words: string[], tokens: string[]): number {
  let prefix = true;
  for (const t of tokens) {
    if (!text.includes(t)) return -1;
    if (prefix && !words.some((w) => w.startsWith(t))) prefix = false;
  }
  return prefix ? 0 : 1;
}

/** Digits of a fleet-number query: "4125", "carro 4125" and "Carro 4125" all give "4125". */
function fleetQuery(q: string): string | null {
  const m = /^(?:carro\s*)?(\d{2,})$/.exec(q);
  return m ? m[1]! : null;
}

/**
 * Accent- and case-insensitive search. Ranking:
 * line number exact (0) > number prefix (1) > number contains (2) > fleet number exact (3) >
 * line name word-prefix (10) > stop name word-prefix (11) > line contains (12) > stop contains (13) >
 * fleet number prefix (14).
 * Ties keep numeric line order / alphabetical stop order / fleet-number order.
 * Buses are searched only when `vehicles` is given (the fleet tracked now); fleet numbers need at
 * least two digits so a one-digit query lists lines, not half the fleet.
 */
export function search(index: SearchIndex, query: string, limit?: number): PlaceResult[];
export function search(
  index: SearchIndex,
  query: string,
  limit: number | undefined,
  vehicles: readonly VehicleRef[],
): SearchResult[];
export function search(
  index: SearchIndex,
  query: string,
  limit = SEARCH_LIMIT,
  vehicles?: readonly VehicleRef[],
): SearchResult[] {
  const q = normalizeText(query);
  if (!q) return [];
  const qBare = stripZeros(q);
  const tokens = q.split(' ');
  const out: SearchResult[] = [];

  for (const e of index.lines) {
    let score: number;
    if (e.num === q || e.numBare === qBare) score = 0;
    else if (e.num.startsWith(q) || e.numBare.startsWith(qBare)) score = 1;
    else if (e.num.includes(q)) score = 2;
    else {
      const s = textScore(e.text, e.words, tokens);
      if (s < 0) continue;
      score = s === 0 ? 10 : 12;
    }
    out.push({ kind: 'line', line: e.line, score });
  }
  for (const e of index.stops) {
    const s = textScore(e.text, e.words, tokens);
    if (s < 0) continue;
    out.push({ kind: 'stop', stop: e.stop, score: s === 0 ? 11 : 13 });
  }
  const fleet = vehicles ? fleetQuery(q) : null;
  if (vehicles && fleet) {
    const hits: VehicleResult[] = [];
    for (const v of vehicles) {
      const p = stripZeros(normalizeText(v.prefixo));
      if (p === stripZeros(fleet))
        hits.push({ kind: 'vehicle', id: v.id, prefixo: v.prefixo, score: 3 });
      else if (p.startsWith(stripZeros(fleet)))
        hits.push({ kind: 'vehicle', id: v.id, prefixo: v.prefixo, score: 14 });
    }
    hits.sort((a, b) => collator.compare(a.prefixo, b.prefixo));
    out.push(...hits);
  }
  // Array.prototype.sort is stable, so pre-sorted order breaks ties.
  out.sort((a, b) => a.score - b.score);
  return out.length > limit ? out.slice(0, limit) : out;
}
