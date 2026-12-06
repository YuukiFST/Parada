/**
 * Ajustes (docs/design/r4/LACUNAS-PONTOOS.md, 3.b): the rider's display and map preferences, one
 * localStorage key. The theme keeps its own key (`parada:tema`, src/state/theme.ts) and the data
 * saver its own (`parada:economia`, src/state/saver.ts); both are shown in Ajustes too.
 *
 * Readers: the shell applies text size and contrast to the root element (`startPrefs`); the map
 * reads `stopsOnMap`, `otherDirection`, `followOnOpen`; `reducedMotion` (src/state/layout.ts)
 * folds in `motionPref`.
 */
import { computed, effect, signal } from '@preact/signals';
import { safeLocalStorage, type StorageLike } from './favorites';

export const PREFS_KEY = 'parada:ajustes';

/** "Tamanho do texto": root font size 100, 112.5 or 125 % (every type role is in rem). */
export type TextSize = 'normal' | 'grande' | 'maior';
/** "Contraste": `alto` raises secondary text and borders to primary ink; `auto` follows `prefers-contrast: more`. */
export type Contrast = 'auto' | 'alto';
/** "Reduzir animações": `auto` follows the system, `reduzir` turns camera eases and the sheet spring off. */
export type MotionPref = 'auto' | 'reduzir';

export interface Prefs {
  v: 1;
  textSize: TextSize;
  contrast: Contrast;
  /** "Pontos no mapa": stops from zoom 14 (terminals always). */
  stopsOnMap: boolean;
  /** "Mostrar o outro sentido": the neutral other direction of an open line. */
  otherDirection: boolean;
  /** "Seguir o ônibus ao abrir": the vehicle view's follow toggle starts on. */
  followOnOpen: boolean;
  motion: MotionPref;
}

export const DEFAULT_PREFS: Readonly<Prefs> = {
  v: 1,
  textSize: 'normal',
  contrast: 'auto',
  stopsOnMap: true,
  otherDirection: true,
  followOnOpen: true,
  motion: 'auto',
};

export const TEXT_SCALE: Record<TextSize, number> = { normal: 1, grande: 1.125, maior: 1.25 };

const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T =>
  typeof v === 'string' && (all as readonly string[]).includes(v) ? (v as T) : d;
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

/** Never throws: missing, blocked or corrupt storage yields the defaults; unknown fields are dropped. */
export function readPrefs(storage: StorageLike | null): Prefs {
  const d = DEFAULT_PREFS;
  try {
    const raw = storage?.getItem(PREFS_KEY);
    if (!raw) return { ...d };
    const o = JSON.parse(raw) as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') return { ...d };
    return {
      v: 1,
      textSize: oneOf(o.textSize, ['normal', 'grande', 'maior'], d.textSize),
      contrast: oneOf(o.contrast, ['auto', 'alto'], d.contrast),
      stopsOnMap: bool(o.stopsOnMap, d.stopsOnMap),
      otherDirection: bool(o.otherDirection, d.otherDirection),
      followOnOpen: bool(o.followOnOpen, d.followOnOpen),
      motion: oneOf(o.motion, ['auto', 'reduzir'], d.motion),
    };
  } catch {
    return { ...d };
  }
}

const storage = safeLocalStorage();
export const prefs = signal<Prefs>(readPrefs(storage));

export const textSize = computed(() => prefs.value.textSize);
export const contrast = computed(() => prefs.value.contrast);
export const stopsOnMap = computed(() => prefs.value.stopsOnMap);
export const otherDirection = computed(() => prefs.value.otherDirection);
export const followOnOpen = computed(() => prefs.value.followOnOpen);
export const motionPref = computed(() => prefs.value.motion);

/** Sets one preference and persists all of them (a failed write keeps the change for this session). */
export function setPref<K extends Exclude<keyof Prefs, 'v'>>(key: K, value: Prefs[K]): void {
  const next = { ...prefs.peek(), [key]: value };
  prefs.value = next;
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* quota or blocked storage: the preference lasts until reload */
  }
}

/** Applies text size and contrast to `<html>`: `style.fontSize` and `data-contrast="alto"`. */
export function startPrefs(): void {
  addEventListener('storage', (e: StorageEvent) => {
    if (e.key === PREFS_KEY) prefs.value = readPrefs(storage);
  });
  effect(() => {
    const root = document.documentElement;
    const scale = TEXT_SCALE[textSize.value];
    root.style.fontSize = scale === 1 ? '' : `${scale * 100}%`;
    if (contrast.value === 'alto') root.dataset.contrast = 'alto';
    else delete root.dataset.contrast;
  });
}
