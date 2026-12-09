/**
 * Build-time network builder: downloads routes, patterns, shapes, stops and schedules from the
 * MTU map API (no CORS, so Node only) and writes compact files to public/data/.
 *
 *   pnpm network            build (uses the raw cache in .cache/network/ when present)
 *   pnpm network --refresh  ignore the raw cache and hit the API again
 *
 * Output format (decoded by src/data/codec.ts, keep both in sync, bump FORMAT_VERSION on change):
 *   network.json   { v, b: builtAt, f: feed, s: { i: ids, n: names, c: coords }, l: lines, t: trajetos }
 *     coords: flat [lng, lat, ...] quantised to 1e-5 degrees, delta-encoded integers.
 *     l: [routeId, short, long]
 *     t: [trajetoId (kept across builds, see idKeeper), lineIndex, sentido (0 ida, 1 volta, 2 unico), headsign, trips,
 *         stopIndexDeltas[], shapeCoords[]]
 *        headsign is the letreiro the bus shows (the feed's key for the trajeto, see patternKey).
 *     d: optional, parallel to t: where the letreiro names the origin instead ("Saída Jd. Gramado"
 *        on the 604 ida, which goes to the Liceu), the destination shown to riders: an offset n to
 *        the row whose letreiro, without "Saída", names it (the opposite trajeto), or the text
 *        itself; 0 = the letreiro is the destination.
 *     m: optional, parallel to t: [utilMin, sabadoMin, domingoMin] median planned trip minutes
 *        (upper median of the day's positive durations, 0 = no departure that day). Feeds the
 *        engine's cold-start pace prior without loading schedules.json.
 *   schedules.json { v, b, f, d: { util|sabado|domingo: 'YYYYMMDD' }, t: { trajetoId: [
 *         utilDepDeltas[], utilDurMin[], sabadoDepDeltas[], sabadoDurMin[], domingoDepDeltas[], domingoDurMin[] ] } }
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { haversineM } from '../src/core/geo.ts';
import { titleCase } from '../src/core/text.ts';
import {
  SAIDA_RE,
  destinationFromLetreiro,
  type EncodedNetwork,
  type EncodedSchedules,
} from '../src/data/codec.ts';
import { MAX_DEP_S, MAX_TRIP_KMH, MAX_TRIP_MIN, staticDataProblems } from './guard.ts';

export { titleCase };

export const FORMAT_VERSION = 1;
export const QUANT = 1e5;

// ---------------------------------------------------------------------------------------------
// API shapes
// ---------------------------------------------------------------------------------------------

export interface ApiRouteSummary {
  id: string;
  short: string;
  long: string;
}
export interface ApiStop {
  id: string;
  name: string;
  code?: string | null;
  lat: number;
  lon: number;
}
export interface ApiPattern {
  id: number;
  dir: number;
  headsign: string;
  trips: number;
  stops: ApiStop[];
  shape: [number, number][];
}
export interface ApiRoute extends ApiRouteSummary {
  directions: { dir: number; patterns: ApiPattern[] }[];
}
export interface ApiDeparture {
  dir: number;
  patternId: number;
  dep: string;
  arr: string;
  depSecs: number;
}
export interface ApiSchedule {
  date: string;
  departures: ApiDeparture[];
}
export interface ApiStatus {
  gtfs: {
    loadedAt: string;
    routes: number;
    stops: number;
    trips: number;
    feedInfo: { publisher: string; version: string; start: string; end: string };
  };
  now?: { ymd: string; secs: number };
}

// ---------------------------------------------------------------------------------------------
// Text helpers (pure)
// ---------------------------------------------------------------------------------------------

/** "(VIA …)" itinerary notes, with or without inner spaces. */
const VIA_RE = /\s*\(\s*VIA\b[^)]*\)?/gi;
/**
 * Any other parenthesis is an itinerary too ("ALENCASTRO ( BISPO - M. LUZ )" ends at Alencastro,
 * not at M. Luz), closed or cut off; only the city tags "(VG)" and "(CBÁ)" belong to the name.
 */
const ITINERARY_RE = /\s*\((?!\s*(?:VG|CB[AÁ])\s*\))[^)]*\)?/gi;

/** Is this headsign a placeholder that carries no destination? */
export function isGenericHeadsign(h: string | null | undefined): boolean {
  const t = (h ?? '').trim().toLowerCase();
  return t === '' || t === 'ida' || t === 'volta' || t === 'unico' || t === 'único';
}

function splitParts(s: string, re: RegExp): string[] {
  return s
    .split(re)
    .map((p) =>
      p
        .replace(/^[\s.,-]+|[\s,-]+$/g, '')
        .replace(/^\(|\)$/g, (m) => (m === ')' && p.includes('(') ? m : ''))
        .trim(),
    )
    .filter((p) => /\p{L}/u.test(p) && !/^VIA\b/i.test(p));
}

/**
 * Rider-facing destination for a pattern.
 * Keeps the API headsign (title-cased when ALL CAPS) unless it is Ida/Volta/Unico/empty; then
 * splits the route long name on "/" or " x " (or " - " when neither is present), dir 0 → last part,
 * dir 1 → first part, dropping "(VIA …)" text and parts that are only a "VIA …" itinerary.
 * Falls back to the last stop's short name.
 */
