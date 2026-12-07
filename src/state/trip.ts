/**
 * "Como chegar" state that lives in the entry chunk: the session destination, the rider's saved
 * places and recent destinations (on this device only), what the trip views ask the map and the
 * feed for, and the loaders of the two lazy chunks (planner and trip views; places search).
 * Everything that plans or draws is in those chunks (src/ui/trip/, src/plan/).
 */
import { effect, signal } from '@preact/signals';
import { safeLocalStorage, type StorageLike } from './favorites';
import { route } from './router';
import { formatEndpoint, type ChooseEnd, type Endpoint, type TripParams } from './url';

// ---------------------------------------------------------------- session destination

/**
 * The destination the rider set, for this session only (a restart starts clean; the destination
 * survives as a recent). It follows the rider into Perto and stop views until cleared.
 */
export const destination = signal<Endpoint | null>(null);

// ---------------------------------------------------------------- saved places and recents

/** A point with the name the rider saw when choosing it. Never written into a URL. */
export interface SavedPoint {
  name: string;
  lat: number;
  lng: number;
  /** The endpoint it came from (`lugar:…`, `ponto:…`, a map pick), for recents and dedup. */
  token: string;
  detail?: string;
}
export type Saved = { casa?: SavedPoint; trabalho?: SavedPoint };

export const LUGARES_KEY = 'parada:lugares';
export const DESTINOS_KEY = 'parada:destinos';
/** Recents kept on the device; Início and Buscar show `RECENTS_SHOWN`. */
export const RECENTS_MAX = 5;
export const RECENTS_SHOWN = 3;
const SCHEMA = 1;

const isPoint = (v: unknown): v is SavedPoint => {
  const o = v as SavedPoint | null;
  return (
    !!o &&
    typeof o.name === 'string' &&
    typeof o.token === 'string' &&
    Number.isFinite(o.lat) &&
    Number.isFinite(o.lng)
  );
};

/** Never throws: missing storage, another schema or corrupt JSON read as empty. */
export function readSaved(storage: StorageLike | null): Saved {
  try {
    const o = JSON.parse(storage?.getItem(LUGARES_KEY) ?? 'null') as Record<string, unknown> | null;
    if (!o || o.v !== SCHEMA) return {};
    const out: Saved = {};
    if (isPoint(o.casa)) out.casa = o.casa;
    if (isPoint(o.trabalho)) out.trabalho = o.trabalho;
    return out;
  } catch {
    return {};
  }
}

export function readRecents(storage: StorageLike | null): SavedPoint[] {
  try {
    const o = JSON.parse(storage?.getItem(DESTINOS_KEY) ?? 'null') as {
      v?: number;
      items?: unknown;
    } | null;
    if (!o || o.v !== SCHEMA || !Array.isArray(o.items)) return [];
    return o.items.filter(isPoint).slice(0, RECENTS_MAX);
  } catch {
    return [];
  }
}

/** Newest first, deduplicated by endpoint, at most `RECENTS_MAX`. Pure. */
export const pushRecent = (list: readonly SavedPoint[], p: SavedPoint): SavedPoint[] =>
  [p, ...list.filter((x) => x.token !== p.token)].slice(0, RECENTS_MAX);

const storage = safeLocalStorage();
const write = (key: string, value: unknown) => {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    /* quota or blocked storage: the session still has the value */
  }
};

export const saved = signal<Saved>(readSaved(storage));
export const recents = signal<SavedPoint[]>(readRecents(storage));

export function setSaved(which: 'casa' | 'trabalho', p: SavedPoint | null): void {
  const next = { ...saved.peek() };
  if (p) next[which] = p;
  else delete next[which];
  saved.value = next;
  write(LUGARES_KEY, { v: SCHEMA, ...next });
}

export function addRecent(p: SavedPoint): void {
  const cur = recents.peek();
  if (cur[0]?.token === p.token && cur[0].name === p.name) return;
  recents.value = pushRecent(cur, p);
  write(DESTINOS_KEY, { v: SCHEMA, items: recents.value });
}

// ---------------------------------------------------------------- what the trip views ask for

/** Lines whose buses the trip views need live (first legs of the shown options, the itinerary's
 * lines, Perto's listed lines); read by `interest` (src/state/interest.ts). */
export const tripLines = signal<readonly string[]>([]);

