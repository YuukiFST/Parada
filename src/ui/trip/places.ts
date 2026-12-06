/**
 * Places in the search field and the endpoint chooser (lazy chunk, loaded when a search field
 * gets focus). Only `places.json` is used: the minor-streets file is left out, as street names
 * and numbers are out of v1 (owner's decision, docs/DESIGN-COMO-CHEGAR.md open question 3).
 * The file is versioned by content (`?v=`), so the service worker keeps it until it changes.
 */
import { normalizeText } from '../../core/geo';
import type { SearchResult } from '../../state/search';
import { createPlaces, GOOD_MATCH, type Place } from '../../plan/places';
import { PLACE_KIND_LABEL } from '../../plan/places-codec';
import { searchIndex, toPlace, type PlaceIndex } from '../../plan/places-search';

export type { Place } from '../../plan/places';
export { OSM_ATTRIBUTION } from '../../plan/places-codec';

const version: unknown = import.meta.env.VITE_PLACES_VERSION;

const places = createPlaces({
  fetchJson: async (file) => {
    const v = typeof version === 'string' && version ? `?v=${version}` : '';
    const res = await fetch(`${import.meta.env.BASE_URL}data/${file}${v}`);
    if (!res.ok) throw new Error(`GET data/${file}: HTTP ${res.status}`);
    return res.json();
  },
});

/** Starts the index download (on focus); later calls share it. Resolves to the decoded index. */
export const preload = (): Promise<PlaceIndex> => places.load();
/** True once the index is decoded (search answers synchronously after that). */
let ready = false;
export const isReady = (): boolean => ready;
void places
  .load()
  .then(() => (ready = true))
  .catch(() => {});

/** A search result with the index's match quality (src/plan/places-search.ts, PlaceMatch). */
export type FoundPlace = Place & { quality: number };

/** Ranked places for a query, from places.json only. */
export async function findPlaces(query: string, limit = 8): Promise<FoundPlace[]> {
  const idx = await places.load();
  ready = true;
  return searchIndex(idx, query, limit).map((m) => ({ ...toPlace(m.place), quality: m.quality }));
}

export async function placeById(id: string): Promise<Place | null> {
  const idx = await places.load();
  const p = idx.places.find((x) => x.id === id);
  return p ? toPlace(p) : null;
}

/** Name for a map point: landmark ≤ 60 m, street ≤ 100 m, bairro ≤ 2 km; null otherwise. */
export const nearestName = (lat: number, lng: number) => places.nearest(lat, lng);

export const kindLabel = (p: Place): string => PLACE_KIND_LABEL[p.kind];

/** "Shopping · Jardim Aclimação". */
export const placeMeta = (p: Place): string =>
  p.detail ? `${kindLabel(p)} · ${p.detail}` : kindLabel(p);

export type PlaceHit = { kind: 'place'; place: Place; score: number };

/** Index quality at which the query names the place: every word matched, from the first. */
const NAMES_PLACE = 1;

/**
 * Places among line, stop and bus results, by the index's own match quality (so a match on an
 * alternative name such as "UFMT" or "Rodoviária de Cuiabá" counts as much as one on the name).
 * A place the query names (9) comes before lines whose name merely contains the words (10); a good
 * match ranks with stop word-prefix matches (11), a weak one with contained matches (13), each ahead
 * of the stops of the same score. Line-number (0 to 2) and fleet-number (3) matches stay first.
 */
export function mergePlaces(
  results: readonly SearchResult[],
  found: readonly (Place & { quality?: number })[],
  query: string,
): (SearchResult | PlaceHit)[] {
  const tokens = normalizeText(query).split(' ').filter(Boolean);
  // A bare number ("10", "609B") is a line number being typed: "Quadra 10" waits behind the stops.
  const lineLike = /^\d+[a-z]?$/i.test(query.trim());
  const hits: PlaceHit[] = found.map(({ quality, ...place }) => {
    if (quality !== undefined)
      return {
        kind: 'place',
        place,
        score: quality >= NAMES_PLACE && !lineLike ? 9 : quality >= GOOD_MATCH ? 11 : 13,
      };
    const words = normalizeText(place.name).split(' ');
    const prefix = tokens.every((t) => words.some((w) => w.startsWith(t)));
    return { kind: 'place', place, score: prefix ? 11 : 13 };
  });
  hits.sort((a, b) => a.score - b.score); // stable: the index's own order within a score
  const out: (SearchResult | PlaceHit)[] = [];
  let h = 0;
  for (const r of results) {
    while (h < hits.length && hits[h]!.score <= r.score && r.kind === 'stop') out.push(hits[h++]!);
    while (h < hits.length && hits[h]!.score < r.score) out.push(hits[h++]!);
    out.push(r);
  }
  while (h < hits.length) out.push(hits[h++]!);
  return out;
}