export function deriveHeadsign(
  apiHeadsign: string,
  routeLong: string,
  dir: number,
  lastStopShortName: string,
): string {
  if (!isGenericHeadsign(apiHeadsign)) {
    const h = apiHeadsign.trim().replace(/\s+/g, ' ');
    return /\p{Ll}/u.test(h) ? h : titleCase(h);
  }
  const cleaned = routeLong
    .replace(VIA_RE, '')
    .replace(ITINERARY_RE, '')
    .replace(/^REFORÇO SAINDO D[OEA]\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  let parts = splitParts(cleaned, /\s*\/\s*|\s+[xX]\s+/);
  if (parts.length < 2) parts = splitParts(cleaned, /\s+-\s+/);
  if (parts.length >= 2) {
    const pick = dir === 1 ? parts[0]! : parts[parts.length - 1]!;
    const fixed = pick.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
    return /\p{Ll}/u.test(fixed) ? fixed : titleCase(fixed);
  }
  return lastStopShortName;
}

/** Terminal André Maggi; upstream names the stop by its address ("Avenida Castelo Branco 560"). */
export const TERMINAL_STOP = '204396357';

/**
 * Destination of a pattern whose headsign upstream left as Ida/Volta, checked against where the
 * pattern really goes: one that ends at the terminal says so, and a line whose name does not
 * follow the direction rule ("15 DE MAIO / JD.PRIMAVERA" leaves Primavera for the terminal) shows
 * its last stop instead of a part of the name.
 */
export function destinationOf(r: ApiRoute, p: ApiPattern, dir: number, lastName: string): string {
  const derived = deriveHeadsign(p.headsign, r.long, dir, lastName);
  if (!isGenericHeadsign(p.headsign)) return derived;
  const saysTerminal = (h: string) => /\bterminal\b/i.test(h);
  if (p.stops.at(-1)!.id === TERMINAL_STOP)
    return saysTerminal(derived) ? derived : 'Terminal André Maggi';
  if (p.stops[0]!.id === TERMINAL_STOP) {
    const back = deriveHeadsign('', r.long, 1 - dir, 'Terminal');
    if (saysTerminal(derived) || !saysTerminal(back)) return lastName;
  }
  return derived;
}

// --- letreiro that names the origin -------------------------------------------------------------

/** What `letreiroDestinations` needs of one trajeto. */
export interface LetreiroTrajeto {
  lineId: string;
  sentido: 'ida' | 'volta' | 'unico';
  /** The text the bus shows (upstream headsign, title-cased), or the derived one when generic. */
  letreiro: string;
  /** Upstream left the headsign as Ida/Volta: `letreiro` was derived, already a destination. */
  generic: boolean;
  /** First and last stop, with their full names ("MT-400 · Posto de Saúde - Sucuri"). */
  first: Point & { name: string };
  last: Point & { name: string };
  /** Destination when the letreiro names the origin and no opposite trajeto names the end. */
  fallback: string;
}

export interface LetreiroReport {
  /** Lines whose letreiro names where the bus starts ("Saída Jd. Gramado"). */
  origin: string[];
  /** Lines whose letreiro names where the bus ends. */
  end: string[];
  /** Lines with evidence both ways: their letreiro is kept as the destination. */
  mixed: string[];
  /** Lines with no evidence either way: their letreiro is kept as the destination. */
  unknown: string[];
}

/** Two points this close (metres) are the same place: a terminal's bays, a station's stops. */
const SAME_PLACE_M = 300;
/** The other ends of a shared letreiro this far apart show that it names the common end. */
const SPREAD_M = 2000;

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Grouping key of a letreiro: "Estação Bispo" and "Est Bispo", "Terminal CPA1" and "CPA 1" meet. */
function letreiroKey(h: string): string {
  return fold(h)
    .replace(SAIDA_RE, '')
    .replace(/^term(?:inal)?\b\.?\s*(?:d[aeo]\s+)?/, '')
    .replace(/\bestacao\b/g, 'est')
    .replace(/[^a-z0-9]/g, '');
}

/** Words that say what kind of place it is, not which: "Pf. São Francisco", "Ponto Inicial …". */
const PLACE_KIND = new Set(
  'saida pf ponto final inicial p term terminal est estacao de da do das dos'.split(' '),
);
const words = (s: string) =>
  fold(s)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Does the stop's name hold every word of the letreiro's place ("Sucuri" in "Posto … - Sucuri")? */
function namesStop(letreiro: string, stopName: string): boolean {
  const want = words(letreiro).filter((w) => !PLACE_KIND.has(w));
  const have = new Set(words(stopName));
  return want.some((w) => w.length >= 4) && want.every((w) => have.has(w));
}

type Point = { lat: number; lon: number };
const distM = (a: Point, b: Point) => haversineM(a.lat, a.lon, b.lat, b.lon);

/** Largest distance from the medoid of the points to any of them. */
function spreadM(pts: Point[]): number {
  let best = Infinity;
  for (const p of pts) best = Math.min(best, Math.max(0, ...pts.map((x) => distM(p, x))));
  return pts.length ? best : 0;
}

/**
 * Rider-facing destination of each trajeto, parallel to `rows`.
 *
 * The MTU letreiro names the end on some lines ("Terminal André Maggi", "Bispo") and the origin
 * on others: the 604 ida shows "Saída Jd. Gramado" and runs from Jd. Gramado to the Liceu, and
 * every "Term Cpa 3" leaves the CPA 3 terminal for a different place. No line mixes the two.
 *
 * Evidence, per trajeto: a letreiro starting with "Saída" names the origin; a letreiro whose place
 * is in the name of the first stop and not the last ("Sucuri", "MT-400 · Posto de Saúde - Sucuri")
 * names the origin, and the reverse the end; and a letreiro that several trajetos share names the
 * place most of them touch, when their other ends are spread out: their start or their end.
 * A line with origin evidence and none against it shows, on each trajeto, the letreiro of the
 * opposite trajeto that starts where this one ends (`from`), without "Saída". Every other line
 * keeps its letreiro, which then names the end.
 */
export function letreiroDestinations(rows: LetreiroTrajeto[]): {
  destinations: string[];
  /** The row whose letreiro gave the destination, else null. */
  from: (number | null)[];
  report: LetreiroReport;
} {
  const vote: ('origin' | 'end' | null)[] = rows.map((r) => {
    if (r.generic) return null;
    if (SAIDA_RE.test(r.letreiro)) return 'origin';
    const atFirst = namesStop(r.letreiro, r.first.name);
    const atLast = namesStop(r.letreiro, r.last.name);
    return atFirst === atLast ? null : atFirst ? 'origin' : 'end';
  });
  const groups = new Map<string, number[]>();
  rows.forEach((r, i) => {
    if (r.generic || r.sentido === 'unico') return;
    const k = letreiroKey(r.letreiro);
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const near = (p: Point, q: Point) => distM(p, q) <= SAME_PLACE_M;
    // The named place: the start or end point that most members touch.
    let place = rows[members[0]!]!.first;
    let support = 0;
    for (const p of members.flatMap((i) => [rows[i]!.first, rows[i]!.last])) {
      const n = members.filter((i) => near(p, rows[i]!.first) || near(p, rows[i]!.last)).length;
      if (n > support) [place, support] = [p, n];
    }
    const starting = members.filter(
      (i) => near(place, rows[i]!.first) && !near(place, rows[i]!.last),
    );
    const ending = members.filter(
      (i) => near(place, rows[i]!.last) && !near(place, rows[i]!.first),
    );
    if (starting.length >= 2 && spreadM(starting.map((i) => rows[i]!.last)) >= SPREAD_M)
      for (const i of starting) vote[i] ??= 'origin';
    if (ending.length >= 2 && spreadM(ending.map((i) => rows[i]!.first)) >= SPREAD_M)
      for (const i of ending) vote[i] ??= 'end';
  }

  const byLine = new Map<string, number[]>();
  rows.forEach((r, i) => byLine.set(r.lineId, [...(byLine.get(r.lineId) ?? []), i]));
  const report: LetreiroReport = { origin: [], end: [], mixed: [], unknown: [] };
  const destinations = rows.map((r) => r.letreiro);
  const from: (number | null)[] = rows.map(() => null);
  for (const [lineId, idx] of byLine) {
    const votes = new Set(idx.map((i) => vote[i]).filter((v) => v !== null));
    if (votes.size === 2) report.mixed.push(lineId);
    else if (votes.has('end')) report.end.push(lineId);
    else if (!votes.has('origin')) report.unknown.push(lineId);
    else {
      report.origin.push(lineId);
      for (const i of idx) {
        const t = rows[i]!;
        if (t.generic || t.sentido === 'unico') continue;
        const back = t.sentido === 'ida' ? 'volta' : 'ida';
        let best: number | null = null;
        for (const j of idx) {
          const o = rows[j]!;
          if (o.sentido !== back || o.generic || distM(o.first, t.last) > 3 * SAME_PLACE_M)
            continue;
          if (best === null || distM(o.first, t.last) < distM(rows[best]!.first, t.last)) best = j;
        }
        from[i] = best;
        destinations[i] =
          best === null ? t.fallback : destinationFromLetreiro(rows[best]!.letreiro);
      }
    }
  }
  return { destinations, from, report };
}

// --- stop names ---------------------------------------------------------------------------------

/** Street-type prefixes, matched case-insensitively at the start. */
const STREET_TYPES: [RegExp, string][] = [
  [/^(?:avenida|av)\b\.?\s*/i, 'Av. '],
  [/^(?:rua|r)\b\.?\s*/i, 'R. '],
  [/^(?:rodovia|rod)\b\.?\s*/i, 'Rod. '],
  [/^(?:estrada|estr)\b\.?\s*/i, 'Estr. '],
  [/^(?:travessa|tv)\b\.?\s*/i, 'Tv. '],
  [/^(?:alameda|al)\b\.?\s*/i, 'Al. '],
  [/^(?:praça|praca|pça)\b\.?\s*/i, 'Pç. '],
];
/** Whole-word, Unicode-aware, case-insensitive match of any alternative, with an optional dot. */
function word(...alts: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])\\.?`, 'giu');
}
/** Titles inside street names, full or already-abbreviated without the dot. */
const WORD_ABBREV: [RegExp, string][] = [
  [word('Presidente', 'Pres'), 'Pres.'],
  [word('Marechal', 'Mal'), 'Mal.'],
  [word('General', 'Gen'), 'Gen.'],
  [word('Coronel', 'Cel'), 'Cel.'],
  [word('Doutora', 'Dra'), 'Dra.'],
  [word('Doutor', 'Dr'), 'Dr.'],
  [word('Professora', 'Profa'), 'Profa.'],
  [word('Professor', 'Prof'), 'Prof.'],
  [word('Governador', 'Gov'), 'Gov.'],
  [word('Senador', 'Sen'), 'Sen.'],
  [word('Deputado', 'Dep'), 'Dep.'],
  [word('Vereador', 'Ver'), 'Ver.'],
  [word('Comandante', 'Cmte'), 'Cmte.'],
  [word('Tenente', 'Ten'), 'Ten.'],
  [word('Engenheiro'), 'Eng.'],
  [word('Monsenhor'), 'Mons.'],
  [word('Nossa Senhora', 'Nossa Sra'), 'N. Sra.'],
];
/** Municipalities appearing in the feed; everything from the city on is dropped. */
const CITIES = [
  'Várzea Grande',
  'Varzea Grande',
  'Cuiabá',
  'Cuiaba',
  'Santo Antônio do Leverger',
  'Santo Antonio do Leverger',
  'Nossa Senhora do Livramento',
  'Chapada dos Guimarães',
];
const CITY_TAIL_RE = new RegExp(`\\s*\\b(?:${CITIES.join('|')})\\s*$`, 'i');

/**
 * Repair upstream encoding damage:
 *  - UTF-8 read as Latin-1 ("LÃ­bano" → "Líbano"; "InocÃncia" lost its second byte → "Inocência");
 *  - a bad "r " → "R. " substitution ("ArthuR. 12" → "Arthur 12", "EstR. da" → "Estr. da").
 */
export function repairText(s: string): string {
  let out = s.replace(/Ã([\u0080-¿])/g, (_m, c: string) =>
    String.fromCharCode(((0xc3 & 0x1f) << 6) | (c.charCodeAt(0) & 0x3f)),
  );
  out = out.replace(/([a-zà-ú])Ã([a-zà-ú])/g, '$1ê$2');
  out = out.replace(/\bInglaterR\./g, 'Inglaterra');
  out = out.replace(/\bEstR\./g, 'Estr.');
  out = out.replace(/([a-zà-ú])R\.(?=\s|$|,)/g, '$1r');
  return out;
}

/** True when the text has no lower-case run, i.e. it is upstream ALL CAPS. */
function isShouting(s: string): boolean {
  return !/\p{Ll}{2}/u.test(s.replace(/^(?:Av|R|Rod|Tv|Estr)\.\s*/, ''));
}

export function abbreviateStreet(street: string): string {
  let s = street.trim();
  for (const [re, abbr] of STREET_TYPES) {
    if (re.test(s)) {
      s = s.replace(re, abbr);
      break;
    }
  }
  for (const [re, abbr] of WORD_ABBREV) s = s.replace(re, abbr);
  // Particles inside proper names stay lower case ("Antonio De Padua" → "Antonio de Padua").
  s = s.replace(/(?<=\S )(De|Da|Do|Das|Dos|E)(?= \S)/g, (p) => p.toLowerCase());
  return s
    .replace(/\bUnnamed Road\b/i, 'Via sem nome')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ParsedStopName {
  /** Street with abbreviations and number: "Av. Castelo Branco, 560". Null when upstream has no name. */
  short: string | null;
  /** Neighbourhood, when the address carries one in a separable position. */
  bairro: string | null;
}

/**
 * Pure: turn an upstream stop name (a geocoded address, an operator-typed ALL-CAPS street,
 * a landmark, or just the numeric id) into a short rider-facing name. City, state, postcode and
 * country are dropped; a house-number range keeps its first number.
 */
export function parseStopName(raw: string): ParsedStopName {
  let s = repairText(raw).replace(/\s+/g, ' ').trim();
  if (s === '' || /^\d+$/.test(s)) return { short: null, bairro: null };

  // Geocoder tail: "… City - MT 78110-300 Brasil" / "… City - Mato Grosso 78110 Brasil".
  // Only a geocoded address has it; operator-typed names ("Av. BRASIL", "DIÁRIO DE CUIABÁ") keep their words.
  const geocoded =
    /(?:-\s*(?:MT|Mato Grosso)\b|\b\d{5}(?:-\d{3})?)(?:\s+Brasil)?\s*$/.test(s) ||
    /\sBrasil$/.test(s);
  if (geocoded) {
    s = s.replace(/\s+Brasil$/, '');
    s = s.replace(/[\s,]*\b\d{5}(?:-\d{3})?$/, '');
    s = s.replace(/\s*[-,]?\s*\b(?:Mato Grosso|MT)$/, '');
  }
  if (geocoded || !isShouting(s)) s = s.replace(CITY_TAIL_RE, '');
  s = s.replace(/[\s,-]+$/, '');
  // "6920 - Vinte e Um …", "5536 - Marechal Deodoro - Consil": a leading code before " - ".
  s = s.replace(/^\d+\s+-\s+/, '');
  if (s === '') return { short: null, bairro: null };

  let bairro: string | null = null;
  let head = s;
  const dash = s.indexOf(' - ');
  if (geocoded && dash > 0) {
    head = s.slice(0, dash);
    bairro = s.slice(dash + 3).trim() || null;
  }
  head = head.replace(/\s+S\/N\b/i, '');
  // A number inside parentheses is not the house number ("R. Cinco (Res 15 de Maio) 20").
  head = head.replace(/\s*\([^()]*\d[^()]*\)/g, '');
  const shouting = isShouting(head);
  if (shouting) head = titleCase(head);
  head = abbreviateStreet(head);
  const typed = /^(?:Av|R|Rod|Estr|Tv|Al|Pç)\. /.exec(head);
  const prefix = typed ? typed[0] : '';
  const rest = head.slice(prefix.length);

  // House number: the first numeric token after the name's first word ("13 de Junho 2345" →
  // name "13 de Junho", number 2345). "N 1334" / "Nº 12" markers and "137-141" ranges handled.
  // Operator-typed landmarks ("ARENA PANTANAL 1") have no number: the digit is a duplicate tag.
  let number: string | null = null;
  let name = rest;
  const road = /^(?:BR|MT)-?\s?\d{3}\b/i.test(rest);
  const marked = /\sN[º°o]?\.?\s*\d/.test(rest);
  if (typed || road || marked || !shouting) {
    const m =
      /^(\S+(?:\s+\S+)*?)\s+(?:N[º°o]?\.?\s+|Nº\s*)?(\d+[A-Za-z]?)(?:-\d+[A-Za-z]?)?(?=\s|$)(?:\s+(.+))?$/.exec(
        rest,
      );
    if (m && !/^(?:BR|MT)$/.test(m[1]!)) {
      name = m[1]!;
      number = m[2]!;
      if (m[3] && bairro === null) bairro = m[3];
    }
  }
  name = name
    .replace(/\s*\([^)]*\)?\s*$/, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .trim();
  name = name.replace(
    /\b(BR|MT)[- ]?(\d{3})\b/gi,
    (_x, a: string, b: string) => `${a.toUpperCase()}-${b}`,
  );
  if (!prefix) name = name.charAt(0).toUpperCase() + name.slice(1);
  const street = (prefix + name).trim();
  if (bairro !== null) {
    bairro = bairro.replace(/^[\s,-]+|[\s,-]+$/g, '').trim();
    if (isShouting(bairro)) bairro = titleCase(bairro);
    if (bairro === '' || /^\d/.test(bairro)) bairro = null;
  }
  return { short: number !== null ? `${street}, ${number}` : street, bairro };
}

/** Clean an upstream landmark label ("SALÃO LETICIA 1", "ASSEB, DE DEUS - CPA II"). */
export function cleanLandmark(code: string | null | undefined): string | null {
  if (!code) return null;
  let s = repairText(code).replace(/\s+/g, ' ').trim();
  s = s.replace(/,(?=\S)/g, ', ').replace(/\s+(?:\d|I)$/, '');
  if (s === '' || /^\d+$/.test(s)) return null;
  if (isShouting(s)) s = titleCase(s);
  return s;
}

export interface NamedStopInput {
  id: string;
  name: string;
  code?: string | null;
  lat: number;
  lon: number;
}

export interface StopNameReport {
  /** Upstream name was only the numeric id. */
  unnamed: number;
  /** Unnamed stops given "Ponto próx. …" from a neighbour. */
  borrowed: number;
  /** Disambiguated with " · bairro" or " · landmark". */
  disambiguated: number;
}

const NEAR_M = 250;

/**
 * Short names for a whole stop set. Street and number; where two different stops would share a
 * name, append " · bairro", or " · landmark" (upstream `code`) when no bairro tells them apart.
 * Stops whose upstream name is only their id get their landmark, or "Ponto próx. <nearest named
 * stop within 150 m>", or "Ponto <id>".
 */
export function shortStopNames(stops: NamedStopInput[]): {
  names: Map<string, string>;
  report: StopNameReport;
} {
  const report: StopNameReport = { unnamed: 0, borrowed: 0, disambiguated: 0 };
  const parsed = stops.map((s) => ({
    s,
    ...parseStopName(s.name),
    landmark: cleanLandmark(s.code),
  }));
  const named = parsed.filter((p) => p.short !== null);
  const base = new Map<string, string>();
  for (const p of parsed) {
    if (p.short !== null) {
      base.set(p.s.id, p.short);
      continue;
    }
    report.unnamed++;
    if (p.landmark) {
      base.set(p.s.id, p.landmark);
      continue;
    }
    let best: (typeof named)[number] | null = null;
    let bestD = NEAR_M;
    const kx = Math.cos((p.s.lat * Math.PI) / 180) * 111_195;
    for (const o of named) {
      const d = Math.hypot((o.s.lon - p.s.lon) * kx, (o.s.lat - p.s.lat) * 111_195);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    if (best) {
      report.borrowed++;
      base.set(p.s.id, `Ponto próx. ${best.short!.replace(/, \S+$/, '')}`);
    } else base.set(p.s.id, `Ponto ${p.s.id}`);
  }

  const groups = new Map<string, typeof parsed>();
  for (const p of parsed) {
    const k = base.get(p.s.id)!;
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  }
  const names = new Map<string, string>();
  for (const [k, g] of groups) {
    if (g.length === 1) {
      names.set(g[0]!.s.id, k);
      continue;
    }
    const bairros = new Set(g.map((p) => p.bairro));
    const landmarks = new Set(g.map((p) => p.landmark));
    for (const p of g) {
      let suffix: string | null = null;
      if (bairros.size > 1 && p.bairro) suffix = p.bairro;
      else if (landmarks.size > 1 && p.landmark && p.landmark !== k) suffix = p.landmark;
      if (suffix) report.disambiguated++;
      names.set(p.s.id, suffix ? `${k} · ${suffix}` : k);
    }
  }
  return { names, report };
}

// ---------------------------------------------------------------------------------------------
// Encoding helpers (pure)
// ---------------------------------------------------------------------------------------------

export function q(deg: number): number {
  return Math.round(deg * QUANT);
}

/** Delta-encode a flat integer array with the given stride (2 for coordinate pairs). */
export function deltaEncode(values: number[], stride = 1): number[] {
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++)
    out[i] = i < stride ? values[i]! : values[i]! - values[i - stride]!;
  return out;
}

/** Hilbert index of (x, y) on a 2^order grid, used to sort stops so coordinate deltas stay small. */
export function hilbert(x: number, y: number, order = 16): number {
  let d = 0;
  for (let s = 1 << (order - 1); s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0;
    const ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = s - 1 - x;
        y = s - 1 - y;
      }
      [x, y] = [y, x];
    }
  }
  return d;
}

/** Shape simplification tolerance: below GPS noise and the 1e-5° (~1.1 m) quantisation step. */
export const SIMPLIFY_TOLERANCE_M = 1;

/**
 * Douglas–Peucker on a flat quantised [x0, y0, x1, y1, ...] polyline (units of 1e-5°), tolerance in
 * metres using a local equirectangular scale. Endpoints are always kept.
 */
export function simplify(flat: number[], tolM = SIMPLIFY_TOLERANCE_M): number[] {
  const n = flat.length / 2;
  if (n <= 2) return flat.slice();
  const kx = (Math.cos((flat[1]! / QUANT) * (Math.PI / 180)) * 111_195) / QUANT;
  const ky = 111_195 / QUANT;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = flat[2 * a]! * kx,
      ay = flat[2 * a + 1]! * ky;
    const dx = flat[2 * b]! * kx - ax,
      dy = flat[2 * b + 1]! * ky - ay;
    const l2 = dx * dx + dy * dy;
    let maxD = -1,
      maxI = -1;
    for (let i = a + 1; i < b; i++) {
      const px = flat[2 * i]! * kx - ax,
        py = flat[2 * i + 1]! * ky - ay;
      let t = l2 > 0 ? (px * dx + py * dy) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(t * dx - px, t * dy - py);
      if (d > maxD) {
        maxD = d;
        maxI = i;
      }
    }
    if (maxD > tolM) {
      keep[maxI] = 1;
      stack.push([a, maxI], [maxI, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(flat[2 * i]!, flat[2 * i + 1]!);
  return out;
}

/** "HH:MM" (possibly ≥ 24h) → seconds. */
export function hhmmToSecs(t: string): number {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t.trim());
  if (!m) throw new Error(`bad time "${t}"`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

const DAY_S = 86_400;
/** Trip duration in whole minutes between the two clock times, across midnight when needed. */
export function tripMinutes(dep: ApiDeparture): number {
  const s = (hhmmToSecs(dep.arr) - hhmmToSecs(dep.dep) + 2 * DAY_S) % DAY_S;
  return s >= DAY_S - 60 ? 0 : Math.round(s / 60);
}

/** Longest wait at a terminal taken for a trip (seen: 5 to 15 min). */
const MAX_WAIT_MIN = 15;

export interface Trip {
  depSec: number;
  min: number;
}
export interface TripFixes {
  /** Departures upstream put on the wrong day (24 h late). */
  shifted: number;
  /** A wait at the terminal published as a trip ("06:08 to 06:15", then the real 06:15). */
  layovers: string[];
  /** Duration no bus could do, or far from the trajeto's others: replaced by their median. */
  durations: string[];
}

const upperMedian = (xs: number[]): number => {
  const s = xs.filter((x) => x > 0).sort((a, b) => a - b);
  return s.length ? s[s.length >> 1]! : 0;
};

/**
 * One trajeto's departures with upstream's mistakes undone, per day type, ascending. `nightLine`:
 * every departure of the line is before 04:30 by the clock (031); upstream numbers those now on
 * this day, now on the next, so all of them go to the day the rider reads on the calendar.
 */
export function cleanTrips(
  days: Record<DayType, ApiDeparture[]>,
  lengthM: number,
  nightLine: boolean,
  label: string,
  fixes: TripFixes,
): Record<DayType, Trip[]> {
  const raw = {} as Record<DayType, Trip[]>;
  for (const dt of DAY_TYPES) {
    raw[dt] = days[dt].map((d) => {
      const late = d.depSecs >= (nightLine ? DAY_S : MAX_DEP_S);
      if (late) fixes.shifted++;
      return { depSec: late ? d.depSecs - DAY_S : d.depSecs, min: tripMinutes(d) };
    });
  }
  const believable = (min: number) =>
    min > 0 && min <= MAX_TRIP_MIN && (lengthM * 60) / (min * 1000) <= MAX_TRIP_KMH;
  const usual = upperMedian(
    DAY_TYPES.flatMap((dt) => raw[dt].map((t) => t.min)).filter(believable),
  );
  const out = {} as Record<DayType, Trip[]>;
  for (const dt of DAY_TYPES) {
    const starts = new Set(raw[dt].map((t) => t.depSec));
    out[dt] = [];
    for (const t of raw[dt].sort((a, b) => a.depSec - b.depSec)) {
      const what = `${label} ${dt} ${Math.floor(t.depSec / 3600)}:${String(Math.floor(t.depSec / 60) % 60).padStart(2, '0')} ${t.min} min`;
      const short = t.min < usual * 0.5;
      if (short && t.min > 0 && t.min <= MAX_WAIT_MIN && starts.has(t.depSec + t.min * 60)) {
        fixes.layovers.push(what);
        continue;
      }
      let min = t.min;
      if (!believable(min) || short || min > usual * 2.5) {
        fixes.durations.push(what);
        // 0 = unknown: no time is estimated after the first stop.
        min = usual;
      }
      out[dt].push({ depSec: t.depSec, min });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Build (pure given API data)
// ---------------------------------------------------------------------------------------------

export interface FeedMeta {
  publisher: string;
  version: string;
  start: string;
  end: string;
  loadedAt: string;
  /** Upstream map bbox [west, south, east, north] from /api/config. */
  bbox: [number, number, number, number];
}

export interface BuildReport {
  routes: number;
  trajetos: number;
  stops: number;
  zeroTripPatterns: string[];
  /** Patterns left out because their shape has zero length ("short/patternId"). */
  skippedPatterns: string[];
  duplicateNumbers: Record<string, string[]>;
  singleDirectionRoutes: number;
  genericHeadsignsReplaced: number;
  headsignFromLastStop: number;
  /** Which lines' letreiro names the origin, and so get another destination. */
  letreiro: LetreiroReport;
  stopNames: StopNameReport;
  stopsWithConflictingData: string[];
  maxStopOffsetM: { patternId: number; stopId: string; offsetM: number }[];
}

/** What the timetable needs to know of an upstream pattern. */
export interface PatternInfo {
  /** Our trajeto id. */
  id: number;
  label: string;
  lengthM: number;
}

const SENTIDO_CODE = { ida: 0, volta: 1, unico: 2 } as const;

/** Distance in metres from a point to the nearest point of a [lat, lon] polyline (equirectangular). */
export function pointToPolylineM(lat: number, lon: number, shape: [number, number][]): number {
  const kx = Math.cos((lat * Math.PI) / 180) * 111_195;
  const ky = 111_195;
  let best = Infinity;
  for (let i = 0; i + 1 < shape.length; i++) {
    const [aLat, aLon] = shape[i]!;
    const [bLat, bLon] = shape[i + 1]!;
    const ax = (aLon - lon) * kx;
    const ay = (aLat - lat) * ky;
    const dx = (bLon - aLon) * kx;
    const dy = (bLat - aLat) * ky;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? -(ax * dx + ay * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * dx;
    const py = ay + t * dy;
    best = Math.min(best, Math.hypot(px, py));
  }
  if (shape.length === 1) best = Math.hypot((shape[0]![1] - lon) * kx, (shape[0]![0] - lat) * ky);
  return best;
}

export class BuildError extends Error {}

/** A trajeto of the previous build, for keeping its id. */
export interface PreviousTrajeto {
  id: number;
  lineId: string;
  sentido: number;
  headsign: string;
}

export function previousTrajetos(json: EncodedNetwork): PreviousTrajeto[] {
  return json.t.map((r) => ({
    id: r[0],
    lineId: json.l[r[1]]![0],
    sentido: r[2],
    headsign: r[3],
  }));
}

/**
 * Our trajeto ids, independent of upstream's pattern ids, which are dealt again at every GTFS
 * load: the same line, direction and (when there are several) headsign keep their id, so links,
 * saved alerts and learned speeds never move to another line. New trajetos get unused numbers.
 */
function idKeeper(previous: PreviousTrajeto[]) {
  const free = [...previous];
  let next = Math.max(0, ...previous.map((p) => p.id)) + 1;
  return (
    upstreamId: number,
    lineId: string,
    sentido: number,
    headsign: string,
    alone: boolean,
  ): number => {
    if (previous.length === 0) return upstreamId;
    const same = free.filter((p) => p.lineId === lineId && p.sentido === sentido);
    const hit = alone && same.length === 1 ? same[0] : same.find((p) => p.headsign === headsign);
    if (!hit) return next++;
    free.splice(free.indexOf(hit), 1);
    return hit.id;
  };
}

/** Length of an upstream [lat, lon] shape in metres. */
function shapeLengthM(shape: [number, number][]): number {
  let m = 0;
  for (let i = 1; i < shape.length; i++)
    m += haversineM(shape[i - 1]![0], shape[i - 1]![1], shape[i]![0], shape[i]![1]);
  return m;
}

export function buildNetwork(
  routes: ApiRoute[],
  feed: FeedMeta,
  builtAt: string,
  previous: PreviousTrajeto[] = [],
): { json: unknown; report: BuildReport; patterns: Map<number, PatternInfo> } {
  if (routes.length < 100) throw new BuildError(`only ${routes.length} routes (expected ≥ 100)`);

  // Collect stops (dedupe by id).
  const stopRaw = new Map<string, ApiStop>();
  const conflicts: string[] = [];
  const degenerate: string[] = [];
  for (const r of routes) {
    for (const d of r.directions) {
      for (const p of d.patterns) {
        if (!Array.isArray(p.stops) || p.stops.length < 2)
          throw new BuildError(
            `route ${r.id} (${r.short}) pattern ${p.id}: ${p.stops?.length ?? 0} stops`,
          );
        if (!Array.isArray(p.shape) || p.shape.length < 2)
          throw new BuildError(
            `route ${r.id} (${r.short}) pattern ${p.id}: ${p.shape?.length ?? 0} shape points`,
          );
        for (const pt of p.shape) {
          if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1]))
            throw new BuildError(`route ${r.id} pattern ${p.id}: non-finite shape point`);
        }
        if (new Set(p.shape.map(([la, lo]) => `${q(la)},${q(lo)}`)).size < 2) {
          // Zero-length shape (upstream pattern A69/139 has two identical points): unusable for
          // matching or distances. Skip it and report; too many of these means a broken download.
          degenerate.push(`${r.short}/${p.id}`);
          continue;
        }
        for (const s of p.stops) {
          if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon))
            throw new BuildError(`stop ${s.id}: non-finite coordinates`);
          const prev = stopRaw.get(s.id);
          if (!prev) stopRaw.set(s.id, s);
          else if (q(prev.lat) !== q(s.lat) || q(prev.lon) !== q(s.lon) || prev.name !== s.name) {
            conflicts.push(s.id);
          }
        }
      }
    }
  }

  const patternCount = routes.reduce(
    (n, r) => n + r.directions.reduce((m, d) => m + d.patterns.length, 0),
    0,
  );
  if (degenerate.length > Math.max(2, patternCount * 0.02))
    throw new BuildError(
      `${degenerate.length} of ${patternCount} patterns have a zero-length shape: ${degenerate.join(' ')}`,
    );
  const skipped = new Set(degenerate.map((k) => Number(k.split('/')[1])));

  // Sort stops along a Hilbert curve so neighbours in the array are neighbours on the map.
  const all = [...stopRaw.values()];
  let minLat = Infinity,
    minLon = Infinity,
    maxLat = -Infinity,
    maxLon = -Infinity;
  for (const s of all) {
    minLat = Math.min(minLat, s.lat);
    maxLat = Math.max(maxLat, s.lat);
    minLon = Math.min(minLon, s.lon);
    maxLon = Math.max(maxLon, s.lon);
  }
  const span = Math.max(maxLat - minLat, maxLon - minLon, 1e-9);
  const grid = (v: number, min: number) => Math.min(65535, Math.floor(((v - min) / span) * 65535));
  const keyed = all.map((s) => ({ s, h: hilbert(grid(s.lon, minLon), grid(s.lat, minLat)) }));
  keyed.sort((a, b) => a.h - b.h || (a.s.id < b.s.id ? -1 : 1));
  const stops = keyed.map((k) => k.s);
  const stopIndex = new Map(stops.map((s, i) => [s.id, i]));
  const { names, report: stopNames } = shortStopNames(stops);

  const stopCoords: number[] = [];
  for (const s of stops) stopCoords.push(q(s.lon), q(s.lat));

  const report: BuildReport = {
    routes: routes.length,
    trajetos: 0,
    stops: stops.length,
    zeroTripPatterns: [],
    duplicateNumbers: {},
    singleDirectionRoutes: 0,
    genericHeadsignsReplaced: 0,
    headsignFromLastStop: 0,
    letreiro: { origin: [], end: [], mixed: [], unknown: [] },
    stopNames,
    skippedPatterns: degenerate,
    stopsWithConflictingData: [...new Set(conflicts)],
    maxStopOffsetM: [],
  };

  const byShort = new Map<string, string[]>();
  for (const r of routes) byShort.set(r.short, [...(byShort.get(r.short) ?? []), r.id]);
  for (const [k, v] of byShort) if (v.length > 1) report.duplicateNumbers[k] = v;

  const lines: [string, string, string][] = [];
  const trajetos: unknown[] = [];
  const offsets: BuildReport['maxStopOffsetM'] = [];
  const sortedRoutes = [...routes].sort(
    (a, b) =>
      a.short.localeCompare(b.short, 'pt-BR', { numeric: true }) || a.id.localeCompare(b.id),
  );
  const seenPatterns = new Set<number>();
  const patterns = new Map<number, PatternInfo>();
  const keepId = idKeeper(previous);
  const letreiros: LetreiroTrajeto[] = [];
  for (const r of sortedRoutes) {
    const li = lines.length;
    lines.push([r.id, r.short.trim(), r.long.trim()]);
    const dirs = new Set(r.directions.flatMap((d) => d.patterns.map((p) => p.dir ?? d.dir)));
    if (dirs.size === 1) report.singleDirectionRoutes++;
    for (const d of r.directions) {
      for (const p of d.patterns) {
        if (skipped.has(p.id)) continue;
        if (seenPatterns.has(p.id)) throw new BuildError(`pattern id ${p.id} appears twice`);
        seenPatterns.add(p.id);
        const dir = p.dir ?? d.dir;
        const sentido = dirs.size === 1 ? 'unico' : dir === 1 ? 'volta' : 'ida';
        if (p.trips === 0) report.zeroTripPatterns.push(`${r.short}/${p.id}`);
        const lastStop = p.stops[p.stops.length - 1]!;
        const lastName = names.get(lastStop.id)!.split(' · ')[0]!;
        const headsign = destinationOf(r, p, dir, lastName);
        letreiros.push({
          lineId: r.id,
          sentido,
          letreiro: headsign,
          generic: isGenericHeadsign(p.headsign),
          first: { ...p.stops[0]!, name: names.get(p.stops[0]!.id)! },
          last: { ...lastStop, name: names.get(lastStop.id)! },
          fallback: destinationOf(r, { ...p, headsign: '' }, dir, lastName),
        });
        if (isGenericHeadsign(p.headsign)) {
          report.genericHeadsignsReplaced++;
          if (headsign === lastName) report.headsignFromLastStop++;
        }
        const idx = p.stops.map((s) => stopIndex.get(s.id)!);
        const shape: number[] = [];
        let prevLon = NaN,
          prevLat = NaN;
        for (const [lat, lon] of p.shape) {
          const x = q(lon),
            y = q(lat);
          if (x === prevLon && y === prevLat) continue; // drop duplicate vertices after quantising
          shape.push(x, y);
          prevLon = x;
          prevLat = y;
        }
        if (shape.length < 4)
          throw new BuildError(`pattern ${p.id}: shape collapses to < 2 points`);
        for (const s of p.stops) {
          offsets.push({
            patternId: p.id,
            stopId: s.id,
            offsetM: Math.round(pointToPolylineM(s.lat, s.lon, p.shape)),
          });
        }
        const siblings = r.directions
          .flatMap((x) => x.patterns.map((y) => ({ id: y.id, dir: y.dir ?? x.dir })))
          .filter((y) => y.dir === dir && !skipped.has(y.id));
        const id = keepId(p.id, r.id, SENTIDO_CODE[sentido], headsign, siblings.length === 1);
        patterns.set(p.id, { id, label: `${r.short}/${id}`, lengthM: shapeLengthM(p.shape) });
        trajetos.push([
          id,
          li,
          SENTIDO_CODE[sentido],
          headsign,
          p.trips ?? 0,
          deltaEncode(idx),
          deltaEncode(simplify(shape), 2),
        ]);
      }
    }
  }
  report.trajetos = trajetos.length;
  if (lines.some((_l, i) => !trajetos.some((t) => (t as unknown[])[1] === i)))
    throw new BuildError('a route has no usable pattern');
  offsets.sort((a, b) => b.offsetM - a.offsetM);
  report.maxStopOffsetM = offsets.slice(0, 10);
  const { destinations, from, report: letreiro } = letreiroDestinations(letreiros);
  report.letreiro = letreiro;
  const d = destinations.map((x, i) => {
    const j = from[i];
    return j != null ? j - i : x === letreiros[i]!.letreiro ? 0 : x;
  });

  const json = {
    v: FORMAT_VERSION,
    b: builtAt,
    f: {
      p: feed.publisher,
      v: feed.version,
      s: feed.start,
      e: feed.end,
      l: feed.loadedAt,
      x: feed.bbox,
    },
    s: {
      i: stops.map((s) => s.id),
      n: stops.map((s) => names.get(s.id)!),
      c: deltaEncode(stopCoords, 2),
    },
    l: lines,
    t: trajetos,
    ...(d.some((x) => x !== 0) && { d }),
  };
  return { json, report, patterns };
}

export const DAY_TYPES = ['util', 'sabado', 'domingo'] as const;
export type DayType = (typeof DAY_TYPES)[number];

export function buildSchedules(
  schedules: Map<string, Record<DayType, ApiSchedule>>,
  patterns: Map<number, PatternInfo>,
  dates: Record<DayType, string>,
  feed: FeedMeta,
  builtAt: string,
): {
  json: unknown;
  coverage: Record<DayType, { patterns: number; departures: number }>;
  unknownPatterns: number[];
  fixes: TripFixes;
} {
  const per = new Map<number, Record<DayType, ApiDeparture[]>>();
  const unknown = new Set<number>();
  const nightPatterns = new Set<number>();
  for (const days of schedules.values()) {
    const all = DAY_TYPES.flatMap((dt) => days[dt].departures);
    if (all.every((d) => d.depSecs % DAY_S < 4.5 * 3600))
      for (const d of all) nightPatterns.add(d.patternId);
    for (const dt of DAY_TYPES) {
      for (const dep of days[dt].departures) {
        if (!patterns.has(dep.patternId)) {
          unknown.add(dep.patternId);
          continue;
        }
        let rec = per.get(dep.patternId);
        if (!rec) per.set(dep.patternId, (rec = { util: [], sabado: [], domingo: [] }));
        rec[dt].push(dep);
      }
    }
  }
  const coverage = {
    util: { patterns: 0, departures: 0 },
    sabado: { patterns: 0, departures: 0 },
    domingo: { patterns: 0, departures: 0 },
  };
  const t: Record<string, number[][]> = {};
  const fixes: TripFixes = { shifted: 0, layovers: [], durations: [] };
  for (const [pid, days] of per) {
    const { id, label, lengthM } = patterns.get(pid)!;
    const trips = cleanTrips(days, lengthM, nightPatterns.has(pid), label, fixes);
    const row: number[][] = [];
    for (const dt of DAY_TYPES) {
      if (trips[dt].length) {
        coverage[dt].patterns++;
        coverage[dt].departures += trips[dt].length;
      }
      row.push(
        deltaEncode(trips[dt].map((d) => d.depSec)),
        trips[dt].map((d) => d.min),
      );
    }
    t[String(id)] = row;
  }
  const json = {
    v: FORMAT_VERSION,
    b: builtAt,
    f: {
      p: feed.publisher,
      v: feed.version,
      s: feed.start,
      e: feed.end,
      l: feed.loadedAt,
      x: feed.bbox,
    },
    d: dates,
    t,
  };
  return { json, coverage, unknownPatterns: [...unknown].sort((a, b) => a - b), fixes };
}

/**
 * Median planned trip minutes per trajeto and day type, parallel to the network's `t` rows.
 * Same median as the engine's `pacePriorFromSchedules` (upper median of positive durations) so the
 * prior built from this table equals the one built from schedules.json.
 */
export function tripMedians(netT: unknown[][], schedT: Record<string, number[][]>): number[][] {
  return netT.map((row) => {
    const sched = schedT[String(row[0])];
    return DAY_TYPES.map((_dt, i) => {
      const durs = (sched?.[2 * i + 1] ?? []).filter((x) => x > 0).sort((a, b) => a - b);
      return durs.length ? durs[durs.length >> 1]! : 0;
    });
  });
}

/** Next date (YYYY-MM-DD) on or after `fromYmd` whose weekday is `weekday` (0 = Sunday). */
export function nextWeekday(fromYmd: string, weekday: number): string {
  const d = new Date(
    `${fromYmd.slice(0, 4)}-${fromYmd.slice(4, 6)}-${fromYmd.slice(6, 8)}T12:00:00Z`,
  );
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------
// I/O: rate-limited, retried, cached fetch
// ---------------------------------------------------------------------------------------------

const API = 'https://mapamtu.hopto.org/api';
// fileURLToPath, not URL.pathname: a checkout under a folder with a space gets "%20" otherwise.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = join(ROOT, '.cache', 'network');
const OUT_DIR = join(ROOT, 'public', 'data');
const MIN_INTERVAL_MS = 500; // ≤ 2 requests per second
const TIMEOUT_MS = 20_000;
const RETRIES = 4;

let lastRequestAt = 0;
let requests = 0;
let cacheHits = 0;

async function pace(): Promise<void> {
  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestAt = Date.now();
}

async function fetchJson<T>(path: string, cacheScope: string | null, refresh: boolean): Promise<T> {
  const file =
    cacheScope === null
      ? null
      : join(
          CACHE_DIR,
          cacheScope,
          `${path.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_/, '')}-${createHash('sha1').update(path).digest('hex').slice(0, 8)}.json`,
        );
  if (file && !refresh) {
    try {
      const cached = JSON.parse(await readFile(file, 'utf8')) as T;
      cacheHits++;
      return cached;
    } catch {
      /* miss */
    }
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) {
      const backoff = 1000 * 2 ** (attempt - 1) + Math.random() * 250;
      process.stderr.write(
        `  retry ${attempt}/${RETRIES} ${path} in ${Math.round(backoff)} ms (${String(lastErr)})\n`,
      );
      await new Promise((r) => setTimeout(r, backoff));
    }
    await pace();
    requests++;
    try {
      const res = await fetch(API + path, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'application/json', 'User-Agent': 'parada-network-builder' },
      });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`);
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
        continue;
      }
      const text = await res.text();
      const data = JSON.parse(text) as T;
      if (file) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, text);
      }
      return data;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`GET ${path} failed: ${String(lastErr)}`);
}

