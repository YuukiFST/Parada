/** GeoJSON builders for the map sources. Pure, no MapLibre import, so they stay testable and cheap. */
import type { DisplayState, Network, Sentido, Trajeto, VehicleView } from '../core/types';
import {
  displayStateOf,
  inOtherDirection,
  vehicleLine,
  vehicleSentido,
  vehicleTrajetoId as trajetoOf,
} from '../state/vehicles';
import { busIconId } from './busIcon';
// The UI's LineView needs this too; it lives in the entry so this module stays in the map chunk.
export { activeTrajetoId } from '../state/lines';
import type { DirKey } from './palette';

type Feature<G, P> = { type: 'Feature'; id?: number | string; geometry: G; properties: P };
type Point = { type: 'Point'; coordinates: [number, number] };
type LineString = { type: 'LineString'; coordinates: [number, number][] };
export type FC<G = unknown, P = Record<string, unknown>> = {
  type: 'FeatureCollection';
  features: Feature<G, P>[];
};

export const emptyFC = (): FC => ({ type: 'FeatureCollection', features: [] });

export function shapeCoords(t: Trajeto): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < t.shape.length; i += 2) out.push([t.shape[i]!, t.shape[i + 1]!]);
  return out;
}

/** A stop served by this many lines or more is a terminal or corridor stop: bigger, from zoom 11. */
export const TERMINAL_LINES = 8;

/** Distinct lines serving a stop, counted from its trajetos (network.json, no request). */
export function linesAt(net: Network, stopId: string): number {
  const lines = new Set<string>();
  for (const t of net.stopById.get(stopId)?.trajetoIds ?? []) {
    const l = net.trajetoById.get(t)?.lineId;
    if (l) lines.add(l);
  }
  return lines.size;
}

/** Every stop; `t` 1 marks a terminal (TERMINAL_LINES or more lines), drawn bigger and earlier. */
export function stopsFC(net: Network): FC<Point> {
  return {
    type: 'FeatureCollection',
    features: net.stops.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      properties: { id: s.id, nome: s.nome, t: linesAt(net, s.id) >= TERMINAL_LINES ? 1 : 0 },
    })),
  };
}

export interface VehicleProps {
  id: string;
  /**
   * Label: the line number ("~" prefix when inferred), never the fleet number (owner, 2026-12-15):
   * the selected bus always, written on its roof; with a line selected, nothing else; on the home
   * map every bus with a line. A bus with no line has none.
   */
  n: string;
  /** Image id of the full-size drawing (busIcon.ts); the layer adds "-s" far out. */
  i: string;
  b: number; // rotation in degrees for a long bus; -1 for the non-rotated token
  st: DisplayState;
  s: number; // 1 = stale
  u: number; // 1 = no line, reported or inferred
  p: number; // 1 = line inferred by the engine ("provável": dashed marker, "~" label)
  c: DirKey; // colour key: the direction when focused, 'unico' (ink) otherwise, 'none' grey
  o: number; // 1 = off its trajeto: dashed ring under the bus
  sel: number; // 1 = selected vehicle
  /** 1 = the selected bus is seen to be moving: a beam ahead of it (set by the controller). */
  mv?: number;
  /**
   * Label rule: 2 = always drawn (the selected bus); 0 = competes from the label zoom on.
   */
  must: number;
  /** Label placement priority, lower first: selected 0, focused 1, other line 2, no line 3. */
  lp: number;
  /**
   * 1 = the open line's other direction (owner, 2026-12-05): a small neutral marker with no label,
   * so only the selected direction's buses compete. Tapping one switches the line view to `t`.
   */
  dim: number;
  /** The bus's trajeto (engine), for that switch. */
  t: string;
}

/** Colour key of a direction: IDA and VOLTA have their own hue, a circular line the neutral one. */
export const dirKey = (s: Sentido | null | undefined): DirKey =>
  s === 'ida' ? 'ida' : s === 'volta' ? 'volta' : 'unico';

/** Trajeto a bus is drawn on, and its direction: one rule shared with the views (`state/vehicles`). */
export { displayStateOf, vehicleSentido, vehicleTrajetoId as trajetoOf } from '../state/vehicles';

