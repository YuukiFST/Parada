/**
 * In-memory search over decoded places: accent- and case-insensitive, token-prefix, typo-tolerant.
 * Pure and synchronous; src/plan/places.ts loads the files and wraps it.
 *
 * Index: a dictionary of distinct name tokens, each with a posting list of the places that hold it.
 * A query token is compared once against every dictionary token (exact, prefix, then bounded
 * Damerau–Levenshtein), so the cost per keystroke grows with the dictionary, not the places.
 */
import { haversineM, normalizeText } from '../core/geo';
import type { Place, PlaceKind, PlaceRecord } from './places-codec';

const FIELD_NAME = 0;
const FIELD_ALT = 1;
const FIELD_KIND = 2;
/** An alternative name counts almost as the name (same quality step); a kind word much less. */
const FIELD_WEIGHT = [1, 0.97, 0.6] as const;

/** Words dropped from queries and from acronyms (still indexed, so "Rua da Paz" finds "da"). */
const STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'na', 'no', 'em']);

/** Query-side equivalents, both directions: numbers, and pt-BR abbreviations OSM spells out. */
const SYNONYM_PAIRS: [string, string][] = [
  ['1', 'um'],
  ['1', 'primeiro'],
  ['2', 'dois'],
  ['2', 'segundo'],
  ['3', 'tres'],
  ['4', 'quatro'],
  ['5', 'cinco'],
  ['6', 'seis'],
  ['7', 'sete'],
  ['8', 'oito'],
  ['9', 'nove'],
  ['10', 'dez'],
  ['av', 'avenida'],
  ['r', 'rua'],
  ['dr', 'doutor'],
  ['dra', 'doutora'],
  ['pca', 'praca'],
  ['sta', 'santa'],
  ['sto', 'santo'],
  ['sra', 'senhora'],
  ['n', 'nossa'],
  ['prof', 'professor'],
  ['gov', 'governador'],
  ['pres', 'presidente'],
  ['cel', 'coronel'],
  ['mal', 'marechal'],
  ['gal', 'general'],
  ['eng', 'engenheiro'],
  ['hosp', 'hospital'],
  ['univ', 'universidade'],
  ['vg', 'varzea'],
  ['shoping', 'shopping'],
];
const SYNONYMS = new Map<string, string[]>();
for (const [a, b] of SYNONYM_PAIRS) {
  SYNONYMS.set(a, [...(SYNONYMS.get(a) ?? []), b]);
  SYNONYMS.set(b, [...(SYNONYMS.get(b) ?? []), a]);
}

/** Extra searchable words for kinds whose places share one plain word riders type. */
const KIND_WORDS: Partial<Record<PlaceKind, string[]>> = {
  shopping: ['shopping'],
  mercado: ['mercado', 'supermercado'],
  parque: ['parque'],
  praca: ['praca'],
  igreja: ['igreja'],
  hotel: ['hotel'],
  banco: ['banco'],
  bairro: ['bairro'],
  terminal: ['terminal'],
  farmacia: ['farmacia', 'drogaria'],
};

export function tokenize(s: string): string[] {
  return splitTokens(normalizeText(s));
}

function splitTokens(normalized: string): string[] {
  return normalized.split(/[^a-z0-9]+/).filter(Boolean);
}

/** Separator for normalising every name in one pass (survives normalizeText, never in a name). */
const SEP = '\u0001';

export interface PlaceIndex {
  places: PlaceRecord[];
  /** Distinct tokens; index = token id. */
  tokens: string[];
  /** Token ids by first character: a query token is compared only with its own bucket. */
  byFirst: Map<string, Int32Array>;
  /** Per token id: posting = placeIndex << 3 | field << 1 | isFirstNameToken. */
  postings: Int32Array[];
  /** Fewest significant tokens among the name and the alternative names, for coverage. */
  nameLen: Uint8Array;
  /** Scratch buffers reused across searches (one search at a time). */
  scratch: { best: Float32Array; sum: Float32Array; hits: Uint8Array; first: Uint8Array };
}

