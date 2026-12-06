/**
 * Build-time places index for "Como chegar" (destination search) from OpenStreetMap, via one
 * Overpass query. Data © OpenStreetMap contributors, ODbL 1.0.
 *
 *   pnpm places            build (uses the raw response cached in .cache/places/ when present)
 *   pnpm places --refresh  query Overpass again
 *
 * Writes public/data/places.json (format: src/plan/places-codec.ts). Measurements and decisions:
 * docs/como-chegar-dados.md.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MAP_BOUNDS } from '../src/core/config.ts';
import { haversineM, normalizeText } from '../src/core/geo.ts';
import {
  decodePlaces,
  encodePlaces,
  PLACE_KINDS,
  type PlaceInput,
  type PlaceKind,
} from '../src/plan/places-codec.ts';
import { hilbert } from './network.ts';

const [[W, S], [E, N]] = MAP_BOUNDS;

export const OVERPASS_QUERY = `[out:json][timeout:300][maxsize:536870912][bbox:${S},${W},${N},${E}];
(
  nwr[name][amenity];
  nwr[name][shop];
  nwr[name][tourism];
  nwr[name][leisure];
  nwr[name][office];
  nwr[name][healthcare];
  nwr[name][public_transport=station];
  nwr[name][aeroway~"^(aerodrome|terminal)$"];
  nwr[name][railway=station];
  nwr[name][historic];
  nwr[name][landuse~"^(cemetery|military|retail)$"];
  nwr[name][place];
  nwr[name][man_made=bridge];
  nwr[name][building~"^(cathedral|church|chapel|university|college|school|hospital|public|government|civic|stadium|train_station|transportation|museum)$"];
  way[name][highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|road|service|footway|track)$"];
);
out tags center qt;
rel[boundary=administrative][admin_level~"^(8|9|10)$"][name];
out geom qt;`;

// ---------------------------------------------------------------------------------------------
// OSM shapes
// ---------------------------------------------------------------------------------------------

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
  members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[];
}

/** A classified OSM feature before dedup. */
export interface Candidate {
  osm: string;
  name: string;
  alts: string[];
  kind: PlaceKind;
  importance: number;
  lat: number;
  lng: number;
  /** addr:street when tagged. */
  street: string | null;
  /** Ways and relations are areas or lines; nodes are points. */
  isNode: boolean;
  /** Highway class rank for streets (higher = bigger road). */
  roadRank: number;
}

// ---------------------------------------------------------------------------------------------
// Classification (pure)
// ---------------------------------------------------------------------------------------------

type Rule = [kind: PlaceKind, importance: number];

const AMENITY: Record<string, Rule> = {
  hospital: ['saude', 85],
  clinic: ['saude', 50],
  doctors: ['saude', 30],
  dentist: ['saude', 22],
  pharmacy: ['farmacia', 32],
  university: ['educacao', 85],
  college: ['educacao', 70],
  school: ['educacao', 50],
  kindergarten: ['educacao', 35],
  library: ['educacao', 50],
  bus_station: ['terminal', 85],
  townhall: ['governo', 75],
  courthouse: ['governo', 65],
  police: ['governo', 55],
  fire_station: ['governo', 50],
  post_office: ['governo', 55],
  community_centre: ['governo', 40],
  social_facility: ['governo', 40],
  public_building: ['governo', 50],
  prison: ['governo', 45],
  place_of_worship: ['igreja', 40],
  bank: ['banco', 42],
  theatre: ['turismo', 60],
  cinema: ['turismo', 55],
  arts_centre: ['turismo', 55],
  events_venue: ['turismo', 50],
  conference_centre: ['turismo', 50],
  exhibition_centre: ['turismo', 50],
  marketplace: ['mercado', 55],
  grave_yard: ['servico', 40],
  restaurant: ['comercio', 22],
  fast_food: ['comercio', 20],
  cafe: ['comercio', 20],
  bar: ['comercio', 18],
  pub: ['comercio', 18],
  ice_cream: ['comercio', 18],
  food_court: ['comercio', 25],
  nightclub: ['comercio', 22],
  fuel: ['servico', 25],
};

/** Named amenities that are not destinations a rider types. */
const AMENITY_SKIP = new Set([
  'parking',
  'parking_space',
  'parking_entrance',
  'bicycle_parking',
  'motorcycle_parking',
  'bench',
  'waste_basket',
  'waste_disposal',
  'recycling',
  'atm',
  'vending_machine',
  'toilets',
  'shelter',
  'drinking_water',
  'telephone',
  'post_box',
  'clock',
  'charging_station',
  'loading_dock',
  'hunting_stand',
  'water_point',
  'bus_stop',
]);

