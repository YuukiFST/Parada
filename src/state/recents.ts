/**
 * Recently opened lines and stops ("Recentes" in Linhas, "Consultados" in Pontos;
 * docs/design/r4/LACUNAS-PONTOOS.md, 3.d). One localStorage key, newest first, at most 8 of each:
 * `{ "v": 1, "linhas": [routeId…], "pontos": [stopId…] }`. Written when a line or stop view opens
 * (`startRecents`), validated on read like favourites, unknown ids dropped once the network loads.
 *
 * Not the trip destinations: those are `recents` in src/state/trip.ts.
 */
import { effect, signal } from '@preact/signals';
import type { Network } from '../core/types';
import { network } from './app';
import { safeLocalStorage, type StorageLike } from './favorites';
import { route } from './router';

export const RECENTS_KEY = 'parada:recentes';
/** Kept per kind; Linhas shows the first 5 lines, Pontos the 8 stops. */
export const RECENTS_MAX = 8;

export interface Recents {
  v: 1;
  /** Route ids, newest first. */
  linhas: string[];
  /** Stop ids, newest first. */
  pontos: string[];
}

export type RecentKind = 'linhas' | 'pontos';

const empty = (): Recents => ({ v: 1, linhas: [], pontos: [] });
const ids = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))].slice(
        0,
        RECENTS_MAX,
      )
    : [];

/** Never throws: missing, blocked or corrupt storage, or another version, yields an empty store. */
export function readRecents(s: StorageLike | null): Recents {
  try {
    const raw = s?.getItem(RECENTS_KEY);
    if (!raw) return empty();
    const o = JSON.parse(raw) as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || o.v !== 1) return empty();
    return { v: 1, linhas: ids(o.linhas), pontos: ids(o.pontos) };
  } catch {
    return empty();
  }
}

const storage = safeLocalStorage();
export const recentViews = signal<Recents>(readRecents(storage));

function save(next: Recents): void {
  recentViews.value = next;
  try {
    storage?.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    /* the list lasts until reload */
  }
}

/** Moves `id` to the front of its list. */
export function pushRecent(kind: RecentKind, id: string): void {
  const cur = recentViews.peek();
  if (cur[kind][0] === id) return;
  save({ ...cur, [kind]: [id, ...cur[kind].filter((x) => x !== id)].slice(0, RECENTS_MAX) });
}

/** "Limpar". */
export function clearRecents(kind: RecentKind): void {
  if (recentViews.peek()[kind].length) save({ ...recentViews.peek(), [kind]: [] });
}

/** Drops ids the network does not know (a line or stop retired in a new version). */
export function pruneRecents(net: Network): void {
  const cur = recentViews.peek();
  const linhas = cur.linhas.filter((id) => net.lineById.has(id));
  const pontos = cur.pontos.filter((id) => net.stopById.has(id));
  if (linhas.length !== cur.linhas.length || pontos.length !== cur.pontos.length)
    save({ v: 1, linhas, pontos });
}

/** The line the rider had open when they went to Favoritos, marked in its list; else null. */
export const openLine = signal<string | null>(null);

let started = false;
/**
 * Records every line and stop view opened, once the network says the id exists. Started by the
 * shell with the first chunk that shows or writes recents (line, stop, Linhas, Pontos), so the
 * entry does not carry it; the effect then records the view already open. Idempotent.
 */
export function startRecents(): void {
  if (started) return;
  started = true;
  addEventListener('storage', (e: StorageEvent) => {
    if (e.key === RECENTS_KEY) recentViews.value = readRecents(storage);
  });
  effect(() => {
    const net = network.value;
    if (net) pruneRecents(net);
  });
  effect(() => {
    const r = route.value;
    if (r.view === 'line') openLine.value = r.lineId;
    else if (r.view !== 'favs') openLine.value = null;
    const net = network.value;
    if (!net) return;
    if (r.view === 'line' && net.lineById.has(r.lineId)) pushRecent('linhas', r.lineId);
    else if (r.view === 'stop' && net.stopById.has(r.stopId)) pushRecent('pontos', r.stopId);
  });
}