/** What the map has selected: colour (direction hues) goes to that selection's buses only. */
export interface MapFocus {
  lineId: string | null;
  selectedId: string | null;
  stopId?: string | null;
}

// Label strings are reused frame to frame instead of rebuilt for 450 buses.
const labels = new Map<string, string>();
const label = (prefix: string, s: string): string => {
  const k = prefix + '|' + s;
  let out = labels.get(k);
  if (out === undefined) labels.set(k, (out = prefix + s));
  return out;
};

/**
 * One feature per bus. Filters to one line (reported or inferred) when lineId is set; display
 * only, the engine keeps the whole fleet. MapLibre serialises the data, so objects are not reused.
 *
 * Marker by display state: `on-route` a solid long bus; `uncertain` the ink token (direction not
 * known); `off-route` the bus at its reported position with a dashed ring; `unassigned` grey;
 * `stale` hollow. With nothing selected every bus with a line is ink; the direction hues appear
 * on the selected line's buses, the selected bus, and the buses whose trajeto serves the selected
 * stop.
 */
export function vehiclesFC(
  net: Network,
  views: VehicleView[],
  lineId: string | null,
  selectedId: string | null,
  stopId: string | null = null,
  /** The emphasised direction of the open line; buses of the other one are dimmed. */
  activeSentido: Sentido | null = null,
): FC<Point, VehicleProps> {
  const stopTrajetos = stopId ? net.stopById.get(stopId)?.trajetoIds : undefined;
  const features: Feature<Point, VehicleProps>[] = [];
  for (const v of views) {
    const f = v.fix;
    const vl = vehicleLine(net, v);
    if (lineId && vl.lineId !== lineId) continue;
    const st = displayStateOf(v);
    const unassigned = vl.kind === 'none';
    const inferred = vl.kind === 'inferred';
    const sel = f.id === selectedId;
    const tid = trajetoOf(v);
    const focused = sel || !!lineId || (!!tid && !!stopTrajetos?.includes(tid));
    const sentido = vehicleSentido(net, v);
    const dim = !sel && !!lineId && inOtherDirection(net, v, activeSentido);
    const c: DirKey =
      dim || unassigned || st === 'unassigned'
        ? 'none'
        : // Off route on the feed's own trajeto, the engine could not check its direction label:
          // no direction hue (an engine-inferred trajeto keeps its hue).
          !focused || st === 'uncertain' || (st === 'off-route' && !v.inferredTrajetoId)
          ? 'unico'
          : dirKey(sentido);
    const long = st !== 'uncertain' && v.bearingDeg !== null;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [v.lng, v.lat] },
      properties: {
        id: f.id,
        // With a line selected every bus on screen is that line: no labels there but the
        // selected bus's. On the home map, line numbers (planner ruling, R1). The fleet number is
        // never shown: riders know a bus by its line (owner, 2026-12-15).
        n:
          dim || unassigned || (lineId && !sel)
            ? ''
            : inferred
              ? label('~', vl.numero ?? '')
              : (vl.numero ?? ''),
        i: busIconId(
          c,
          long ? 'h' : 'n',
          st === 'stale' ? 's' : inferred && c !== 'none' ? 'p' : 'f',
        ),
        b: long ? v.bearingDeg! : -1,
        st,
        s: st === 'stale' ? 1 : 0,
        u: unassigned ? 1 : 0,
        p: inferred ? 1 : 0,
        c,
        o: st === 'off-route' ? 1 : 0,
        sel: sel ? 1 : 0,
        must: sel ? 2 : 0,
        lp: sel ? 0 : dim ? 4 : focused ? 1 : unassigned ? 3 : 2,
        dim: dim ? 1 : 0,
        t: tid ?? '',
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** The part of a trajeto from its start to `distM`: what the open bus has already travelled. */
export function travelledFC(net: Network, trajetoId: string, distM: number): FC<LineString> {
  const t = net.trajetoById.get(trajetoId);
  if (!t || distM <= 0) return { type: 'FeatureCollection', features: [] };
  const all = shapeCoords(t);
  let i = 1;
  while (i < all.length - 1 && t.cumM[i]! < distM) i++;
  const [a, b] = [all[i - 1]!, all[i]!];
  const k = Math.min(1, (distM - t.cumM[i - 1]!) / (t.cumM[i]! - t.cumM[i - 1]! || 1));
  const end: [number, number] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const geometry: LineString = { type: 'LineString', coordinates: [...all.slice(0, i), end] };
  return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties: {} }] };
}