const LEISURE: Record<string, Rule> = {
  stadium: ['esporte', 80],
  sports_centre: ['esporte', 45],
  park: ['parque', 60],
  garden: ['parque', 45],
  nature_reserve: ['parque', 60],
  water_park: ['turismo', 50],
  fitness_centre: ['comercio', 22],
  swimming_pool: ['esporte', 18],
  pitch: ['esporte', 18],
  playground: ['parque', 15],
  marina: ['turismo', 35],
  track: ['esporte', 20],
  sports_hall: ['esporte', 25],
  dog_park: ['parque', 20],
};

const TOURISM: Record<string, Rule> = {
  hotel: ['hotel', 42],
  motel: ['hotel', 25],
  hostel: ['hotel', 35],
  guest_house: ['hotel', 30],
  apartment: ['hotel', 25],
  museum: ['turismo', 65],
  attraction: ['turismo', 55],
  zoo: ['turismo', 65],
  theme_park: ['turismo', 60],
  viewpoint: ['turismo', 40],
  gallery: ['turismo', 40],
  artwork: ['turismo', 20],
  camp_site: ['turismo', 25],
};

const PLACE: Record<string, Rule> = {
  city: ['cidade', 95],
  town: ['cidade', 90],
  village: ['bairro', 60],
  suburb: ['bairro', 75],
  quarter: ['bairro', 70],
  neighbourhood: ['bairro', 65],
  hamlet: ['bairro', 40],
  locality: ['bairro', 35],
  square: ['praca', 55],
};

const ROAD_RANK: Record<string, number> = {
  motorway: 6,
  trunk: 6,
  primary: 5,
  secondary: 4,
  tertiary: 3,
  unclassified: 2,
  residential: 2,
  living_street: 2,
  pedestrian: 2,
  road: 1,
  service: 1,
  footway: 1,
  track: 0,
};
const ROAD_IMPORTANCE = [8, 12, 25, 40, 48, 55, 58];

/** Landmarks mapped only as a named building (the Catedral is `building=cathedral` alone). */
const BUILDING: Record<string, Rule> = {
  cathedral: ['igreja', 70],
  church: ['igreja', 40],
  chapel: ['igreja', 35],
  university: ['educacao', 70],
  college: ['educacao', 60],
  school: ['educacao', 45],
  hospital: ['saude', 70],
  public: ['governo', 40],
  government: ['governo', 45],
  civic: ['governo', 40],
  stadium: ['esporte', 70],
  train_station: ['terminal', 55],
  transportation: ['terminal', 50],
  museum: ['turismo', 60],
};

/** Shop values riders rarely seek by name; still kept, ranked lower. */
const SHOP_LOW = new Set(['car_repair', 'tyres', 'car_parts', 'hairdresser', 'beauty', 'laundry']);

const SHOP: Record<string, Rule> = {
  department_store: ['comercio', 55],
  supermarket: ['mercado', 55],
  wholesale: ['mercado', 58],
  convenience: ['mercado', 25],
  greengrocer: ['mercado', 22],
  bakery: ['comercio', 22],
};

/**
 * Pharmacy chains and the words Brazilian pharmacies put in their names: a shop tagged only
 * `shop=chemist` or `shop=yes` named "Drogaria ..." is a pharmacy to a rider.
 */
const PHARMACY_NAME = /\b(drogarias?|farmacias?|drogasil|pague menos|droga raia)\b|^farma/;

/** Classify one OSM element, or null when it is not a destination worth indexing. */
export function classify(tags: Record<string, string>): Rule | null {
  const rule = classifyTags(tags);
  // Pharmacies by name, from shops and minor health places (never a hospital or a UPA).
  if (rule && (rule[0] === 'comercio' || (rule[0] === 'saude' && rule[1] <= 50))) {
    if (tags.healthcare === 'pharmacy' || PHARMACY_NAME.test(normalizeText(tags.name ?? '')))
      return ['farmacia', 32];
  }
  return rule;
}

