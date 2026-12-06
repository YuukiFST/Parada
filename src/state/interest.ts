/**
 * Which buses a screen needs: what the map draws and what the feed asks the server for. Pure.
 *
 * - Nothing selected (Favoritos, Pontos, Ir para, Ajustes): the rider's favourite lines; none =
 *   no bus at all.
 * - A line: its buses. A stop: the buses of the lines serving it. A bus: its line's buses, or
 *   only that bus while it has no line (reported or inferred).
 * - Perto, with the location known: the lines serving the nearby stops listed.
 * - Linhas: the favourite lines on the map; a query of 3 or more digits that is no line number is
 *   a fleet number, asked for by `ids` (the server matches a bus's id or its fleet number), never
 *   the whole fleet (docs/dados-moveis.md).
 * - Como chegar (trip list and detail), and Perto with a destination: the lines the trip views
 *   list (`tripLines`: first legs of the shown options, the itinerary's lines, the lines that
 *   reach the destination). The endpoint chooser: the favourite lines.
 *
 * The feed subset adds, per line, a box around the line's shapes: buses with no line inside it
 * come too, so the engine can infer them onto the line (src/realtime/subset.ts).
 */
import type { Network } from '../core/types';
import { growBox, shapeBox, type Box, type Subset } from '../realtime/subset';
import type { Route } from './router';

/**
 * Metres added around a line's shapes for unlabelled buses. 300 m let 6 more bus-minutes of other
 * lines be inferred onto the requested line than with the whole fleet (recording a); 1000 m
 * matches the whole fleet (docs/dados-moveis.md, "Precisão no subconjunto").
 */
export const BOX_MARGIN_M = 1000;
/**
 * One labelled bus in this many rides along as a probe (never drawn): the engine's fleet-wide pace
 * factor needs them. Without probes ETA p90 at 10 min grew 39 s and 55 s on the two recordings;
 * with 1 in 2 no ETA or position p90 is worse (docs/dados-moveis.md).
 */
export const PROBE_EVERY = 2;

export interface Interest {
  /** Lines whose buses are drawn and fetched. */
  lines: string[];
  /** Buses drawn and fetched whatever their line. */
  ids: string[];
  /** Lines fetched but not drawn: those of stops with an active "Me avise" alert. */
  watch: string[];
  /** The feed carries the whole fleet; no screen asks for it (kept for the wire format). */
  all: boolean;
}

export interface InterestInput {
  route: Route;
  net: Network | null;
  favLines: readonly string[];
  /** Stop ids listed in Perto (empty while the location is unknown). */
  nearStops: readonly string[];
  /** Line of the followed bus (reported or inferred), null while it has none. */
  vehicleLine: string | null;
  /** The query typed in Linhas (only read there). */
  query: string;
  /** Lines the trip views ask for (src/state/trip.ts); empty outside them. */
  tripLines?: readonly string[];
  /** Lines of stops with an unfired alert (src/state/alertWatch.ts), on every screen. */
  watchLines?: readonly string[];
}

const uniq = (xs: Iterable<string>): string[] => [...new Set(xs)];
const stripZeros = (s: string): string => s.replace(/^0+(?=\d)/, '');

/**
 * The fleet number a Linhas query asks the feed for: 3 or more digits ("4114", "carro 4114") that
 * are no line's number nor its start; null otherwise ("60" and "604" ask for nothing).
 */
export function fleetQueryId(net: Network | null, query: string): string | null {
  const m = /^(?:carro\s*)?(\d{3,})$/.exec(query.trim().toLowerCase());
  if (!m || !net) return null;
  const digits = stripZeros(m[1]!);
  for (const l of net.lines) if (stripZeros(l.numero).startsWith(digits)) return null;
  return digits;
}

function linesOfStops(net: Network, stopIds: readonly string[]): string[] {
  const out = new Set<string>();
  for (const id of stopIds) {
    for (const t of net.stopById.get(id)?.trajetoIds ?? []) {
      const l = net.trajetoById.get(t)?.lineId;
      if (l) out.add(l);
    }
  }
  return [...out];
}

export function interestOf(i: InterestInput): Interest {
  const it = screenInterest(i);
  const net = i.net;
  const watch = net
    ? (i.watchLines ?? []).filter((id) => net.lineById.has(id) && !it.lines.includes(id))
    : [];
  return { ...it, watch };
}

function screenInterest(i: InterestInput): Omit<Interest, 'watch'> {
  const r = i.route;
  const net = i.net;
  const known = (ids: readonly string[]) => (net ? ids.filter((id) => net.lineById.has(id)) : []);
  switch (r.view) {
    case 'line':
      return { lines: [r.lineId], ids: [], all: false };
    case 'stop':
      return { lines: net ? linesOfStops(net, [r.stopId]) : [], ids: [], all: false };
    case 'vehicle':
      return { lines: i.vehicleLine ? [i.vehicleLine] : [], ids: [r.vehicleId], all: false };
    case 'near':
      if (r.to && i.tripLines?.length)
        return { lines: uniq(known(i.tripLines)), ids: [], all: false };
      return { lines: net ? linesOfStops(net, i.nearStops) : [], ids: [], all: false };
    case 'trip':
      return { lines: uniq(known(i.tripLines ?? [])), ids: [], all: false };
    case 'lines': {
      const car = fleetQueryId(net, i.query);
      return { lines: uniq(known(i.favLines)), ids: car ? [car] : [], all: false };
    }
    default:
      return { lines: uniq(known(i.favLines)), ids: [], all: false };
  }
}

const boxCache = new WeakMap<Network, Map<string, Box | null>>();

/** `shapeBox` grown by `BOX_MARGIN_M`, cached per network. */
export function lineBox(net: Network, lineId: string): Box | null {
  let m = boxCache.get(net);
  if (!m) boxCache.set(net, (m = new Map()));
  const hit = m.get(lineId);
  if (hit !== undefined) return hit;
  const raw = shapeBox(net, lineId);
  const box = raw ? growBox(raw, BOX_MARGIN_M) : null;
  m.set(lineId, box);
  return box;
}

/** The feed request for an interest. */
export function subsetOf(net: Network | null, it: Interest): Subset {
  if (it.all) return { lines: [], boxes: [], ids: [], all: true };
  const boxes: Box[] = [];
  if (net) {
    for (const l of it.lines) {
      const b = lineBox(net, l);
      if (b) boxes.push(b);
    }
  }
  // Watched lines travel without boxes: an alert never rests on an inferred line. Probes serve the
  // pace of a line's buses: a bus or fleet number alone travels without them.
  const lines = [...it.lines, ...it.watch];
  return lines.length
    ? { lines, boxes, ids: it.ids, probe: PROBE_EVERY }
    : { lines: [], boxes, ids: it.ids };
}
