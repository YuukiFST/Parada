/** Map colours, read from the CSS tokens (src/ui/styles/tokens.css) so panel and map never drift. */

export type DirKey = 'ida' | 'volta' | 'unico' | 'none';
export const DIR_KEYS: readonly DirKey[] = ['ida', 'volta', 'unico', 'none'];

export interface MapPalette {
  dir: Record<DirKey, string>;
  /** The open line's route and ridden legs: `--map-route-*`, a deeper shade of `dir`. */
  route: Record<DirKey, string>;
  casing: string;
  halo: string;
  text: string;
  /** Bairro names on the map: `--map-place`, else the map ink. */
  place: string;
  /** Selected-stop target; `--map-selected` when the tokens define it, else the map text ink. */
  selected: string;
  stopFill: string;
  stopStroke: string;
  glass: string;
  user: string;
  /** Walking legs of "Como chegar": `--map-walk` (plan.css), else the map ink. */
  walk: string;
}

/** Resolved once per style load: the theme attribute or media query has settled by then. */
export function readPalette(root: Element = document.documentElement): MapPalette {
  const cs = getComputedStyle(root);
  const v = (name: string) => cs.getPropertyValue(name).trim() || '#808080';
  return {
    dir: {
      ida: v('--dir-ida'),
      volta: v('--dir-volta'),
      unico: v('--dir-unico'),
      none: v('--dir-none'),
    },
    route: {
      ida: cs.getPropertyValue('--map-route-ida').trim() || v('--dir-ida'),
      volta: cs.getPropertyValue('--map-route-volta').trim() || v('--dir-volta'),
      unico: cs.getPropertyValue('--map-route-unico').trim() || v('--dir-unico'),
      none: v('--dir-none'),
    },
    casing: v('--map-casing'),
    halo: v('--map-halo'),
    text: v('--map-text'),
    place: cs.getPropertyValue('--map-place').trim() || v('--map-text'),
    selected: cs.getPropertyValue('--map-selected').trim() || v('--map-text'),
    stopFill: v('--map-stop-fill'),
    stopStroke: v('--map-stop-stroke'),
    glass: v('--map-glass'),
    user: v('--map-user'),
    walk: cs.getPropertyValue('--map-walk').trim() || v('--map-text'),
  };
}