function classifyTags(tags: Record<string, string>): Rule | null {
  const name = tags.name?.trim() ?? '';
  if (name.length < 3) return null;
  const { amenity, shop, leisure, tourism, place, highway, office, healthcare } = tags;
  if (tags.aeroway === 'aerodrome') return ['terminal', tags.iata ? 92 : 55];
  if (tags.aeroway === 'terminal') return ['terminal', 70];
  if (tags.public_transport === 'station' || tags.railway === 'station')
    return ['terminal', amenity === 'bus_station' ? 85 : 60];
  // shop=mall also tags small galleries and office blocks; a name with "Shopping" is the real mall.
  if (shop === 'mall') return ['shopping', /\bshopping\b/i.test(name) ? 85 : 60];
  if (amenity && amenity in AMENITY) {
    const [kind, imp] = AMENITY[amenity]!;
    // UPA and policlínicas are where riders go for urgent care: rank them near hospitals.
    if (amenity === 'clinic' && /\b(UPA|Policl[ií]nica|Pronto)\b/i.test(name)) return [kind, 72];
    if (amenity === 'place_of_worship' && /\b(Catedral|Bas[ií]lica|Santu[aá]rio)\b/i.test(name))
      return [kind, 70];
    return [kind, imp];
  }
  if (place && place in PLACE) return PLACE[place]!;
  if (tags.boundary === 'administrative') {
    if (tags.admin_level === '8') return ['cidade', 95];
    return ['bairro', 75];
  }
  if (leisure && leisure in LEISURE) {
    const [kind, imp] = LEISURE[leisure]!;
    if (/^Pra[çc]a\b/i.test(name)) return ['praca', 55];
    return [kind, imp];
  }
  if (tourism && tourism in TOURISM) return TOURISM[tourism]!;
  if (healthcare) return ['saude', healthcare === 'hospital' ? 85 : 40];
  if (shop) return SHOP[shop] ?? ['comercio', SHOP_LOW.has(shop) ? 15 : 20];
  if (office)
    return office === 'government' ? ['governo', 60] : ['servico', office === 'company' ? 12 : 18];
  if (tags.historic) return ['turismo', 45];
  if (tags.building && tags.building in BUILDING) return BUILDING[tags.building]!;
  if (tags.landuse === 'cemetery') return ['servico', 40];
  if (tags.landuse === 'military') return ['governo', 40];
  if (tags.landuse === 'retail') return ['comercio', 30];
  if (tags.man_made === 'bridge') return ['rua', 50];
  if (highway && highway in ROAD_RANK) {
    if (/^Pra[çc]a\b/i.test(name)) return ['praca', 55];
    if (/^Ponte\b/i.test(name)) return ['rua', 55];
    return ['rua', ROAD_IMPORTANCE[ROAD_RANK[highway]!]!];
  }
  if (amenity && !AMENITY_SKIP.has(amenity)) return ['servico', 20];
  return null;
}

const STATION_WORD = /^(?:Esta[çc][ãa]o|Terminal)\b/i;

const ALT_KEYS = ['short_name', 'alt_name', 'official_name', 'old_name', 'loc_name', 'name:pt'];

/** Classified candidate for an element, or null. Wikidata, brand and size raise importance. */
export function toCandidate(el: OsmElement): Candidate | null {
  const tags = el.tags;
  if (!tags) return null;
  const rule = classify(tags);
  if (!rule) return null;
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (lat === undefined || lng === undefined) return null;
  let name = cleanName(tags.name!);
  const altSet = new Set<string>();
  for (const k of ALT_KEYS)
    for (const a of (tags[k] ?? '').split(';')) {
      const c = cleanName(a);
      if (c.length >= 2 && normalizeText(c) !== normalizeText(name)) altSet.add(c);
    }
  // A station named only after the landmark it serves ("Shopping Pantanal") reads as the landmark
  // and outranked the mall itself; its "Estação …" alternative name says what it is.
  const stationAlt =
    rule[0] === 'terminal' && !STATION_WORD.test(name)
      ? [...altSet].find((a) => STATION_WORD.test(a))
      : undefined;
  if (stationAlt) {
    altSet.delete(stationAlt);
    altSet.add(name);
    name = stationAlt;
  }
  let importance = rule[1];
  if (tags.wikidata || tags.wikipedia) importance += 8;
  if (tags.brand || tags['brand:wikidata']) importance += 4;
  if (el.type !== 'node' && rule[0] !== 'rua' && rule[0] !== 'bairro') importance += 2;
  return {
    osm: `${el.type[0]}${el.id}`,
    name,
    alts: [...altSet],
    kind: rule[0],
    importance: Math.min(99, importance),
    lat,
    lng,
    street: tags['addr:street']?.trim() || null,
    isNode: el.type === 'node',
    roadRank: tags.highway ? (ROAD_RANK[tags.highway] ?? 0) : 0,
  };
}

/** Collapse whitespace, trim stray punctuation. */
export function cleanName(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;.-]+|[\s,;-]+$/g, '')
    .trim();
}

/** Dedup key: accent- and case-insensitive name, punctuation ignored. */
export function nameKey(s: string): string {
  return normalizeText(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------------------------
// Dedup (pure)
// ---------------------------------------------------------------------------------------------

/** Same-name POIs closer than this are one place (a node plus its building, a campus and its gate). */
export const POI_MERGE_M = 300;
/** Same-name street segments closer than this (centre to centre, single-link) are one street. */
export const STREET_MERGE_M = 450;
/** A bairro node and its boundary relation; a city node and its boundary (centres far apart). */
const BAIRRO_MERGE_M = 3000;
const CITY_MERGE_M = 60_000;

class UnionFind {
  parent: Int32Array;
  constructor(n: number) {
    this.parent = Int32Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]!]!;
    return i;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[rb] = ra;
  }
}

/** Kind groups whose same-name entries can be the same thing. */
function mergeGroup(kind: PlaceKind): string {
  if (kind === 'rua') return 'rua';
  if (kind === 'bairro' || kind === 'cidade') return kind;
  return 'poi';
}

