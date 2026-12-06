/** Favourite lines and stops, persisted under one localStorage key. Pure helpers + safe storage access. */

export interface Favorites {
  lines: string[]; // line ids
  stops: string[]; // stop ids
}

export const FAVORITES_KEY = 'parada:favoritos';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const empty = (): Favorites => ({ lines: [], stops: [] });

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [];

/** Never throws: missing storage, blocked access or corrupt JSON all yield an empty list. */
export function readFavorites(storage: StorageLike | null): Favorites {
  if (!storage) return empty();
  try {
    const raw = storage.getItem(FAVORITES_KEY);
    if (!raw) return empty();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty();
    const o = parsed as Record<string, unknown>;
    return { lines: strings(o.lines), stops: strings(o.stops) };
  } catch {
    return empty();
  }
}

/** Returns false when the write failed (quota, private mode, blocked storage). */
export function writeFavorites(storage: StorageLike | null, fav: Favorites): boolean {
  if (!storage) return false;
  try {
    storage.setItem(FAVORITES_KEY, JSON.stringify(fav));
    return true;
  } catch {
    return false;
  }
}

/** Adds the id at the front, or removes it when present. */
export function toggleId(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [id, ...list];
}

export function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
