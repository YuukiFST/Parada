/**
 * Persistence of the engine's learned speed model in localStorage.
 *
 * Stored as { v, k, at, m }: `v` is this wrapper's version, `k` identifies the network the model
 * was learned on (the data file and its GTFS version), `m` is the engine's own export. A record with a
 * different `v` or `k`, or older than MODEL_MAX_AGE_MS, is discarded; the engine additionally rejects an export it cannot read.
 */
import type { StorageLike } from './favorites';

export const MODEL_KEY = 'parada:modelo';
export const MODEL_STORE_VERSION = 1;
export const SAVE_EVERY_MS = 60_000;
/** The engine halves what it learned every 24 h: after a week nothing useful is left of it. */
export const MODEL_MAX_AGE_MS = 7 * 86_400_000;

interface Record_ {
  v: number;
  k: string;
  at: number;
  m: string;
}

export interface ModelEngine {
  exportModel(): string;
  importModel(json: string): void;
}

export function readModel(storage: StorageLike | null, networkKey: string, now = 0): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(MODEL_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<Record_>;
    if (r.v !== MODEL_STORE_VERSION || r.k !== networkKey || typeof r.m !== 'string') return null;
    if (typeof r.at !== 'number' || now - r.at > MODEL_MAX_AGE_MS) return null;
    return r.m;
  } catch {
    return null;
  }
}

export function writeModel(
  storage: StorageLike | null,
  networkKey: string,
  m: string,
  now: number,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(
      MODEL_KEY,
      JSON.stringify({ v: MODEL_STORE_VERSION, k: networkKey, at: now, m } satisfies Record_),
    );
    return true;
  } catch {
    return false; // quota or blocked storage: the model simply is not kept
  }
}

/**
 * Restores the model now, then saves it at most once per SAVE_EVERY_MS while running and on every
 * page hide. Returns a stop function.
 */
export function persistModel(
  eng: ModelEngine,
  storage: StorageLike | null,
  networkKey: string,
  now: () => number = Date.now,
): { flush(): void; stop(): void } {
  const saved = readModel(storage, networkKey, now());
  if (saved) eng.importModel(saved);
  let lastJson = saved ?? '';
  let lastAt = now();
  const save = (force: boolean) => {
    const t = now();
    if (!force && t - lastAt < SAVE_EVERY_MS) return;
    lastAt = t;
    const json = eng.exportModel();
    if (json === lastJson) return;
    if (writeModel(storage, networkKey, json, t)) lastJson = json;
  };
  const timer = setInterval(() => save(false), SAVE_EVERY_MS);
  const onHide = () => {
    if (document.visibilityState === 'hidden') save(true);
  };
  const onPageHide = () => save(true);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onHide);
    addEventListener('pagehide', onPageHide);
  }
  return {
    flush: () => save(true),
    stop() {
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onHide);
        removeEventListener('pagehide', onPageHide);
      }
    },
  };
}
