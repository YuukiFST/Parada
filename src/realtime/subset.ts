/**
 * Subset requests: which buses one rider's screen needs, so the feed carries only those.
 *
 *   GET /api/vehicles?linhas=<routeId,...>&bbox=<w,s,e,n;w,s,e,n...>&ids=<vehicleId,...>&amostra=<k>
 *   GET /api/vehicles?todos=1   the whole fleet in the compact format (no current client asks)
 *
 * A bus is in the subset when its feed line is one of `linhas`, when it has no feed line and its
 * position is inside one of the `bbox` boxes (the client sends one box per requested line, around
 * that line's shapes, so the engine can still infer an unlabelled bus onto it), or when its id is
 * one of `ids` (the bus the rider follows, or a fleet number typed in Linhas: an id also matches the
 * bus's fleet number without leading zeros), or when it has a feed line and its id hashes into the
 * probe sample (`amostra=k`: one bus in k of the labelled fleet, always the same ones). The probes
 * are never drawn; they keep the engine's fleet-wide pace factor as good as with the whole fleet
 * (docs/dados-moveis.md, "Precisão no subconjunto"). A request with any of these parameters gets the compact
 * format below; a request with none gets the legacy full payload (older cached clients).
 *
 * Compact wire format (`f: 2`), one array per vehicle in a fixed order:
 *
 *   { now, stale?, updatedAt, f: 2, v: [[i, l, a, o, b, s, dt, r, n, p, d, e], ...] }
 *
 * `a`/`o` are lat/lon × 1e6 as integers (the same 6 decimals as the legacy format, no precision
 * lost), `dt` the fix time in seconds relative to `round(updatedAt / 1000)`; the other fields are
 * those of `SlimVehicle` (wire.ts).
 *
 * Pure module, shared by the Cloudflare Function, the Vite dev proxy, the client and the tests.
 */
import type { Network } from '../core/types.ts';
import type { SlimBody, SlimVehicle } from './wire.ts';

/** [west, south, east, north], degrees. */
export type Box = readonly [number, number, number, number];

export interface Subset {
  /** Feed route ids whose buses are wanted. */
  lines: readonly string[];
  /** Boxes where buses with no feed line are wanted. */
  boxes: readonly Box[];
  /** Vehicle ids wanted whatever their line. */
  ids: readonly string[];
  /** Probe sample: labelled buses whose id hash is 0 mod this (0 or absent = none). */
  probe?: number;
  /** The whole fleet (compact format). Overrides the rest. */
  all?: boolean;
}

export const MAX_LINES = 200;
export const MAX_BOXES = 200;
export const MAX_IDS = 50;
const MAX_PROBE = 64;
/** Box coordinates travel with 3 decimals (~110 m), rounded outward. */
const BOX_STEP = 1000;

const ID_RE = /^[\w.-]{1,64}$/;

/** Nothing to show (probes alone are never worth a request). */
export const isEmptySubset = (s: Subset): boolean =>
  !s.all && s.lines.length === 0 && s.ids.length === 0;

