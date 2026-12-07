/**
 * Wire format between the vehicles proxy (functions/api/vehicles.ts, dev server) and the client.
 *
 * Upstream: GET https://mapamtu.hopto.org/api/vehicles (~135 KB, ~310 buses, refreshed every ~16 s).
 * The proxy keeps only what the client needs, under short keys:
 *
 *   { now, stale?, updatedAt, v: [{ i, l, a, o, b, s, t, r, n, p, d, e }] }
 *
 * `now` is the proxy clock (ms epoch) at response time, so the client can estimate its own clock
 * offset. `updatedAt` is the upstream refresh instant (ms epoch). Speeds are km/h: checked against
 * the displacement between the two fixture snapshots (reported/observed m/s ≈ 3.5, i.e. ×3.6).
 *
 * Pure module: no DOM, no Node APIs. Shared by the Cloudflare Function, the Vite dev proxy and tests.
 */
import { fnvNum } from './subset.ts';

/**
 * Short key of a pattern's headsign. The upstream `patternId` is not sent: upstream numbers its
 * patterns again whenever it loads a GTFS file, so after a reload the id means another line's
 * trajeto in the client's static data. The client finds the trajeto by line and direction, and by
 * this key where a line has several in one direction (src/engine/feedTrajeto.ts).
 */
export const patternKey = (headsign: string): string =>
  (fnvNum(headsign.trim().replace(/\s+/g, ' ').toLowerCase()) % 36 ** 3)
    .toString(36)
    .padStart(3, '0');

/**
 * Bus companies: the upstream `empresa.id`, the one-letter code that travels and the name a rider
 * reads. A company not listed here travels as null and is not shown.
 */
export const COMPANIES = [
  ['vpar', 'v', 'VPAR'],
  ['rapido', 'r', 'Rápido Cuiabá'],
  ['caribus', 'b', 'Caribus'],
  ['integracao', 'i', 'Integração'],
  ['cmt', 'm', 'CMT'],
  ['uniao', 'u', 'União'],
] as const;

export interface SlimVehicle {
  i: string; // upstream vehicle id
  l: string; // fleet number (label / prefixo)
  a: number; // lat, 6 decimals
  o: number; // lon, 6 decimals
  b: number | null; // bearing deg, integer 0..359
  s: number | null; // speed km/h
  t: number; // fix time, epoch seconds (GPS clock)
  r: string | null; // route.id (routeId without it) -> lineId
  n: string | null; // route.short -> lineNumber
  p: string | null; // patternKey(headsign) when the bus has a pattern -> trajetoId
  d: 0 | 1 | null; // dir: 0 ida, 1 volta
  e?: string | null; // company code (COMPANIES)
}

export interface SlimPayload {
  now?: number;
  stale?: boolean;
  updatedAt: number;
  v: SlimVehicle[];
}

/** Payload without `now`/`stale`, as stored by the proxy cache. */
export type SlimBody = Omit<SlimPayload, 'now' | 'stale'>;

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const round6 = (x: number): number => Math.round(x * 1e6) / 1e6;

function idString(x: unknown): string | null {
  if (typeof x === 'string') return x.length > 0 && x.length <= 64 ? x : null;
  if (finite(x)) return String(x);
  return null;
}

function companyCode(x: unknown): string | null {
  const id = isObj(x) ? x.id : null;
  return COMPANIES.find((c) => c[0] === id)?.[1] ?? null;
}

/** One upstream vehicle record -> slim record, or null when unusable (no id, position or time). */
export function slimVehicle(raw: unknown): SlimVehicle | null {
  if (!isObj(raw)) return null;
  const i = idString(raw.id);
  const { lat, lon, ts } = raw;
  if (i === null || !finite(lat) || !finite(lon) || !finite(ts)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const route = isObj(raw.route) ? raw.route : null;
  const bearing = raw.bearing;
  const speed = raw.speed;
  return {
    i,
    l: idString(raw.label) ?? i,
    a: round6(lat),
    o: round6(lon),
    b: finite(bearing) ? Math.round(((bearing % 360) + 360) % 360) % 360 : null,
    s: finite(speed) && speed >= 0 ? Math.round(speed) : null,
    t: Math.round(ts),
    // `route` agrees with the pattern, the headsign and the bus's own path; `routeId` sometimes
    // still names the line of the bus's previous trip (148 recorded rows, a 319 shown as 206).
    r: (route && idString(route.id)) ?? idString(raw.routeId),
    n: route ? idString(route.short) : null,
    p:
      idString(raw.patternId) === null
        ? null
        : patternKey(typeof raw.headsign === 'string' ? raw.headsign : ''),
    d: raw.dir === 0 || raw.dir === 1 ? raw.dir : null,
    e: companyCode(raw.empresa),
  };
}

/**
 * Upstream `/api/vehicles` JSON -> slim body. Returns null when the payload is not usable
 * (wrong shape, no parsable `updatedAt`, or an upstream error with no vehicles).
 */
export function slimUpstream(raw: unknown): SlimBody | null {
  if (!isObj(raw) || !Array.isArray(raw.vehicles)) return null;
  const updatedAt =
    typeof raw.updatedAt === 'string'
      ? Date.parse(raw.updatedAt)
      : finite(raw.updatedAt)
        ? raw.updatedAt
        : NaN;
  if (!Number.isFinite(updatedAt)) return null;
  const v: SlimVehicle[] = [];
  for (const r of raw.vehicles as unknown[]) {
    const s = slimVehicle(r);
    if (s) v.push(s);
  }
  if (v.length === 0 && raw.error != null) return null;
  return { updatedAt, v };
}

/**
 * Serialise a stored body with the response-time fields, without re-encoding the vehicles:
 * `{"now":…,"stale":true,` + the stored JSON minus its leading `{`.
 */
export function stampBody(bodyJson: string, nowMs: number, stale: boolean): string {
  return `{"now":${Math.round(nowMs)},${stale ? '"stale":true,' : ''}${bodyJson.slice(1)}`;
}