async function writeAtomic(path: string, content: string): Promise<void> {
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, content);
  await rename(tmp, path);
}

function fmtBytes(n: number): string {
  return n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} B`;
}

async function main(): Promise<void> {
  const refresh = process.argv.includes('--refresh');
  const t0 = Date.now();
  const status = await fetchJson<ApiStatus>('/status', null, true);
  const fi = status.gtfs.feedInfo;
  const config = await fetchJson<{ bbox: [number, number, number, number] }>('/config', null, true);
  if (!Array.isArray(config.bbox) || config.bbox.length !== 4)
    throw new BuildError('/config has no bbox');
  const feed: FeedMeta = {
    publisher: fi.publisher,
    version: fi.version,
    start: fi.start,
    end: fi.end,
    loadedAt: status.gtfs.loadedAt,
    bbox: config.bbox,
  };
  // Raw cache is keyed by the upstream feed load time: a new feed invalidates it automatically.
  const scope = status.gtfs.loadedAt.replace(/[^0-9A-Za-z]/g, '');
  const today = status.now?.ymd ?? new Date().toISOString().slice(0, 10).replace(/-/g, '');

  const list = await fetchJson<ApiRouteSummary[]>('/routes', scope, refresh);
  if (!Array.isArray(list) || list.length < 100)
    throw new BuildError(`/routes returned ${list?.length} routes`);
  console.log(
    `feed ${feed.publisher} v${feed.version} ${feed.start}–${feed.end}, loaded ${feed.loadedAt}; ${list.length} routes`,
  );

  const routes: ApiRoute[] = [];
  for (const [i, r] of list.entries()) {
    routes.push(await fetchJson<ApiRoute>(`/routes/${encodeURIComponent(r.id)}`, scope, refresh));
    if ((i + 1) % 20 === 0) console.log(`  routes ${i + 1}/${list.length}`);
  }

  // Day types: the API serves any date via ?date=, so sample the next Wednesday, Saturday, Sunday.
  const dates: Record<DayType, string> = {
    util: nextWeekday(today, 3),
    sabado: nextWeekday(today, 6),
    domingo: nextWeekday(today, 0),
  };
  for (const d of Object.values(dates)) {
    const ymd = d.replace(/-/g, '');
    if (ymd < feed.start || ymd > feed.end)
      throw new BuildError(`schedule date ${d} outside feed validity`);
  }
  const schedules = new Map<string, Record<DayType, ApiSchedule>>();
  for (const [i, r] of list.entries()) {
    const rec = {} as Record<DayType, ApiSchedule>;
    for (const dt of DAY_TYPES) {
      const s = await fetchJson<ApiSchedule>(
        `/routes/${encodeURIComponent(r.id)}/schedule?date=${dates[dt]}`,
        scope,
        refresh,
      );
      if (!s || !Array.isArray(s.departures) || s.date !== dates[dt].replace(/-/g, ''))
        throw new BuildError(`schedule for ${r.id} ${dates[dt]} looks wrong (date ${s?.date})`);
      rec[dt] = s;
    }
    schedules.set(r.id, rec);
    if ((i + 1) % 20 === 0) console.log(`  schedules ${i + 1}/${list.length}`);
  }

  const builtAt = new Date().toISOString();
  const previous = await readFile(join(OUT_DIR, 'network.json'), 'utf8').then(
    (x) => JSON.parse(x) as EncodedNetwork,
    (e: NodeJS.ErrnoException) => {
      // Any other failure would deal every id again.
      if (e.code === 'ENOENT') return null;
      throw e;
    },
  );
  const {
    json: net,
    report,
    patterns,
  } = buildNetwork(routes, feed, builtAt, previous ? previousTrajetos(previous) : []);
  const sched = buildSchedules(schedules, patterns, dates, feed, builtAt);
  const netJson = net as { t: unknown[][]; m?: number[][] };
  netJson.m = tripMedians(netJson.t, (sched.json as { t: Record<string, number[][]> }).t);

  const problems = staticDataProblems(
    net as EncodedNetwork,
    sched.json as EncodedSchedules,
    previous,
  );
  if (problems.length)
    throw new BuildError(`${problems.length} false values:\n  ${problems.join('\n  ')}`);

  const netText = JSON.stringify(net);
  const schedText = JSON.stringify(sched.json);
  await mkdir(OUT_DIR, { recursive: true });
  await writeAtomic(join(OUT_DIR, 'network.json'), netText);
  await writeAtomic(join(OUT_DIR, 'schedules.json'), schedText);

  const noSchedule = [...patterns.values()]
    .map((p) => p.id)
    .filter((id) => !(sched.json as { t: Record<string, unknown> }).t[String(id)]);
  console.log('\nsummary');
  console.log(`  routes ${report.routes}, trajetos ${report.trajetos}, stops ${report.stops}`);
  console.log(
    `  requests ${requests}, cache hits ${cacheHits}, ${((Date.now() - t0) / 1000).toFixed(1)} s`,
  );
  for (const [name, text] of [
    ['network.json', netText],
    ['schedules.json', schedText],
  ] as const) {
    console.log(
      `  ${name}: ${fmtBytes(Buffer.byteLength(text))} raw, ${fmtBytes(gzipSync(text, { level: 9 }).length)} gzip`,
    );
  }
  const noM = JSON.stringify({ ...netJson, m: undefined });
  const gz = (t: string) => gzipSync(t, { level: 9 }).length;
  console.log(
    `  of which trip medians (m): ${fmtBytes(Buffer.byteLength(netText) - Buffer.byteLength(noM))} raw, ${fmtBytes(gz(netText) - gz(noM))} gzip`,
  );
  console.log(`  schedule dates ${JSON.stringify(dates)}`);
  for (const dt of DAY_TYPES)
    console.log(
      `  ${dt}: ${sched.coverage[dt].patterns} patterns, ${sched.coverage[dt].departures} departures`,
    );
  console.log(
    `  patterns without any departure on sampled days: ${noSchedule.length} ${noSchedule.slice(0, 20).join(' ')}`,
  );
  console.log(`  departures published a day late, put back: ${sched.fixes.shifted}`);
  console.log(
    `  waits published as trips, left out: ${sched.fixes.layovers.length}\n    ${sched.fixes.layovers.join('\n    ')}`,
  );
  console.log(
    `  impossible durations replaced: ${sched.fixes.durations.length}\n    ${sched.fixes.durations.join('\n    ')}`,
  );
  console.log(
    `  schedule departures on unknown patterns: ${sched.unknownPatterns.join(' ') || 'none'}`,
  );
  console.log(`  skipped zero-length patterns: ${report.skippedPatterns.join(' ') || 'none'}`);
  console.log(
    `  zero-trip patterns: ${report.zeroTripPatterns.length} ${report.zeroTripPatterns.join(' ')}`,
  );
  console.log(`  duplicate route numbers: ${JSON.stringify(report.duplicateNumbers)}`);
  console.log(`  single-direction routes: ${report.singleDirectionRoutes}`);
  const short = (ids: string[]) =>
    ids.map((id) => routes.find((r) => r.id === id)?.short).join(' ');
  const lr = report.letreiro;
  console.log(
    `  letreiro names the origin, destination from the other direction: ${lr.origin.length} lines`,
  );
  console.log(`    ${short(lr.origin)}`);
  console.log(
    `  letreiro names the end: ${lr.end.length}; no evidence, kept: ${lr.unknown.length}`,
  );
  console.log(`    ${short(lr.unknown)}`);
  console.log(`  evidence both ways, kept: ${lr.mixed.length} ${short(lr.mixed)}`);
  console.log(
    `  generic headsigns replaced: ${report.genericHeadsignsReplaced} (from last stop: ${report.headsignFromLastStop})`,
  );
  console.log(
    `  stop names: ${report.stopNames.unnamed} unnamed upstream (${report.stopNames.borrowed} named after a neighbour), ${report.stopNames.disambiguated} disambiguated`,
  );
  console.log(
    `  stops with conflicting data across patterns: ${report.stopsWithConflictingData.length}`,
  );
  console.log(
    `  largest stop→shape offsets: ${report.maxStopOffsetM.map((o) => `${o.patternId}/${o.stopId} ${o.offsetM} m`).join(', ')}`,
  );
}

if (import.meta.main) {
  main().catch((e: unknown) => {
    console.error(
      `\nnetwork build FAILED, previous output left intact:\n  ${e instanceof Error ? e.message : String(e)}`,
    );
    process.exit(1);
  });
}
