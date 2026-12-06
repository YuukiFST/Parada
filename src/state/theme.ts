import { computed, effect, signal } from '@preact/signals';
import { MAP_STYLE_DARK, MAP_STYLE_LIGHT } from '../core/config';
import { safeLocalStorage } from './favorites';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'parada:tema';

function readPref(): ThemePref {
  try {
    const v = safeLocalStorage()?.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export const themePref = signal<ThemePref>(readPref());
export const systemDark = signal(mq?.matches ?? false);
export const isDark = computed(() =>
  themePref.value === 'system' ? systemDark.value : themePref.value === 'dark',
);
export const mapStyleUrl = computed(() => (isDark.value ? MAP_STYLE_DARK : MAP_STYLE_LIGHT));

/** Flips the visible theme. Landing on the system's own choice goes back to following the system. */
export function toggleTheme(): void {
  const nextDark = !isDark.value;
  setThemePref(nextDark === systemDark.value ? 'system' : nextDark ? 'dark' : 'light');
}

/** Ajustes → "Tema": "Sistema", "Claro", "Escuro"; `system` clears the stored choice. */
export function setThemePref(pref: ThemePref): void {
  themePref.value = pref;
  try {
    const s = safeLocalStorage();
    if (pref === 'system') s?.removeItem(KEY);
    else s?.setItem(KEY, pref);
  } catch {
    /* preference just won't persist */
  }
}

/** Keys left by the retired second style (docs/design/arquivo/DESIGN-TEMA-2.md); read by nothing. */
const RETIRED_KEYS = ['bau:estilo', 'bau:vidro-blur'];

export function startTheme(): void {
  mq?.addEventListener('change', (e) => (systemDark.value = e.matches));
  try {
    const s = safeLocalStorage();
    for (const k of RETIRED_KEYS) s?.removeItem(k);
  } catch {
    /* nothing reads them either way */
  }
  effect(() => {
    const root = document.documentElement;
    const pref = themePref.value;
    if (pref === 'system') delete root.dataset.theme;
    else root.dataset.theme = pref;
    // index.html ships one tag per colour scheme for the first paint; after that both carry the
    // resolved theme, so a manual choice wins over the system scheme.
    const color = isDark.value ? '#1c1e21' : '#ffffff'; // --theme-color, tokens.css
    for (const m of document.querySelectorAll('meta[name="theme-color"]'))
      m.setAttribute('content', color);
  });
}
