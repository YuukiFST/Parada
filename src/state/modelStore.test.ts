import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODEL_KEY, persistModel, readModel, writeModel, SAVE_EVERY_MS } from './modelStore';

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    raw: m,
  };
}

describe('model store', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('round-trips under the same network key and discards a different one', () => {
    const s = memStorage();
    writeModel(s, 'net-a', '{"v":1}', 0);
    expect(readModel(s, 'net-a')).toBe('{"v":1}');
    expect(readModel(s, 'net-b')).toBeNull();
  });

  it('discards an incompatible wrapper version and corrupt JSON', () => {
    const s = memStorage();
    s.setItem(MODEL_KEY, JSON.stringify({ v: 999, k: 'net-a', at: 0, m: '{}' }));
    expect(readModel(s, 'net-a')).toBeNull();
    s.setItem(MODEL_KEY, '{nope');
    expect(readModel(s, 'net-a')).toBeNull();
  });

  it('restores at start and saves at most once a minute', () => {
    const s = memStorage();
    writeModel(s, 'k', 'old', 0);
    let model = 'old';
    const imported: string[] = [];
    let t = 0;
    const eng = { exportModel: () => model, importModel: (j: string) => void imported.push(j) };
    const p = persistModel(eng, s, 'k', () => t);
    expect(imported).toEqual(['old']);
    model = 'new';
    t += SAVE_EVERY_MS / 2;
    vi.advanceTimersByTime(SAVE_EVERY_MS / 2);
    expect(readModel(s, 'k')).toBe('old');
    t += SAVE_EVERY_MS / 2;
    vi.advanceTimersByTime(SAVE_EVERY_MS / 2);
    expect(readModel(s, 'k')).toBe('new');
    model = 'newer';
    p.flush(); // page hide path
    expect(readModel(s, 'k')).toBe('newer');
    p.stop();
  });

  it('survives a storage that throws', () => {
    const s = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readModel(s, 'k')).toBeNull();
    expect(writeModel(s, 'k', 'x', 0)).toBe(false);
  });
});