/** One leg as the map draws it. Coordinates are flat [lng, lat, ...]. */
export type TripDrawLeg =
  | { kind: 'ride'; shape: number[]; sentido: string; estimated: boolean }
  | { kind: 'walk'; shape: number[]; routed: boolean };
export interface TripDrawPoint {
  kind: 'board' | 'alight' | 'dest' | 'origin' | 'stop';
  /** Stop id, so a tap on the map opens the stop (with the destination kept). */
  id?: string;
  lng: number;
  lat: number;
  sentido?: string;
  /** Map label ("Pegue aqui", "Desça aqui", "Partida", the destination's name). */
  label?: string;
}
export interface TripDraw {
  legs: TripDrawLeg[];
  points: TripDrawPoint[];
  /** Buses drawn: only these trajetos (the itinerary's), null = the screen's lines. */
  trajetos: ReadonlySet<string> | null;
}
/** What the map draws for the open itinerary, or the destination and its stops; null = nothing. */
export const tripDraw = signal<TripDraw | null>(null);
/** Camera request: fit these [west, south, east, north] bounds; `n` changes on every request. */
export const tripFrame = signal<{ box: [number, number, number, number]; n: number } | null>(null);
let frameN = 0;
export function frameTrip(box: [number, number, number, number]): void {
  tripFrame.value = { box, n: ++frameN };
}

/** One-off sentence for the polite live region ("Opções calculadas: 3 opções", the follow cues). */
export const tripAnnounce = signal('');
/**
 * A list's result count for the app's one live region (App.tsx, StatusRegion), set by the view
 * that owns the list once it has filled in: search with places, the endpoint chooser, trip options.
 */
export const listAnnounce = signal<{ view: string; text: string } | null>(null);

// ---------------------------------------------------------------- map pick and long press

/** Map pick mode: a fixed crosshair, pan the map, confirm. `ctx` is the trip it returns to. */
export const pickMode = signal<{ end: ChooseEnd; ctx: TripParams } | null>(null);
/** A long press (or right click) on the map: the card with "Ir para cá" and "Sair daqui". */
export const pressedAt = signal<{ lat: number; lng: number } | null>(null);
/** What the trip views ask the map, set by the map controller once it mounts. */
export const mapBridge = {
  center: (): { lat: number; lng: number } | null => null,
  /**
   * Named streets in the tiles already loaded, flat [lng, lat, ...]; empty when zoomed out, where
   * the tiles name only the avenues.
   */
  streets: (): { name: string; line: number[] }[] => [],
};

// ---------------------------------------------------------------- lazy chunks

function memo<T>(load: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => {
    if (!p) {
      p = load();
      p.catch(() => (p = null));
    }
    return p;
  };
}

/** Planner, plan index and trip views: fetched when a destination is first set or opened. */
export const loadTrip = memo(() => import('../ui/trip/plan'));
export type TripModule = Awaited<ReturnType<typeof loadTrip>>;
/** Set once the trip chunk is in, so entry components can render its parts synchronously. */
export const tripModule = signal<TripModule | null>(null);
export function ensureTrip(): Promise<TripModule> {
  return loadTrip().then((m) => (tripModule.value = m));
}

/** Places search (lazy, with its index file fetched on first use): when a search field gets focus. */
export const loadPlaces = memo(() => import('../ui/trip/places'));
export type PlacesModule = Awaited<ReturnType<typeof loadPlaces>>;
export const placesModule = signal<PlacesModule | null>(null);
export function ensurePlaces(): void {
  void loadPlaces()
    .then((m) => {
      placesModule.value = m;
      return m.preload();
    })
    .catch(() => {
      /* offline before first use: lines and stops still search */
    });
}

/** Keeps the session destination in step with the URL: a view opened with `para` sets it. */
export function startTrip(): void {
  effect(() => {
    const r = route.value;
    const to = r.view === 'trip' || r.view === 'near' || r.view === 'stop' ? r.to : undefined;
    if (to && formatEndpoint(to) !== (destination.peek() && formatEndpoint(destination.peek()!)))
      destination.value = to;
    // A place's name and point live in places.json: fetch it beside the trip chunk, not after it.
    const from = r.view === 'trip' ? r.from : undefined;
    if (to?.kind === 'lugar' || from?.kind === 'lugar') ensurePlaces();
  });
}
