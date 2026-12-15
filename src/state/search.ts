import { normalizeText } from '../core/geo';
import type { Line, Stop } from '../core/types';

export type PlaceResult =
  { kind: 'line'; line: Line; score: number } | { kind: 'stop'; stop: Stop; score: number };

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

/**
 * Accent- and case-insensitive search. Ranking:
 * line number exact (0) > number prefix (1) > number contains (2) >
 * line name word-prefix (10) > stop name word-prefix (11) > line contains (12) > stop contains (13).
 * Ties keep numeric line order / alphabetical stop order.
 */
export function search(index: SearchIndex, query: string, limit = SEARCH_LIMIT): PlaceResult[] {
  const q = normalizeText(query);
  if (!q) return [];
  const qBare = stripZeros(q);
  const tokens = q.split(' ');
  const out: PlaceResult[] = [];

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
  // Array.prototype.sort is stable, so pre-sorted order breaks ties.
  out.sort((a, b) => a.score - b.score);
  return out.length > limit ? out.slice(0, limit) : out;
}
