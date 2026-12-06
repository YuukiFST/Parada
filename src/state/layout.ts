import { computed, signal } from '@preact/signals';

export type Snap = 'peek' | 'half' | 'full';

export const WIDE_QUERY = '(min-width: 900px)';
export const PANEL_WIDTH = 400;
/** Space kept above a fully expanded sheet so the map (and the status chip) stay visible. */
export const SHEET_TOP_GAP = 64;
/** Sheet content above the bar at the peek snap: the 44 px handle plus the search field or header. */
export const PEEK_PX = 176;
/** Phone: the navigation bar (--nav-h 60) plus the --edge gap under it and above it. */
export const NAV_SPACE = 76;

const wideMq = typeof matchMedia === 'function' ? matchMedia(WIDE_QUERY) : null;
const motionMq =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export const isWide = signal(wideMq?.matches ?? false);
export const reducedMotion = signal(motionMq?.matches ?? false);
export const viewportH = signal(typeof innerHeight === 'number' ? innerHeight : 800);
/** `env(safe-area-inset-top/bottom)` in px (notch, home indicator), measured at start and on resize. */
export const safeTop = signal(0);
export const safeBottom = signal(0);
export const sheetSnap = signal<Snap>('peek');

/** The bar's band at the screen foot: bar, its --edge gaps and the bottom safe area under it. */
export const navSpacePx = computed(() => NAV_SPACE + safeBottom.value);

/** The sheet runs from SHEET_TOP_GAP (below the top safe area) to the screen bottom. */
export const sheetHeightPx = computed(() =>
  Math.max(PEEK_PX + navSpacePx.value + 40, viewportH.value - SHEET_TOP_GAP - safeTop.value),
);

/** Sheet content visible above the navigation bar at snap `s`. */
export function snapPx(
  s: Snap,
  vh = viewportH.value,
  inset: { top: number; bottom: number } = { top: safeTop.value, bottom: safeBottom.value },
): number {
  const full = Math.max(PEEK_PX + 40, vh - SHEET_TOP_GAP - inset.top - NAV_SPACE - inset.bottom);
  if (s === 'full') return full;
  if (s === 'half') return Math.min(full, Math.max(PEEK_PX + 40, Math.round(vh * 0.5)));
  return PEEK_PX;
}

/** Visible sheet content in px above the bar (0 on wide layouts, where the panel sits beside the map). */
export const sheetVisiblePx = computed(() => (isWide.value ? 0 : snapPx(sheetSnap.value)));

export interface MapPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * The map's camera padding: the part of the map the rider can see. Wide: right of the side panel
 * (its 12 px inset, `--panel-w` and a 12 px gap). Phone: under the status chip and above the
 * visible sheet and the navigation bar. Every fit and follow centres inside it.
 */
export function mapPadding(l: {
  wide: boolean;
  sheetPx: number;
  navPx: number;
  safeTop: number;
}): MapPadding {
  return l.wide
    ? { top: 16, bottom: 16, left: PANEL_WIDTH + 24, right: 0 }
    : { top: SHEET_TOP_GAP + l.safeTop, bottom: l.sheetPx + l.navPx, left: 0, right: 0 };
}

/** Map camera commands from the map controls; `n` changes on every press. */
export type MapCommand = 'zoomIn' | 'zoomOut' | 'recenter';
export const mapCommand = signal<{ kind: MapCommand; n: number } | null>(null);
let commandN = 0;
export function sendMapCommand(kind: MapCommand): void {
  mapCommand.value = { kind, n: ++commandN };
}

/** Whether a meaningful part of the map is on screen. */
export const mapVisible = computed(() => isWide.value || sheetSnap.value !== 'full');

let probe: HTMLElement | null = null;
function measureSafeArea(): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
    document.body.appendChild(probe);
  }
  const cs = getComputedStyle(probe);
  safeTop.value = parseFloat(cs.paddingTop) || 0;
  safeBottom.value = parseFloat(cs.paddingBottom) || 0;
}

export function startLayout(): void {
  wideMq?.addEventListener('change', (e) => (isWide.value = e.matches));
  motionMq?.addEventListener('change', (e) => (reducedMotion.value = e.matches));
  measureSafeArea();
  addEventListener(
    'resize',
    () => {
      viewportH.value = innerHeight;
      measureSafeArea();
    },
    { passive: true },
  );
}