/**
 * Merge candidates that name the same place: same name key and kind group, within POI_MERGE_M
 * (STREET_MERGE_M, chained, for street segments). The survivor keeps the highest importance; its
 * point is a node when one exists (OSM nodes usually sit on the entrance or label), else the
 * element whose centre is nearest the cluster mean. Alternative names are pooled.
 */
export function dedupe(cands: Candidate[]): Candidate[] {
  const groups = new Map<string, number[]>();
  cands.forEach((c, i) => {
    const key = `${mergeGroup(c.kind)}|${nameKey(c.name)}`;
    const g = groups.get(key);
    if (g) g.push(i);
    else groups.set(key, [i]);
  });
  const uf = new UnionFind(cands.length);
  for (const [key, idx] of groups) {
    if (idx.length < 2) continue;
    const limit = key.startsWith('rua|')
      ? STREET_MERGE_M
      : key.startsWith('poi|')
        ? POI_MERGE_M
        : key.startsWith('cidade|')
          ? CITY_MERGE_M
          : BAIRRO_MERGE_M;
    for (let a = 0; a < idx.length; a++)
      for (let b = a + 1; b < idx.length; b++) {
        const ca = cands[idx[a]!]!;
        const cb = cands[idx[b]!]!;
        if (haversineM(ca.lat, ca.lng, cb.lat, cb.lng) <= limit) uf.union(idx[a]!, idx[b]!);
      }
  }
  const clusters = new Map<number, Candidate[]>();
  cands.forEach((c, i) => {
    const r = uf.find(i);
    const list = clusters.get(r);
    if (list) list.push(c);
    else clusters.set(r, [c]);
  });
  const out: Candidate[] = [];
  for (const list of clusters.values()) out.push(list.length === 1 ? list[0]! : mergeCluster(list));
  return out;
}

function mergeCluster(list: Candidate[]): Candidate {
  const top = list.reduce((a, b) => (b.importance > a.importance ? b : a));
  const mLat = list.reduce((s, c) => s + c.lat, 0) / list.length;
  const mLng = list.reduce((s, c) => s + c.lng, 0) / list.length;
  const nodes = list.filter((c) => c.isNode);
  const pool = top.kind !== 'rua' && nodes.length ? nodes : list;
  const anchor = pool.reduce((a, b) =>
    haversineM(mLat, mLng, b.lat, b.lng) < haversineM(mLat, mLng, a.lat, a.lng) ? b : a,
  );
  const key = nameKey(top.name);
  const alts = new Set<string>();
  for (const c of list) for (const a of [c.name, ...c.alts]) if (nameKey(a) !== key) alts.add(a);
  return {
    ...top,
    lat: anchor.lat,
    lng: anchor.lng,
    alts: [...alts],
    street: top.street ?? list.find((c) => c.street)?.street ?? null,
    roadRank: Math.max(...list.map((c) => c.roadRank)),
  };
}

// ---------------------------------------------------------------------------------------------
// Bairro and city lookup (point in polygon over boundary relations)
// ---------------------------------------------------------------------------------------------

export interface Area {
  name: string;
  level: number;
  /** Flat [x1, y1, x2, y2, ...] segments of every outer and inner member way (lng, lat). */
  segs: Float64Array;
  bbox: [number, number, number, number];
  /** Segment offsets (into segs, step 4) per latitude band of BAND_DEG, for the crossing test. */
  bands: Map<number, number[]>;
}

const BAND_DEG = 0.002;

export function areaOf(el: OsmElement): Area | null {
  if (!el.members || !el.tags?.name) return null;
  const segs: number[] = [];
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const m of el.members) {
    if (m.type !== 'way' || !m.geometry || (m.role !== 'outer' && m.role !== 'inner')) continue;
    const g = m.geometry;
    for (let i = 1; i < g.length; i++) {
      segs.push(g[i - 1]!.lon, g[i - 1]!.lat, g[i]!.lon, g[i]!.lat);
    }
    for (const p of g) {
      w = Math.min(w, p.lon);
      e = Math.max(e, p.lon);
      s = Math.min(s, p.lat);
      n = Math.max(n, p.lat);
    }
  }
  if (!segs.length) return null;
  const bands = new Map<number, number[]>();
  for (let i = 0; i < segs.length; i += 4) {
    const lo = Math.floor(Math.min(segs[i + 1]!, segs[i + 3]!) / BAND_DEG);
    const hi = Math.floor(Math.max(segs[i + 1]!, segs[i + 3]!) / BAND_DEG);
    for (let b = lo; b <= hi; b++) {
      const list = bands.get(b);
      if (list) list.push(i);
      else bands.set(b, [i]);
    }
  }
  return {
    name: cleanName(el.tags.name),
    level: Number(el.tags.admin_level),
    segs: Float64Array.from(segs),
    bbox: [w, s, e, n],
    bands,
  };
}

