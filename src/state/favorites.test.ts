import { describe, expect, it } from 'vitest';
import {
  FAVORITES_KEY,
  readFavorites,
  toggleId,
  writeFavorites,
  type StorageLike,
} from './favorites';

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}
const throwing: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

describe('favourites store', () => {
  it('round-trips under one key', () => {
    const s = memory();
    expect(writeFavorites(s, { lines: ['1'], stops: ['9', '8'] })).toBe(true);
    expect([...s.data.keys()]).toEqual([FAVORITES_KEY]);
    expect(readFavorites(s)).toEqual({ lines: ['1'], stops: ['9', '8'] });
  });
  it('returns empty lists for missing, corrupt or malformed data', () => {
    const s = memory();
    expect(readFavorites(s)).toEqual({ lines: [], stops: [] });
    s.data.set(FAVORITES_KEY, '{nope');
    expect(readFavorites(s)).toEqual({ lines: [], stops: [] });
    s.data.set(FAVORITES_KEY, JSON.stringify({ lines: 'x', stops: [1, 'a', 'a', null] }));
    expect(readFavorites(s)).toEqual({ lines: [], stops: ['a'] });
    expect(readFavorites(null)).toEqual({ lines: [], stops: [] });
  });
  it('never throws when storage is blocked', () => {
    expect(readFavorites(throwing)).toEqual({ lines: [], stops: [] });
    expect(writeFavorites(throwing, { lines: [], stops: [] })).toBe(false);
  });
  it('toggles ids, newest first', () => {
    expect(toggleId(['a'], 'b')).toEqual(['b', 'a']);
    expect(toggleId(['b', 'a'], 'b')).toEqual(['a']);
  });
});
