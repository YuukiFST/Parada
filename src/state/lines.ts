/** Rider-facing names for lines: title-cased, and disambiguated where numbers repeat. */
import { displayText } from '../core/text';
import type { Line, Network } from '../core/types';

const nameCache = new WeakMap<Line, string>();
export function lineName(line: Line): string {
  let n = nameCache.get(line);
  if (n === undefined) {
    n = displayText(line.nome);
    nameCache.set(line, n);
  }
  return n;
}

const dupCache = new WeakMap<Network, Set<string>>();
/** Line numbers carried by more than one line (e.g. 409, 706, A07). */
export function duplicatedNumbers(net: Network): Set<string> {
  let s = dupCache.get(net);
  if (!s) {
    const seen = new Set<string>();
    s = new Set();
    for (const l of net.lines) {
      if (seen.has(l.numero)) s.add(l.numero);
      seen.add(l.numero);
    }
    dupCache.set(net, s);
  }
  return s;
}

/** "Praeiro ⇄ Correios 13": the directions' headsigns, used to tell same-numbered lines apart. */
export function lineDirections(net: Network, line: Line): string {
  const hs: string[] = [];
  for (const id of line.trajetoIds) {
    const h = net.trajetoById.get(id)?.headsign;
    if (h && !hs.includes(h)) hs.push(h);
  }
  return hs.join(' ⇄ ');
}

/** Trajeto the line view is showing: the requested one, else the line's first. */
export function activeTrajetoId(
  net: Network,
  lineId: string,
  trajetoId: string | undefined,
): string | null {
  const ids = net.lineById.get(lineId)?.trajetoIds ?? [];
  if (trajetoId && ids.includes(trajetoId)) return trajetoId;
  return ids[0] ?? null;
}