/** Even–odd crossing test over all member segments; holes and multi-part areas come out right. */
export function inArea(a: Area, lng: number, lat: number): boolean {
  const [w, s, e, n] = a.bbox;
  if (lng < w || lng > e || lat < s || lat > n) return false;
  let inside = false;
  const g = a.segs;
  for (const i of a.bands.get(Math.floor(lat / BAND_DEG)) ?? []) {
    const x1 = g[i]!;
    const y1 = g[i + 1]!;
    const x2 = g[i + 2]!;
    const y2 = g[i + 3]!;
    if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

/**
 * A point inside the area for its label: the vertex centroid when it falls inside, else the inside
 * point of a 15 × 15 grid over the bbox nearest that centroid (concave or multi-part bairros).
 */
export function representativePoint(a: Area): { lat: number; lng: number } {
  let sx = 0;
  let sy = 0;
  const g = a.segs;
  for (let i = 0; i < g.length; i += 4) {
    sx += g[i]!;
    sy += g[i + 1]!;
  }
  const cx = sx / (g.length / 4);
  const cy = sy / (g.length / 4);
  if (inArea(a, cx, cy)) return { lat: cy, lng: cx };
  const [w, s, e, n] = a.bbox;
  let best: { lat: number; lng: number } | null = null;
  let bestD = Infinity;
  for (let i = 0; i < 15; i++)
    for (let j = 0; j < 15; j++) {
      const x = w + ((e - w) * (i + 0.5)) / 15;
      const y = s + ((n - s) * (j + 0.5)) / 15;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < bestD && inArea(a, x, y)) {
        bestD = d;
        best = { lat: y, lng: x };
      }
    }
  return best ?? { lat: cy, lng: cx };
}

/** Bairro centres (place nodes) used when no boundary polygon contains the point. */
export interface BairroPoint {
  name: string;
  lat: number;
  lng: number;
}

/** Nearest bairro centre within this distance names the point's bairro (approximate). */
export const BAIRRO_NEAREST_M = 1200;

/** Short form of the city for the detail line. */
const CITY_SHORT: Record<string, string> = { Cuiabá: 'Cuiabá', 'Várzea Grande': 'Várzea Grande' };

export function detailFor(
  c: Candidate,
  bairros: Area[],
  cities: Area[],
  bairroPoints: BairroPoint[],
): string | null {
  if (c.kind === 'cidade') return null;
  const city = cities.find((a) => inArea(a, c.lng, c.lat))?.name ?? null;
  let bairro: string | null = null;
  if (c.kind !== 'bairro') {
    bairro = bairros.find((a) => inArea(a, c.lng, c.lat))?.name ?? null;
    if (!bairro) {
      let best = BAIRRO_NEAREST_M;
      for (const b of bairroPoints) {
        if (Math.abs(b.lat - c.lat) > 0.012) continue;
        const d = haversineM(c.lat, c.lng, b.lat, b.lng);
        if (d < best) {
          best = d;
          bairro = b.name;
        }
      }
    }
  }
  const cityPart = city ? (CITY_SHORT[city] ?? city) : null;
  const first =
    bairro && nameKey(bairro) !== nameKey(c.name) ? bairro : c.kind === 'rua' ? null : c.street;
  if (first && cityPart) return `${first}, ${cityPart}`;
  return first ?? cityPart;
}

// ---------------------------------------------------------------------------------------------
// Build (pure given the Overpass response)
// ---------------------------------------------------------------------------------------------

export interface BuildResult {
  places: PlaceInput[];
  countsByKind: Record<PlaceKind, number>;
  candidates: number;
  osmBase: string;
}

export function buildPlaces(resp: {
  elements: OsmElement[];
  osm3s?: { timestamp_osm_base?: string };
}): BuildResult {
  const areas = resp.elements.flatMap((el) => {
    const a = areaOf(el);
    return a ? [a] : [];
  });
  const cities = areas.filter((a) => a.level === 8);
  // Smallest boundary first so a level-10 bairro wins over a level-9 district.
  const bairros = areas.filter((a) => a.level >= 9).sort((a, b) => b.level - a.level);
  const inBbox = (lat: number, lng: number) => lat >= S && lat <= N && lng >= W && lng <= E;
  const cands = resp.elements
    .filter((el) => !el.members)
    .flatMap((el) => {
      const c = toCandidate(el);
      return c && inBbox(c.lat, c.lng) ? [c] : [];
    });
  // Bairros mapped only as boundary relations (most of Cuiabá's) become places too; dedupe merges
  // them with a same-name place node, which keeps the node's point.
  for (const a of bairros) {
    const p = representativePoint(a);
    if (!inBbox(p.lat, p.lng)) continue;
    cands.push({
      osm: `r:${a.name}`,
      name: a.name,
      alts: [],
      kind: 'bairro',
      importance: a.level === 9 ? 70 : 75,
      lat: p.lat,
      lng: p.lng,
      street: null,
      isNode: false,
      roadRank: 0,
    });
  }
  const merged = dedupe(cands);
  const bairroPoints = merged
    .filter((c) => c.kind === 'bairro')
    .map((c) => ({ name: c.name, lat: c.lat, lng: c.lng }));
  const places: PlaceInput[] = merged.map((c) => ({
    name: c.name,
    kind: c.kind,
    importance: c.importance,
    detail: detailFor(c, bairros, cities, bairroPoints),
    lat: c.lat,
    lng: c.lng,
    alts: c.alts,
  }));
  // Spatial order keeps coordinate deltas small.
  const key = (p: PlaceInput) =>
    hilbert(
      Math.round(((p.lng - W) / (E - W)) * 65535),
      Math.round(((p.lat - S) / (N - S)) * 65535),
    );
  places.sort((a, b) => key(a) - key(b));
  const countsByKind = Object.fromEntries(PLACE_KINDS.map((k) => [k, 0])) as Record<
    PlaceKind,
    number
  >;
  for (const p of places) countsByKind[p.kind]++;
  return {
    places,
    countsByKind,
    candidates: cands.length,
    osmBase: resp.osm3s?.timestamp_osm_base ?? '',
  };
}

/** Streets below tertiary go to the second file, fetched only when the first has no good match. */
export const MINOR_STREET_IMPORTANCE = 45;

export function splitTiers(places: PlaceInput[]): [main: PlaceInput[], minorStreets: PlaceInput[]] {
  const isMinor = (p: PlaceInput) => p.kind === 'rua' && p.importance < MINOR_STREET_IMPORTANCE;
  return [places.filter((p) => !isMinor(p)), places.filter(isMinor)];
}

// ---------------------------------------------------------------------------------------------
// I/O
// ---------------------------------------------------------------------------------------------

const ROOT = resolve(
  dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..',
);
const CACHE_DIR = join(ROOT, '.cache', 'places');
const OUT_DIR = join(ROOT, 'public', 'data');
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
/** Retries after "at capacity", waiting 30, 60, 120 and 240 s. */
const OVERPASS_RETRIES = 4;
/** Generic, descriptive, no personal data (Overpass and FOSSGIS ask for an identifying agent). */
const USER_AGENT = 'parada-places-builder/1 (build-time OpenStreetMap extract for a bus tracker)';

async function fetchOverpass(refresh: boolean): Promise<string> {
  const key = createHash('sha1').update(OVERPASS_QUERY).digest('hex').slice(0, 10);
  const file = join(CACHE_DIR, `overpass-${key}.json`);
  if (!refresh) {
    try {
      const text = await readFile(file, 'utf8');
      console.log(`overpass: cache hit ${file}`);
      return text;
    } catch {
      /* miss */
    }
  }
  const t0 = Date.now();
  let text: string;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(OVERPASS_URL, {
      method: 'POST',
      headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: OVERPASS_QUERY }).toString(),
      signal: AbortSignal.timeout(400_000),
    });
    text = await res.text();
    if (res.ok) break;
    // 429 and 502/504 mean "at capacity": the server asks for exponential backoff.
    const busy = res.status === 429 || res.status === 502 || res.status === 504;
    if (!busy || attempt >= OVERPASS_RETRIES)
      throw new Error(`Overpass HTTP ${res.status}: ${text.slice(0, 300)}`);
    const wait = 30_000 * 2 ** attempt;
    console.log(
      `overpass: HTTP ${res.status}, retry ${attempt + 1}/${OVERPASS_RETRIES} in ${wait / 1000} s`,
    );
    await new Promise((r) => setTimeout(r, wait));
  }
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, text);
  console.log(`overpass: ${text.length} bytes in ${Date.now() - t0} ms`);
  return text;
}