export function buildPlaceIndex(places: PlaceRecord[]): PlaceIndex {
  const tokenIds = new Map<string, number>();
  const lists: number[][] = [];
  const nameLen = new Uint8Array(places.length);
  const add = (tok: string, place: number, field: number, first: boolean) => {
    let id = tokenIds.get(tok);
    if (id === undefined) {
      id = lists.length;
      tokenIds.set(tok, id);
      lists.push([]);
    }
    lists[id]!.push((place << 3) | (field << 1) | (first ? 1 : 0));
  };
  // One normalisation pass over all names: far cheaper than one NFD call per string.
  const flat: string[] = [];
  for (const p of places) flat.push(p.name, ...p.alts);
  const normalized = normalizeText(flat.join(SEP)).split(SEP);
  let cursor = 0;
  const seen = new Set<string>();
  places.forEach((p, k) => {
    seen.clear();
    const nameToks = splitTokens(normalized[cursor++] ?? '');
    let len = significantCount(nameToks);
    nameToks.forEach((t, j) => {
      if (seen.has(t)) return;
      seen.add(t);
      add(t, k, FIELD_NAME, j === 0);
    });
    const altNames = p.alts.map(() => splitTokens(normalized[cursor++] ?? ''));
    const acronym = acronymOf(nameToks);
    if (acronym) altNames.push([acronym]);
    for (const toks of altNames) {
      len = Math.min(len, significantCount(toks));
      toks.forEach((t, j) => {
        if (seen.has(t)) return;
        seen.add(t);
        add(t, k, FIELD_ALT, j === 0);
      });
    }
    nameLen[k] = Math.max(1, Math.min(255, len));
    for (const t of KIND_WORDS[p.kind] ?? []) {
      if (seen.has(t)) continue;
      seen.add(t);
      add(t, k, FIELD_KIND, false);
    }
  });
  const n = places.length;
  const tokens = [...tokenIds.keys()];
  const groups = new Map<string, number[]>();
  tokens.forEach((t, id) => {
    const g = groups.get(t[0]!);
    if (g) g.push(id);
    else groups.set(t[0]!, [id]);
  });
  return {
    places,
    tokens,
    byFirst: new Map([...groups].map(([c, ids]) => [c, Int32Array.from(ids)])),
    postings: lists.map((l) => Int32Array.from(l)),
    nameLen,
    scratch: {
      best: new Float32Array(n),
      sum: new Float32Array(n),
      hits: new Uint8Array(n),
      first: new Uint8Array(n),
    },
  };
}

function significantCount(tokens: string[]): number {
  let n = 0;
  for (const t of tokens) if (!STOPWORDS.has(t)) n++;
  return n || tokens.length;
}

/** Initials of the significant words when there are at least three: "Hospital Geral Universitário" → "hgu". */
function acronymOf(tokens: string[]): string | null {
  const words = tokens.filter((t) => !STOPWORDS.has(t) && /^[a-z]/.test(t));
  if (words.length < 3) return null;
  return words.map((w) => w[0]).join('');
}

const MAX_TOKEN = 48;
let rowA = new Int32Array(MAX_TOKEN + 1);
let rowB = new Int32Array(MAX_TOKEN + 1);
let rowC = new Int32Array(MAX_TOKEN + 1);

/**
 * Optimal-string-alignment distance between a and the first lb characters of b, or k + 1 as soon
 * as it must exceed k. Reuses module buffers: no allocation per call.
 */
export function boundedEditDistance(a: string, b: string, k: number, lb = b.length): number {
  const la = a.length;
  if (Math.abs(la - lb) > k) return k + 1;
  if (la > MAX_TOKEN || lb > MAX_TOKEN) return a === b.slice(0, lb) ? 0 : k + 1;
  let prev2 = rowA;
  let prev = rowB;
  let cur = rowC;
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (ca === cb ? 0 : 1));
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb)
        v = Math.min(v, prev2[j - 2]! + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > k) return k + 1;
    const t = prev2;
    prev2 = prev;
    prev = cur;
    cur = t;
  }
  rowA = prev2;
  rowB = prev;
  rowC = cur;
  return prev[lb]!;
}

/** Typos allowed for a query token of this length. */
function typoBudget(len: number): number {
  return len >= 8 ? 2 : len >= 4 ? 1 : 0;
}

/** How well query token q matches dictionary token t, 0 when it does not. */
export function tokenScore(q: string, t: string, isLast: boolean): number {
  if (q === t) return 1;
  if (t.startsWith(q)) return isLast ? 0.9 : 0.75;
  const k = typoBudget(q.length);
  if (k === 0) return 0;
  const d = boundedEditDistance(q, t, k);
  if (d <= k) return d === 1 ? 0.7 : 0.6;
  // Typo inside a word still being typed: "hospt" → "hospital".
  if (isLast && t.length > q.length && boundedEditDistance(q, t, 1, q.length) <= 1) return 0.55;
  return 0;
}

export interface PlaceMatch {
  place: PlaceRecord;
  /** 0..~1.2: mean token match, plus bonuses for a name that starts with the query and is covered by it. */
  quality: number;
}

