/**
 * Destination search for "Como chegar": an offline OSM index loaded when the rider opens the
 * search, plus an explicit, opt-in online lookup (Photon) when the index has no match.
 *
 * Files (built by `pnpm places`, docs/como-chegar-dados.md):
 *   data/places.json       every landmark, bairro and main road (~64 kB gzip)
 *   data/places-ruas.json  minor streets (~103 kB gzip), fetched only when places.json has no good match
 */
import { MAP_BOUNDS } from '../core/config';
import { decodePlaces, type EncodedPlaces, type Place, type PlaceKind } from './places-codec';
import {
  buildPlaceIndex,
  byRank,
  nearestIn,
  searchIndex,
  toPlace,
  type NearPlace,
  type PlaceIndex,
} from './places-search';

export type { NearPlace } from './places-search';
export type { Place, PlaceKind } from './places-codec';
export { OSM_ATTRIBUTION, PLACE_KIND_LABEL } from './places-codec';

/** A first-file match at or above this quality is good enough not to fetch the minor streets. */
export const GOOD_MATCH = 0.85;

export interface PlacesDeps {
  /** GET a JSON file under data/; injected by tests. */
  fetchJson: (file: string) => Promise<unknown>;
}

const defaultDeps: PlacesDeps = {
  fetchJson: async (file) => {
    const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
    if (!res.ok) throw new Error(`GET data/${file}: HTTP ${res.status}`);
    return res.json();
  },
};

/** Share one in-flight load; forget it on failure so the next call retries. */
function memo<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      pending = load();
      pending.catch(() => {
        pending = null;
      });
    }
    return pending;
  };
}

export interface Places {
  /** Load the main index (call when the destination search opens). */
  load: () => Promise<PlaceIndex>;
  /** Ranked matches; fetches the minor-street file only when the main one has no good match. */
  search: (query: string, limit?: number) => Promise<Place[]>;
  /** Name for a map point: landmark ≤ 60 m, else street ≤ 100 m, else bairro ≤ 2 km. */
  nearest: (lat: number, lng: number) => Promise<NearPlace | null>;
  /** Whether the minor-street file is loaded (for nearest(), which never fetches it). */
  hasMinorStreets: () => boolean;
}

export function createPlaces(deps: PlacesDeps = defaultDeps): Places {
  const loadFile = (file: string) => async () =>
    buildPlaceIndex(decodePlaces((await deps.fetchJson(file)) as EncodedPlaces));
  const loadMain = memo(loadFile('places.json'));
  const loadMinor = memo(loadFile('places-ruas.json'));
  let minor: PlaceIndex | null = null;

  return {
    load: loadMain,
    hasMinorStreets: () => minor !== null,
    async search(query, limit = 8) {
      const main = searchIndex(await loadMain(), query, limit);
      if ((main[0]?.quality ?? 0) >= GOOD_MATCH && main.length >= Math.min(limit, 3))
        return main.map((m) => toPlace(m.place));
      try {
        minor = await loadMinor();
      } catch {
        // Offline or missing file: the main results are still right, just fewer.
        return main.map((m) => toPlace(m.place));
      }
      return [...main, ...searchIndex(minor, query, limit)]
        .sort(byRank)
        .slice(0, limit)
        .map((m) => toPlace(m.place));
    },
    async nearest(lat, lng) {
      const fromMain = nearestIn(await loadMain(), lat, lng);
      if (!minor || fromMain?.kind !== 'bairro') return fromMain;
      return nearestIn(minor, lat, lng) ?? fromMain;
    },
  };
}

const shared = createPlaces();

/** Ranked places for a query (accent-, case- and typo-tolerant). */
export const searchPlaces = (query: string, limit = 8): Promise<Place[]> =>
  shared.search(query, limit);
/** Name for a point chosen on the map, or null when nothing named is near. */
export const nearestPlace = (lat: number, lng: number): Promise<NearPlace | null> =>
  shared.nearest(lat, lng);
/** Start loading the index early (when the search field gets focus). */
export const preloadPlaces = (): Promise<unknown> => shared.load();

// ---------------------------------------------------------------------------------------------
// Online fallback: Photon (komoot), only on an explicit rider action
// ---------------------------------------------------------------------------------------------

/**
 * What the UI must say before an online search: the typed text leaves the device.
 * Photon's demo server terms: "You are welcome to use the API for your project as long as the
 * number of requests stay in a reasonable limit." One request per tap, never per keystroke.
 */
export const ONLINE_SEARCH = {
  provider: 'Photon (komoot)',
  endpoint: 'https://photon.komoot.io/api/',
  /** pt-BR notice for the button that triggers it. */
  notice: 'A busca online envia o texto digitado ao Photon (komoot), um serviço de terceiros.',
  attribution: '© Colaboradores do OpenStreetMap (ODbL), busca por Photon (komoot)',
  termsUrl: 'https://github.com/komoot/photon#demo-server',
} as const;

const ONLINE_TIMEOUT_MS = 5000;

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
  };
}

const PHOTON_KIND: Record<string, PlaceKind> = {
  'shop:mall': 'shopping',
  'shop:supermarket': 'mercado',
  'amenity:hospital': 'saude',
  'amenity:clinic': 'saude',
  'amenity:university': 'educacao',
  'amenity:school': 'educacao',
  'amenity:bus_station': 'terminal',
  'leisure:park': 'parque',
  'amenity:place_of_worship': 'igreja',
  'amenity:bank': 'banco',
  'tourism:hotel': 'hotel',
  'place:suburb': 'bairro',
  'place:neighbourhood': 'bairro',
  'place:city': 'cidade',
};

/** Map one Photon feature to a Place, or null when it lies outside Parada's coverage. */
export function placeFromPhoton(f: PhotonFeature): Place | null {
  const c = f.geometry?.coordinates;
  const p = f.properties;
  if (!c || !p) return null;
  const [lng, lat] = c;
  const [[w, s], [e, n]] = MAP_BOUNDS;
  if (lng < w || lng > e || lat < s || lat > n) return null;
  const address = p.street ? (p.housenumber ? `${p.street}, ${p.housenumber}` : p.street) : null;
  const name = p.name ?? address;
  if (!name) return null;
  const kind: PlaceKind =
    PHOTON_KIND[`${p.osm_key}:${p.osm_value}`] ??
    (p.osm_key === 'highway' || !p.name ? 'rua' : 'servico');
  const where = [p.name ? address : null, p.district, p.city].filter(Boolean).join(', ');
  return {
    id: `o${p.osm_type ?? ''}${p.osm_id ?? `${lat},${lng}`}`,
    name,
    kind,
    detail: where || null,
    lat,
    lng,
  };
}

/**
 * One online search, for when the local index found nothing and the rider tapped "Buscar online".
 * Sends the query text and Parada's coverage box (not the rider's position) to Photon.
 */
export async function searchOnline(
  query: string,
  limit = 8,
  fetchImpl: typeof fetch = fetch,
): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const [[w, s], [e, n]] = MAP_BOUNDS;
  const url = `${ONLINE_SEARCH.endpoint}?${new URLSearchParams({
    q,
    limit: String(limit),
    bbox: `${w},${s},${e},${n}`,
  }).toString()}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ONLINE_TIMEOUT_MS);
  let body: { features?: PhotonFeature[] };
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
    body = (await res.json()) as { features?: PhotonFeature[] };
  } finally {
    clearTimeout(timer);
  }
  return (body.features ?? []).flatMap((f) => {
    const p = placeFromPhoton(f);
    return p ? [p] : [];
  });
}