/** Trajetos of a line; the active one is flagged so it draws on top in full colour. */
export function routeFC(
  net: Network,
  lineId: string,
  activeTrajetoId: string | null,
): FC<LineString> {
  const line = net.lineById.get(lineId);
  const features: Feature<LineString, Record<string, unknown>>[] = [];
  for (const id of line?.trajetoIds ?? []) {
    const t = net.trajetoById.get(id);
    if (!t) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: shapeCoords(t) },
      properties: { active: t.id === activeTrajetoId ? 1 : 0, dir: dirKey(t.sentido) },
    });
  }
  // Active last so it renders above the other direction.
  features.sort((a, b) => Number(a.properties.active) - Number(b.properties.active));
  return { type: 'FeatureCollection', features };
}

/**
 * The stops of one trajeto in travel order; `end` 1 marks its first and last stop (the selected
 * direction's terminals), which the map draws bigger and at every zoom.
 */
export function routeStopsFC(net: Network, trajetoId: string | null): FC<Point> {
  const t = trajetoId ? net.trajetoById.get(trajetoId) : undefined;
  const dir = dirKey(t?.sentido);
  const features: Feature<Point, Record<string, unknown>>[] = [];
  const last = (t?.stops.length ?? 0) - 1;
  t?.stops.forEach((ts, i) => {
    const s = net.stopById.get(ts.stopId);
    if (s)
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        properties: { id: s.id, nome: s.nome, dir, end: i === 0 || i === last ? 1 : 0 },
      });
  });
  return { type: 'FeatureCollection', features };
}

/** Centre-to-centre room a line's stop dots need so the route still reads between them. */
const STOP_GAP_PX = 22;
/** Route stops never start later than this zoom, nor earlier than ROUTE_STOPS_MIN. */
export const ROUTE_STOPS_MAX = 15;
export const ROUTE_STOPS_MIN = 12;

/**
 * Zoom from which a trajeto's intermediate stops are drawn: where its median gap between
 * consecutive stops reaches STOP_GAP_PX on screen (Web Mercator metres per pixel at the line's
 * latitude), clamped to [ROUTE_STOPS_MIN, ROUTE_STOPS_MAX]. A dense urban line (stops every
 * ~250 m) starts near zoom 13.7; a sparse one earlier. The first and last stop ignore it.
 */
export function routeStopsMinZoom(net: Network, trajetoId: string | null): number {
  const t = trajetoId ? net.trajetoById.get(trajetoId) : undefined;
  if (!t || t.stops.length < 2) return ROUTE_STOPS_MIN;
  const gaps: number[] = [];
  for (let i = 1; i < t.stops.length; i++) {
    const g = t.stops[i]!.distM - t.stops[i - 1]!.distM;
    if (g > 0) gaps.push(g);
  }
  if (gaps.length === 0) return ROUTE_STOPS_MAX;
  gaps.sort((a, b) => a - b);
  const median = gaps[gaps.length >> 1]!;
  const lat = t.shape[1] ?? 0;
  const metresPerPxZ0 = 156_543.03 * Math.cos((lat * Math.PI) / 180);
  const z = Math.log2((STOP_GAP_PX * metresPerPxZ0) / median);
  return Math.min(ROUTE_STOPS_MAX, Math.max(ROUTE_STOPS_MIN, Math.round(z * 10) / 10));
}

/** Bounds of a line's trajetos, or only of `only` when given (the drawn ones). */
export function lineBounds(
  net: Network,
  lineId: string,
  only?: readonly string[],
): [[number, number], [number, number]] | null {
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  for (const id of only ?? net.lineById.get(lineId)?.trajetoIds ?? []) {
    const t = net.trajetoById.get(id);
    if (!t) continue;
    for (let i = 0; i + 1 < t.shape.length; i += 2) {
      const x = t.shape[i]!,
        y = t.shape[i + 1]!;
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    }
  }
  return Number.isFinite(w)
    ? [
        [w, s],
        [e, n],
      ]
    : null;
}
