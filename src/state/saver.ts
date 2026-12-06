/**
 * "Economia de dados": fewer feed requests (one a minute instead of one per upstream update) and no
 * web font download. On when the rider turns it on, or by default when the browser asks to save
 * data (`navigator.connection.saveData`, the same setting that sends the `Save-Data` header).
 * The rider's own choice, once made, wins over the browser's and is kept in localStorage.
 */
import { computed, effect, signal } from '@preact/signals';
import { safeLocalStorage, type StorageLike } from './favorites';

export const SAVER_KEY = 'parada:economia';

type Pref = 'on' | 'off' | null;

export function readSaverPref(storage: StorageLike | null): Pref {
  try {
    const v = storage?.getItem(SAVER_KEY);
    return v === '1' ? 'on' : v === '0' ? 'off' : null;
  } catch {
    return null;
  }
}

/** The browser's data-saver flag (Chromium on Android exposes it; others leave it undefined). */
export function browserSaveData(
  nav: unknown = typeof navigator === 'undefined' ? null : navigator,
): boolean {
  const c = (nav as { connection?: { saveData?: unknown } } | null)?.connection;
  return c?.saveData === true;
}

/** Saver state from the stored choice and the browser flag. */
export const saverFrom = (pref: Pref, saveData: boolean): boolean =>
  pref === 'on' || (pref === null && saveData);

const storage = safeLocalStorage();
export const saverPref = signal<Pref>(readSaverPref(storage));
export const saveDataHint = signal(browserSaveData());
export const saverOn = computed(() => saverFrom(saverPref.value, saveDataHint.value));

export function setSaver(on: boolean): void {
  saverPref.value = on ? 'on' : 'off';
  try {
    storage?.setItem(SAVER_KEY, on ? '1' : '0');
  } catch {
    /* storage blocked: the choice lasts for this visit */
  }
}

/** System font stacks of tokens.css without the self-hosted Geist (no font file is fetched). */
const SYSTEM_SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const SYSTEM_MONO = "ui-monospace, 'SFMono-Regular', Menlo, monospace";

/**
 * Applies the saver to the page: the font tokens point at system fonts while it is on (an unused
 * @font-face is never downloaded). Call once at start, before the first render.
 */
export function startSaver(): void {
  const c = (navigator as { connection?: EventTarget & { saveData?: boolean } }).connection;
  c?.addEventListener?.('change', () => (saveDataHint.value = browserSaveData()));
  effect(() => {
    const st = document.documentElement.style;
    if (saverOn.value) {
      st.setProperty('--font-sans', SYSTEM_SANS);
      st.setProperty('--font-mono', SYSTEM_MONO);
    } else {
      st.removeProperty('--font-sans');
      st.removeProperty('--font-mono');
    }
  });
}