/** Per-query-token matches against the dictionary: [tokenId, score][]. Cached by token text. */
function matchToken(
  index: PlaceIndex,
  q: string,
  isLast: boolean,
  cache: Map<string, [number, number][]>,
): [number, number][] {
  const key = `${isLast ? 1 : 0}${q}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const variants = [q, ...(SYNONYMS.get(q) ?? [])];
  const scores = new Map<number, number>();
  const { tokens } = index;
  // Exact, prefix and typo matches all share the first character (typos in the first letter are
  // rare and would cost a scan of the whole dictionary); a swapped first pair is the one exception.
  for (const v of variants) {
    const last = isLast && v === q;
    const firsts = v.length >= 4 && v[1] !== v[0] ? [v[0]!, v[1]!] : [v[0]!];
    for (const c of firsts) {
      const ids = index.byFirst.get(c);
      if (!ids) continue;
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i]!;
        const s = tokenScore(v, tokens[id]!, last);
        if (s > (scores.get(id) ?? 0)) scores.set(id, s);
      }
    }
  }
  const out = [...scores];
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
}

const tokenCaches = new WeakMap<PlaceIndex, Map<string, [number, number][]>>();

/** Width of a quality step: within one step, importance decides. */
const QUALITY_STEP = 0.1;

/**
 * An alternative name's small discount (FIELD_WEIGHT) breaks ties inside a step but must not drop
 * the place a whole step: "Rodoviária de Cuiabá" (alt of the main terminal) ranks with "Rodoviária
 * Coxipó", and importance then puts the main terminal first.
 */
const ALT_SLACK = 1 - FIELD_WEIGHT[FIELD_ALT];

const step = (q: number) => Math.floor((q + ALT_SLACK) / QUALITY_STEP + 1e-9);

/** Ranking: match quality in steps of QUALITY_STEP, then importance, then exact quality, then shorter name. */
export function byRank(a: PlaceMatch, b: PlaceMatch): number {
  return (
    step(b.quality) - step(a.quality) ||
    b.place.importance - a.place.importance ||
    b.quality - a.quality ||
    a.place.name.length - b.place.name.length
  );
}

/** Search an index, best first (see byRank). */
export function searchIndex(index: PlaceIndex, query: string, limit = 8): PlaceMatch[] {
  let qTokens = tokenize(query);
  const significant = qTokens.filter((t) => !STOPWORDS.has(t));
  if (significant.length) qTokens = significant;
  // One letter matches a third of the dictionary and tells nothing yet.
  if (qTokens.join('').length < 2) return [];
  let cache = tokenCaches.get(index);
  if (!cache) tokenCaches.set(index, (cache = new Map()));
  const { best, sum, hits, first } = index.scratch;
  const touched: number[] = [];
  const m = qTokens.length;
  for (let j = 0; j < m; j++) {
    const matches = matchToken(index, qTokens[j]!, j === m - 1, cache);
    const local: number[] = [];
    for (const [tid, s] of matches) {
      const posting = index.postings[tid]!;
      for (let i = 0; i < posting.length; i++) {
        const p = posting[i]!;
        const place = p >> 3;
        const v = s * FIELD_WEIGHT[(p >> 1) & 3]!;
        if (best[place] === 0) local.push(place);
        if (v > best[place]!) best[place] = v;
        if (j === 0 && (p & 1) === 1 && s >= 0.7) first[place] = 1;
      }
    }
    for (const place of local) {
      if (hits[place] === 0) touched.push(place);
      sum[place]! += best[place]!;
      hits[place]!++;
      best[place] = 0;
    }
  }
  // Every query token must match; with three or more tokens one may miss (at a cost).
  const needed = m >= 3 ? m - 1 : m;
  const results: PlaceMatch[] = [];
  for (const place of touched) {
    const h = hits[place]!;
    if (h >= needed) {
      const nameLen = index.nameLen[place]! || 1;
      const coverage = Math.min(1, h / nameLen);
      const quality = sum[place]! / m + 0.1 * first[place]! + 0.05 * coverage - (h < m ? 0.25 : 0);
      results.push({ place: index.places[place]!, quality });
    }
    sum[place] = 0;
    hits[place] = 0;
    first[place] = 0;
  }
  results.sort(byRank);
  return results.slice(0, limit);
}

export interface NearPlace extends Place {
  distanceM: number;
}

/** Radius per kind group for naming a point: a landmark must be close, a bairro may be far. */
const NEAR_RADIUS_M = { poi: 60, rua: 100, bairro: 2000 } as const;

/**
 * The best name for a point chosen on the map: the nearest landmark within 60 m, else the nearest
 * street within 100 m, else the nearest bairro centre within 2 km, else null.
 */
export function nearestIn(index: PlaceIndex, lat: number, lng: number): NearPlace | null {
  const best = { poi: null, rua: null, bairro: null } as Record<
    keyof typeof NEAR_RADIUS_M,
    { p: PlaceRecord; d: number } | null
  >;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  for (const p of index.places) {
    const group =
      p.kind === 'rua'
        ? 'rua'
        : p.kind === 'bairro'
          ? 'bairro'
          : p.kind === 'cidade'
            ? null
            : 'poi';
    if (!group) continue;
    // Cheap box reject before the haversine.
    const r = NEAR_RADIUS_M[group];
    if (Math.abs(p.lat - lat) * 111_195 > r || Math.abs(p.lng - lng) * 111_195 * cosLat > r)
      continue;
    const d = haversineM(lat, lng, p.lat, p.lng);
    if (d > r) continue;
    const cur = best[group];
    if (!cur || d < cur.d || (d === cur.d && p.importance > cur.p.importance))
      best[group] = { p, d };
  }
  const pick = best.poi ?? best.rua ?? best.bairro;
  if (!pick) return null;
  const { p, d } = pick;
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    detail: p.detail,
    lat: p.lat,
    lng: p.lng,
    distanceM: Math.round(d),
  };
}

/** Strip search-only fields. */
export function toPlace(p: PlaceRecord): Place {
  return { id: p.id, name: p.name, kind: p.kind, detail: p.detail, lat: p.lat, lng: p.lng };
}