async function writeAtomic(path: string, content: string): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, content);
  await rename(tmp, path);
}

const MIN_PLACES = 5000;

async function main(): Promise<void> {
  const resp = JSON.parse(await fetchOverpass(process.argv.includes('--refresh'))) as {
    elements: OsmElement[];
    osm3s?: { timestamp_osm_base?: string };
  };
  const built = buildPlaces(resp);
  if (built.places.length < MIN_PLACES)
    throw new Error(`only ${built.places.length} places (< ${MIN_PLACES}); keeping the old file`);
  const meta = { builtAt: new Date().toISOString(), osmBase: built.osmBase };
  const [main, minor] = splitTiers(built.places);
  console.log(
    `${built.places.length} places from ${built.candidates} candidates, ${resp.elements.length} elements; OSM ${built.osmBase}`,
  );
  console.log(`  by kind: ${JSON.stringify(built.countsByKind)}`);
  for (const [file, list] of [
    ['places.json', main],
    ['places-ruas.json', minor],
  ] as const) {
    const text = JSON.stringify(encodePlaces(list, meta));
    await writeAtomic(join(OUT_DIR, file), text);
    const gz = gzipSync(text, { level: 9 }).length;
    console.log(`  ${file}: ${list.length} places, ${Buffer.byteLength(text)} B raw, ${gz} B gzip`);
  }
}

