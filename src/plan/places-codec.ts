/**
 * Wire format of public/data/places*.json, written by scripts/places.ts and decoded here.
 * Pure (no fetch, no Vite globals) so the Node builder and the tests share it.
 *
 *   { v, b: builtAt, o: OSM data timestamp, d: detail strings (index 0 = none),
 *     n: names, t: kind index into PLACE_KINDS, i: importance 0..99, e: detail index,
 *     c: [lng, lat, ...] quantised to 1e-5°, delta-encoded, x: [[placeIndex, "alt|alt"], ...] }
 */

export const PLACES_FORMAT_VERSION = 2;
const QUANT = 1e5;

/** Order is part of the wire format: bump PLACES_FORMAT_VERSION when it changes. */
export const PLACE_KINDS = [
  'shopping',
  'mercado',
  'saude',
  'educacao',
  'governo',
  'terminal',
  'parque',
  'praca',
  'igreja',
  'esporte',
  'turismo',
  'hotel',
  'banco',
  'comercio',
  'servico',
  'bairro',
  'cidade',
  'rua',
  // Format 2 (2026-12-06): pharmacies split out of `saude` for the "Farmácias" chip.
  'farmacia',
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** pt-BR label per kind, for a result row's secondary text. */
export const PLACE_KIND_LABEL: Record<PlaceKind, string> = {
  shopping: 'Shopping',
  mercado: 'Mercado',
  saude: 'Saúde',
  educacao: 'Educação',
  governo: 'Órgão público',
  terminal: 'Terminal',
  parque: 'Parque',
  praca: 'Praça',
  igreja: 'Igreja',
  esporte: 'Esporte',
  turismo: 'Cultura e lazer',
  hotel: 'Hospedagem',
  banco: 'Banco',
  comercio: 'Comércio',
  servico: 'Serviço',
  bairro: 'Bairro',
  cidade: 'Cidade',
  rua: 'Rua',
  farmacia: 'Farmácia',
};

/**
 * Attribution the UI shows wherever a place or an OSM-derived path appears. The ODbL needs the
 * credit; FOSSGIS also asks for the "fix the map" link (docs/como-chegar-dados.md).
 */
export const OSM_ATTRIBUTION = {
  text: '© Colaboradores do OpenStreetMap (ODbL)',
  copyrightUrl: 'https://www.openstreetmap.org/copyright',
  fixTheMapUrl: 'https://www.openstreetmap.org/fixthemap',
} as const;

/** A destination the rider can pick. */
export interface Place {
  /** Stable across rebuilds while the name, kind and position (~10 m) stay the same. */
  id: string;
  name: string;
  kind: PlaceKind;
  /** Bairro (and city), or the street, when known. */
  detail: string | null;
  lat: number;
  lng: number;
}

/** A decoded place with what search needs; not part of the public result. */
export interface PlaceRecord extends Place {
  /** 0..99, higher is better known (kind, wikidata, brand). */
  importance: number;
  /** Other names from OSM (short_name, alt_name, official_name, old_name). */
  alts: string[];
}

export interface EncodedPlaces {
  v: number;
  b: string;
  o: string;
  d: string[];
  n: string[];
  t: number[];
  i: number[];
  e: number[];
  c: number[];
  x: [number, string][];
}

/** Build-side input for one place. */
export interface PlaceInput {
  name: string;
  kind: PlaceKind;
  importance: number;
  detail: string | null;
  lat: number;
  lng: number;
  alts: string[];
}

/** 53-bit FNV-1a style hash in base 36: stable, dependency-free ids. */
function hash36(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return ((h2 >>> 0) & 0x1fffff).toString(36) + (h1 >>> 0).toString(36);
}

export function placeId(kind: PlaceKind, name: string, lat: number, lng: number): string {
  return `${kind[0]}${hash36(`${kind}|${name}|${lat.toFixed(4)}|${lng.toFixed(4)}`)}`;
}

/** Encode places in the given order (the builder sorts them spatially so deltas stay small). */
export function encodePlaces(
  places: PlaceInput[],
  meta: { builtAt: string; osmBase: string },
): EncodedPlaces {
  const details = [''];
  const detailIndex = new Map<string, number>([['', 0]]);
  const enc: EncodedPlaces = {
    v: PLACES_FORMAT_VERSION,
    b: meta.builtAt,
    o: meta.osmBase,
    d: details,
    n: [],
    t: [],
    i: [],
    e: [],
    c: [],
    x: [],
  };
  let px = 0;
  let py = 0;
  places.forEach((p, k) => {
    const det = p.detail ?? '';
    let di = detailIndex.get(det);
    if (di === undefined) {
      di = details.length;
      details.push(det);
      detailIndex.set(det, di);
    }
    const x = Math.round(p.lng * QUANT);
    const y = Math.round(p.lat * QUANT);
    enc.n.push(p.name);
    enc.t.push(PLACE_KINDS.indexOf(p.kind));
    enc.i.push(Math.max(0, Math.min(99, Math.round(p.importance))));
    enc.e.push(di);
    enc.c.push(x - px, y - py);
    px = x;
    py = y;
    if (p.alts.length) enc.x.push([k, p.alts.join('|')]);
  });
  return enc;
}

export function decodePlaces(enc: EncodedPlaces): PlaceRecord[] {
  if (enc.v !== PLACES_FORMAT_VERSION)
    throw new Error(`places format ${enc.v}, expected ${PLACES_FORMAT_VERSION}`);
  const alts = new Map(enc.x);
  const out = new Array<PlaceRecord>(enc.n.length);
  let x = 0;
  let y = 0;
  for (let k = 0; k < enc.n.length; k++) {
    x += enc.c[2 * k]!;
    y += enc.c[2 * k + 1]!;
    const kind = PLACE_KINDS[enc.t[k]!] ?? 'servico';
    const name = enc.n[k]!;
    const lat = y / QUANT;
    const lng = x / QUANT;
    out[k] = {
      id: placeId(kind, name, lat, lng),
      name,
      kind,
      detail: enc.d[enc.e[k]!] || null,
      lat,
      lng,
      importance: enc.i[k]!,
      alts: alts.get(k)?.split('|') ?? [],
    };
  }
  return out;
}
