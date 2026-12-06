import { describe, expect, it } from 'vitest';
import { browserSaveData, readSaverPref, SAVER_KEY, saverFrom } from './saver';

const store = (v: string | null) => ({
  getItem: (k: string) => (k === SAVER_KEY ? v : null),
  setItem: () => undefined,
});

describe('data saver', () => {
  it("follows the browser's flag until the rider chooses", () => {
    expect(saverFrom(null, false)).toBe(false);
    expect(saverFrom(null, true)).toBe(true);
    expect(saverFrom('off', true)).toBe(false);
    expect(saverFrom('on', false)).toBe(true);
  });

  it('reads the stored choice, ignores junk and blocked storage', () => {
    expect(readSaverPref(store('1'))).toBe('on');
    expect(readSaverPref(store('0'))).toBe('off');
    expect(readSaverPref(store('x'))).toBeNull();
    expect(readSaverPref(null)).toBeNull();
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => undefined,
    };
    expect(readSaverPref(throwing)).toBeNull();
  });

  it('reads navigator.connection.saveData', () => {
    expect(browserSaveData({ connection: { saveData: true } })).toBe(true);
    expect(browserSaveData({ connection: {} })).toBe(false);
    expect(browserSaveData({})).toBe(false);
    expect(browserSaveData(null)).toBe(false);
  });
});
