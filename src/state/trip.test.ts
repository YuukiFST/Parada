import { describe, expect, it } from 'vitest';
import {
  DESTINOS_KEY,
  LUGARES_KEY,
  RECENTS_MAX,
  pushRecent,
  readRecents,
  readSaved,
  type SavedPoint,
} from './trip';

const store = (v: Record<string, string>) => ({
  getItem: (k: string) => v[k] ?? null,
  setItem: () => {},
});
const pt = (token: string): SavedPoint => ({ name: token, lat: -15.6, lng: -56.1, token });

describe('saved places and recents on the device', () => {
  it('reads only the current schema and survives corrupt JSON', () => {
    expect(readSaved(store({ [LUGARES_KEY]: '{' }))).toEqual({});
    expect(readSaved(store({ [LUGARES_KEY]: JSON.stringify({ v: 2, casa: pt('x') }) }))).toEqual(
      {},
    );
    expect(
      readSaved(store({ [LUGARES_KEY]: JSON.stringify({ v: 1, casa: pt('x'), trabalho: 3 }) })),
    ).toEqual({
      casa: pt('x'),
    });
    expect(readSaved(null)).toEqual({});
    expect(readRecents(store({ [DESTINOS_KEY]: 'null' }))).toEqual([]);
    expect(
      readRecents(
        store({ [DESTINOS_KEY]: JSON.stringify({ v: 1, items: [pt('a'), { bad: 1 }] }) }),
      ),
    ).toEqual([pt('a')]);
  });
  it('keeps recents newest first, deduplicated, at most 5', () => {
    let list: SavedPoint[] = [];
    for (const t of ['a', 'b', 'c', 'd', 'e', 'f', 'b']) list = pushRecent(list, pt(t));
    expect(list.map((p) => p.token)).toEqual(['b', 'f', 'e', 'd', 'c']);
    expect(list).toHaveLength(RECENTS_MAX);
  });
});
