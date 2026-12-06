/**
 * Walking legs for "Como chegar": an OSM pedestrian route from FOSSGIS's OSRM foot server when
 * the UI allows it, otherwise (or when it fails or takes over 2.5 s) a labelled estimate.
 * Evidence and policy text: docs/como-chegar-dados.md.
 */
import { haversineM } from '../core/geo';

export type LngLat = [lng: number, lat: number];
export interface WalkPoint {
  lat: number;
  lng: number;
}

/** 'rota' = a path along mapped streets; 'estimativa' = straight line × DETOUR_FACTOR. */
export type WalkSource = 'rota' | 'estimativa';

export interface WalkPath {
  distanceM: number;
  durationS: number;
  geometry: LngLat[];
  source: WalkSource;
}

import { DETOUR_FACTOR, WALK_SPEED_MPS } from './walk-params';

export { DETOUR_FACTOR, WALK_SPEED_MPS };

/** The router is skipped and the estimate used after this long. */
export const WALK_TIMEOUT_MS = 2500;

/** FOSSGIS routing terms: at most one request per second. */
const MIN_REQUEST_INTERVAL_MS = 1000;

/**
 * The third-party router and what a request reveals, for the UI's consent prompt.
 * Overridable at build time (VITE_WALK_ROUTER_URL): FOSSGIS asks apps not to hard-code it.
 */
export const WALK_ROUTING = {
  provider: 'FOSSGIS (routing.openstreetmap.de, OSRM perfil a pé)',
  endpoint:
    // `?.`: plain Node (scripts/eval) has no import.meta.env.
    (import.meta.env?.VITE_WALK_ROUTER_URL as string | undefined) ??
    'https://routing.openstreetmap.de/routed-foot/route/v1/foot/',
  /** pt-BR notice for the prompt: exactly what leaves the device. */
  notice:
    'Para traçar o caminho a pé, o Parada envia a origem e o destino deste trecho (duas coordenadas) ao servidor de rotas do FOSSGIS. Sem isso, o caminho aparece como estimativa em linha reta.',
  attribution: '© Colaboradores do OpenStreetMap (ODbL), rota a pé por FOSSGIS/OSRM',
  termsUrl: 'https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/',
} as const;

export interface WalkOptions {
  /**
   * May the two coordinates go to the routing server? Default false: the UI asks the rider (or
   * honours a saved choice) and passes true. False always yields the estimate.
   */
  online?: boolean;
  speedMps?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Injected by tests. */
  fetchImpl?: typeof fetch;
  /** Injected by tests: ms clock for the request spacing. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Straight line × DETOUR_FACTOR: offline, on failure, and for ranking many candidates. */
export function estimateWalk(from: WalkPoint, to: WalkPoint, speedMps = WALK_SPEED_MPS): WalkPath {
  const distanceM = Math.round(haversineM(from.lat, from.lng, to.lat, to.lng) * DETOUR_FACTOR);
  return {
    distanceM,
    durationS: Math.round(distanceM / speedMps),
    geometry: [
      [from.lng, from.lat],
      [to.lng, to.lat],
    ],
    source: 'estimativa',
  };
}

/** Google encoded polyline, precision 5 → [lng, lat][]. */
export function decodePolyline(str: string, precision = 5): LngLat[] {
  const out: LngLat[] = [];
  const f = 10 ** precision;
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < str.length) {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = str.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < str.length);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    result = 0;
    shift = 0;
    do {
      b = str.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < str.length);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    out.push([lng / f, lat / f]);
  }
  return out;
}

interface OsrmResponse {
  code?: string;
  routes?: { distance: number; geometry: string }[];
  waypoints?: { distance: number; location: LngLat }[];
}

/**
 * Parse an OSRM route into a WalkPath that starts and ends at the requested points: OSRM snaps
 * each end to the nearest walkable way, so the snap legs are drawn and counted too.
 */
export function walkFromOsrm(
  body: OsrmResponse,
  from: WalkPoint,
  to: WalkPoint,
  speedMps: number,
): WalkPath | null {
  const route = body.routes?.[0];
  if (body.code !== 'Ok' || !route || typeof route.distance !== 'number') return null;
  const line = decodePolyline(route.geometry);
  if (line.length < 2) return null;
  const snapM = (body.waypoints ?? []).reduce((s, w) => s + (w.distance || 0), 0);
  const geometry: LngLat[] = [[from.lng, from.lat], ...line, [to.lng, to.lat]];
  const distanceM = Math.round(route.distance + snapM);
  return { distanceM, durationS: Math.round(distanceM / speedMps), geometry, source: 'rota' };
}

const q5 = (x: number) => x.toFixed(5);

/** Recent routes by rounded endpoints, so reopening a leg costs no request. */
const routeCache = new Map<string, WalkPath>();
const ROUTE_CACHE_MAX = 32;
let nextSlotAt = 0;

/**
 * Walking path between two points. Without `online: true`, or offline, or when the router fails
 * or exceeds `timeoutMs`, returns the estimate (`source: 'estimativa'`); never throws for those.
 * Call it only for the legs of the itinerary the rider opens; rank candidates with estimateWalk.
 */
export async function walkPath(
  from: WalkPoint,
  to: WalkPoint,
  opts: WalkOptions = {},
): Promise<WalkPath> {
  const speed = opts.speedMps ?? WALK_SPEED_MPS;
  const estimate = estimateWalk(from, to, speed);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (!opts.online || offline) return estimate;

  const coords = `${q5(from.lng)},${q5(from.lat)};${q5(to.lng)},${q5(to.lat)}`;
  const cached = routeCache.get(coords);
  if (cached) {
    const durationS = Math.round(cached.distanceM / speed);
    return { ...cached, durationS };
  }

  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = opts.timeoutMs ?? WALK_TIMEOUT_MS;
  const started = now();
  // One request per second across this app instance (FOSSGIS terms); the wait counts toward the timeout.
  const wait = Math.max(0, nextSlotAt - started);
  nextSlotAt = Math.max(nextSlotAt, started) + MIN_REQUEST_INTERVAL_MS;
  if (wait >= timeoutMs) return estimate;
  if (wait > 0) await sleep(wait);

  // A plain controller, not AbortSignal.any/timeout: older Android WebViews lack them.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs - wait);
  const forward = () => ctrl.abort();
  opts.signal?.addEventListener('abort', forward, { once: true });
  const url = `${WALK_ROUTING.endpoint}${coords}?overview=full&geometries=polyline&steps=false`;
  try {
    const res = await (opts.fetchImpl ?? fetch)(url, { signal: ctrl.signal });
    if (!res.ok) return estimate;
    const path = walkFromOsrm((await res.json()) as OsrmResponse, from, to, speed);
    if (!path) return estimate;
    if (routeCache.size >= ROUTE_CACHE_MAX) routeCache.delete(routeCache.keys().next().value!);
    routeCache.set(coords, path);
    return path;
  } catch {
    if (opts.signal?.aborted) throw opts.signal.reason;
    return estimate;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', forward);
  }
}

/** Test hook: forget cached routes and the request spacing. */
export function resetWalkState(): void {
  routeCache.clear();
  nextSlotAt = 0;
}