// ---------------------------------------------------------------------------------------------
// Walking-route evaluation (pnpm places --avaliar-caminhada): evidence for docs/como-chegar-dados.md
// ---------------------------------------------------------------------------------------------

type Pt = { lat: number; lng: number };

/** Five real pairs: an avenue crossing, a river bridge, two terminals, a campus. */
export const WALK_EVAL_PAIRS: { label: string; from: Pt; to: Pt; via?: Pt }[] = [
  {
    label: 'Ponto Av. Hist. Rubens de Mendonça → Pantanal Shopping (atravessa a avenida)',
    from: { lat: -15.57519, lng: -56.07315 },
    to: { lat: -15.57721, lng: -56.07185 },
  },
  {
    label: 'Museu do Rio (Porto, Cuiabá) → Léo Madeiras (Ponte Nova, VG) pela Ponte Júlio Müller',
    from: { lat: -15.61491, lng: -56.10763 },
    to: { lat: -15.61891, lng: -56.10608 },
    via: { lat: -15.61608, lng: -56.10535 },
  },
  {
    label: 'Terminal André Maggi → ponto R. Humaitá, 98 (VG)',
    from: { lat: -15.65021, lng: -56.13147 },
    to: { lat: -15.64912, lng: -56.13005 },
  },
  {
    label: 'Ponto Mal. Deodoro → Rodoviária de Cuiabá',
    from: { lat: -15.58151, lng: -56.08946 },
    to: { lat: -15.5805, lng: -56.08986 },
  },
  {
    label: 'Ponto Av. Brasília, 204 → Shopping Três Américas',
    from: { lat: -15.61127, lng: -56.07296 },
    to: { lat: -15.61203, lng: -56.07378 },
  },
];

const EVAL_UA = 'parada-walk-eval/1 (one-off evaluation for a bus tracker)';
const EVAL_INTERVAL_MS = 1100; // FOSSGIS routing: at most one request per second

/** Google encoded polyline (precision 5 or 6) → [lng, lat][]. */
function decodePolyline(str: string, precision: number): [number, number][] {
  const out: [number, number][] = [];
  const f = 10 ** precision;
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0;
      let result = 0;
      let b: number;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d;
      else lng += d;
    }
    out.push([lng / f, lat / f]);
  }
  return out;
}

/** Distance in metres from p to the nearest segment of the line (local equirectangular frame). */
function minDistToLine(p: Pt, line: [number, number][]): number {
  const kx = Math.cos((p.lat * Math.PI) / 180) * 111_195;
  const ky = 111_195;
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1]![0] - p.lng) * kx;
    const ay = (line[i - 1]![1] - p.lat) * ky;
    const dx = (line[i]![0] - p.lng) * kx - ax;
    const dy = (line[i]![1] - p.lat) * ky - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

interface EvalRow {
  distanceM: number;
  snapM: number;
  ms: number;
  bytes: number;
  gzipBytes: number;
  line: [number, number][];
}