export /** Box around every shape of a line (no margin); null for a line with no shape. */
function shapeBox(net: Network, lineId: string): Box | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const tid of net.lineById.get(lineId)?.trajetoIds ?? []) {
    const sh = net.trajetoById.get(tid)?.shape;
    if (!sh) continue;
    for (let k = 0; k + 1 < sh.length; k += 2) {
      const lng = sh[k]!;
      const lat = sh[k + 1]!;
      if (lng < w) w = lng;
      if (lng > e) e = lng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
    }
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/** Box grown by `marginM` metres on every side. */
export function growBox(b: Box, marginM: number): Box {
  const dLat = marginM / 110_574;
  const midLat = (b[1] + b[3]) / 2;
  const dLng = marginM / (111_320 * Math.cos((midLat * Math.PI) / 180));
  return [b[0] - dLng, b[1] - dLat, b[2] + dLng, b[3] + dLat];
}

const down = (x: number) => Math.floor(x * BOX_STEP) / BOX_STEP;
const up = (x: number) => Math.ceil(x * BOX_STEP) / BOX_STEP;
const roundOut = (b: Box): Box => [down(b[0]), down(b[1]), up(b[2]), up(b[3])];
const boxKey = (b: Box) => b.map((x) => x.toFixed(3)).join(',');

/**
 * Query string (without `?`) of a subset, canonical: sorted, deduplicated, boxes rounded outward,
 * so the same screen always asks with the same URL. '' for an empty subset.
 */
export function subsetQuery(s: Subset): string {
  if (s.all) return 'todos=1';
  if (isEmptySubset(s)) return '';
  const lines = [...new Set(s.lines)].filter((x) => ID_RE.test(x)).sort();
  const ids = [...new Set(s.ids)].filter((x) => ID_RE.test(x)).sort();
  const boxes = [...new Set(s.boxes.map((b) => boxKey(roundOut(b))))].sort();
  const parts: string[] = [];
  if (lines.length) parts.push(`linhas=${lines.slice(0, MAX_LINES).join(',')}`);
  if (boxes.length) parts.push(`bbox=${boxes.slice(0, MAX_BOXES).join(';')}`);
  if (ids.length) parts.push(`ids=${ids.slice(0, MAX_IDS).join(',')}`);
  const k = s.probe ?? 0;
  if (Number.isInteger(k) && k > 0 && k <= MAX_PROBE) parts.push(`amostra=${k}`);
  return parts.join('&');
}

function list(raw: string | null, max: number): string[] | null {
  if (raw === null || raw === '') return [];
  const xs = raw.split(',');
  if (xs.length > max || !xs.every((x) => ID_RE.test(x))) return null;
  return xs;
}

/**
 * Subset asked for by a request's query; `null` when it carries no subset parameter (legacy full
 * payload); `'bad'` when a parameter is malformed or over its limit.
 */
export function parseSubset(params: URLSearchParams): Subset | null | 'bad' {
  if (params.get('todos') === '1') return { lines: [], boxes: [], ids: [], all: true };
  const rl = params.get('linhas');
  const rb = params.get('bbox');
  const ri = params.get('ids');
  const ra = params.get('amostra');
  if (rl === null && rb === null && ri === null && ra === null) return null;
  const lines = list(rl, MAX_LINES);
  const ids = list(ri, MAX_IDS);
  if (!lines || !ids) return 'bad';
  const probe = ra === null ? 0 : Number(ra);
  if (!Number.isInteger(probe) || probe < 0 || probe > MAX_PROBE) return 'bad';
  const boxes: Box[] = [];
  if (rb) {
    const parts = rb.split(';');
    if (parts.length > MAX_BOXES) return 'bad';
    for (const p of parts) {
      const n = p.split(',').map(Number);
      if (n.length !== 4 || !n.every(Number.isFinite)) return 'bad';
      const [w, s, e, nn] = n as [number, number, number, number];
      if (w > e || s > nn || Math.abs(s) > 90 || Math.abs(nn) > 90) return 'bad';
      if (Math.abs(w) > 180 || Math.abs(e) > 180) return 'bad';
      boxes.push([w, s, e, nn]);
    }
  }
  return probe ? { lines, boxes, ids, probe } : { lines, boxes, ids };
}

/** Membership test with the subset's lists turned into sets once. */
export function subsetMatcher(
  s: Subset,
): (v: Pick<SlimVehicle, 'i' | 'l' | 'r' | 'a' | 'o'>) => boolean {
  if (s.all) return () => true;
  const lines = new Set(s.lines);
  const ids = new Set(s.ids);
  const boxes = s.boxes;
  const k = s.probe ?? 0;
  return (v) => {
    if (ids.has(v.i) || (ids.size > 0 && ids.has(v.l.replace(/^0+(?=\d)/, '')))) return true;
    if (v.r !== null) return lines.has(v.r) || (k > 0 && fnvNum(v.i) % k === 0);
    for (const b of boxes)
      if (v.o >= b[0] && v.o <= b[2] && v.a >= b[1] && v.a <= b[3]) return true;
    return false;
  };
}

export function filterBody(body: SlimBody, s: Subset): SlimBody {
  if (s.all) return body;
  const keep = subsetMatcher(s);
  return { updatedAt: body.updatedAt, v: body.v.filter(keep) };
}

export type CompactVehicle = [
  string,
  string,
  number,
  number,
  number | null,
  number | null,
  number,
  string | null,
  string | null,
  string | null,
  0 | 1 | null,
  (string | null)?,
];

/** Compact JSON (`f: 2`) of a body, without the response-time fields. */
export function compactJson(body: SlimBody): string {
  const base = Math.round(body.updatedAt / 1000);
  const v: CompactVehicle[] = body.v.map((x) => [
    x.i,
    x.l,
    Math.round(x.a * 1e6),
    Math.round(x.o * 1e6),
    x.b,
    x.s,
    x.t - base,
    x.r,
    x.n,
    x.p,
    x.d,
    x.e ?? null,
  ]);
  return JSON.stringify({ updatedAt: body.updatedAt, f: 2, v });
}

type Obj = Record<string, unknown>;

/**
 * Compact rows back to slim objects (unvalidated: the client's `parseVehicle` validates every
 * field). Rows that are not arrays become `null` and are dropped there.
 */
export function expandCompact(updatedAt: number, rows: unknown[]): unknown[] {
  const base = Math.round(updatedAt / 1000);
  return rows.map((r): Obj | null => {
    if (!Array.isArray(r)) return null;
    const [i, l, a, o, b, s, dt, rr, n, p, d, e] = r as unknown[];
    return {
      i,
      l,
      a: typeof a === 'number' ? a / 1e6 : a,
      o: typeof o === 'number' ? o / 1e6 : o,
      b,
      s,
      t: typeof dt === 'number' ? base + dt : dt,
      r: rr,
      n,
      p,
      d,
      e,
    };
  });
}

/** FNV-1a 32-bit of a string. */
export function fnvNum(s: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
  return h >>> 0;
}

/** FNV-1a hex: the feed's ETag (same body, same tag). */
export const fnv1a = (s: string): string => fnvNum(s).toString(16).padStart(8, '0');