async function timedText(url: string): Promise<{ text: string; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(url, {
    headers: { 'User-Agent': EVAL_UA },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
  return { text, ms: Math.round(performance.now() - t0) };
}

async function osrmFoot(a: Pt, b: Pt): Promise<EvalRow> {
  const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=polyline&steps=false`;
  const { text, ms } = await timedText(url);
  const j = JSON.parse(text) as {
    routes: { distance: number; geometry: string }[];
    waypoints: { distance: number }[];
  };
  const r = j.routes[0]!;
  return {
    distanceM: r.distance,
    snapM: j.waypoints.reduce((s, w) => s + w.distance, 0),
    ms,
    bytes: Buffer.byteLength(text),
    gzipBytes: gzipSync(text).length,
    line: decodePolyline(r.geometry, 5),
  };
}

async function valhallaPedestrian(a: Pt, b: Pt): Promise<EvalRow> {
  const json = JSON.stringify({
    locations: [
      { lat: a.lat, lon: a.lng },
      { lat: b.lat, lon: b.lng },
    ],
    costing: 'pedestrian',
    directions_type: 'none',
  });
  const { text, ms } = await timedText(
    `https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(json)}`,
  );
  const j = JSON.parse(text) as {
    trip: { summary: { length: number }; legs: { shape: string }[] };
  };
  return {
    distanceM: j.trip.summary.length * 1000,
    snapM: 0,
    ms,
    bytes: Buffer.byteLength(text),
    gzipBytes: gzipSync(text).length,
    line: decodePolyline(j.trip.legs[0]!.shape, 6),
  };
}

/** Deterministic PRNG for the detour sample. */
function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Network stops from public/data/network.json (delta-encoded 1e-5° pairs). */
async function loadStops(): Promise<Pt[]> {
  const net = JSON.parse(await readFile(join(OUT_DIR, 'network.json'), 'utf8')) as {
    s: { c: number[] };
  };
  const out: Pt[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i + 1 < net.s.c.length; i += 2) {
    x += net.s.c[i]!;
    y += net.s.c[i + 1]!;
    out.push({ lng: x / 1e5, lat: y / 1e5 });
  }
  return out;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};

async function evaluateWalking(samples: number): Promise<void> {
  const cacheFile = join(CACHE_DIR, `walk-eval-${samples}.json`);
  const log: string[] = [];
  const say = (line: string) => {
    log.push(line);
    console.log(line);
  };
  say(`# Avaliação de caminhada (${new Date().toISOString()})`);
  for (const pair of WALK_EVAL_PAIRS) {
    const straight = haversineM(pair.from.lat, pair.from.lng, pair.to.lat, pair.to.lng);
    say(`\n## ${pair.label}: reta ${straight.toFixed(0)} m`);
    for (const [name, run] of [
      ['OSRM foot (routing.openstreetmap.de)', osrmFoot],
      ['Valhalla pedestrian (valhalla1.openstreetmap.de)', valhallaPedestrian],
    ] as const) {
      await pause(EVAL_INTERVAL_MS);
      try {
        const r = await run(pair.from, pair.to);
        const via = pair.via
          ? `, passa a ${minDistToLine(pair.via, r.line).toFixed(0)} m da ponte`
          : '';
        say(
          `- ${name}: ${r.distanceM.toFixed(0)} m (+${r.snapM.toFixed(0)} m de encaixe), fator ${(r.distanceM / straight).toFixed(2)}, ${r.line.length} pontos, ${r.bytes} B (${r.gzipBytes} B gzip), ${r.ms} ms${via}`,
        );
      } catch (e) {
        say(`- ${name}: falhou (${String(e)})`);
      }
    }
  }
  if (samples === 0) return;
  // Detour factor: stop → landmark pairs 150–1200 m apart, deterministic sample.
  const stops = await loadStops();
  const enc = JSON.parse(await readFile(join(OUT_DIR, 'places.json'), 'utf8')) as Parameters<
    typeof decodeForEval
  >[0];
  const pois = decodeForEval(enc).filter(
    (p) => p.kind !== 'rua' && p.kind !== 'bairro' && p.kind !== 'cidade',
  );
  const rnd = mulberry32(20261205);
  const ratios: number[] = [];
  const bytes: number[] = [];
  const gz: number[] = [];
  const ms: number[] = [];
  let tries = 0;
  while (ratios.length < samples && tries < samples * 50) {
    tries++;
    const poi = pois[Math.floor(rnd() * pois.length)]!;
    const near = stops.filter((st) => {
      const d = haversineM(st.lat, st.lng, poi.lat, poi.lng);
      return d >= 150 && d <= 1200;
    });
    if (!near.length) continue;
    const st = near[Math.floor(rnd() * near.length)]!;
    const straight = haversineM(st.lat, st.lng, poi.lat, poi.lng);
    await pause(EVAL_INTERVAL_MS);
    try {
      const r = await osrmFoot(st, poi);
      ratios.push((r.distanceM + r.snapM) / straight);
      bytes.push(r.bytes);
      gz.push(r.gzipBytes);
      ms.push(r.ms);
    } catch (e) {
      say(`- par falhou: ${String(e)}`);
    }
  }
  say(
    `\n## Fator de desvio: ${ratios.length} pares ponto → lugar, 150–1200 m em linha reta (OSRM foot)`,
  );
  say(
    `- fator (rota + encaixe) / reta: p25 ${pct(ratios, 0.25).toFixed(2)}, p50 ${pct(ratios, 0.5).toFixed(2)}, p75 ${pct(ratios, 0.75).toFixed(2)}, p90 ${pct(ratios, 0.9).toFixed(2)}, máx ${pct(ratios, 1).toFixed(2)}`,
  );
  say(
    `- resposta: p50 ${pct(bytes, 0.5)} B (${pct(gz, 0.5)} B gzip), p90 ${pct(bytes, 0.9)} B (${pct(gz, 0.9)} B gzip)`,
  );
  say(`- latência daqui: p50 ${pct(ms, 0.5)} ms, p90 ${pct(ms, 0.9)} ms, máx ${pct(ms, 1)} ms`);
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(cacheFile, JSON.stringify({ log, ratios, bytes, gz, ms }, null, 1));
}

function decodeForEval(enc: import('../src/plan/places-codec.ts').EncodedPlaces) {
  return decodePlaces(enc);
}

if (import.meta.main && process.argv.includes('--avaliar-caminhada')) {
  evaluateWalking(Number(process.env.AMOSTRAS ?? 40)).catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
} else if (import.meta.main) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
