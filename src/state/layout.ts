import { computed, signal } from '@preact/signals';
import { motionPref } from './prefs';

export type Snap = 'peek' | 'half' | 'full';

export const WIDE_QUERY = '(min-width: 900px)';
export const PANEL_WIDTH = 400;
/** Space kept above a fully expanded sheet so the map (and the status chip) stay visible. */
export const SHEET_TOP_GAP = 64;
/**
 * Sheet content above the bar at the peek snap until the open view is measured (`measuredPeek`):
 * the 36 px handle plus a header. Never the rule: a fixed height cut the "Favoritos" title in half
 * at 360 px when the hint above it wrapped (owner, 2026-12-06).
 */
export const PEEK_PX = 176;
/** Phone: the navigation bar (--nav-h 60) plus the --edge gap under it and above it. */
export const NAV_SPACE = 76;

const wideMq = typeof matchMedia === 'function' ? matchMedia(WIDE_QUERY) : null;
const motionMq =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export const isWide = signal(wideMq?.matches ?? false);
/** The system's `prefers-reduced-motion`. */
export const systemReducedMotion = signal(motionMq?.matches ?? false);
/** Camera eases and the sheet spring are off: Ajustes → "Reduzir animações", or the system's. */
export const reducedMotion = computed(() =>
  motionPref.value === 'auto' ? systemReducedMotion.value : motionPref.value === 'reduzir',
);
export const viewportH = signal(typeof innerHeight === 'number' ? innerHeight : 800);
/** `env(safe-area-inset-top/bottom)` in px (notch, home indicator), measured at start and on resize. */
export const safeTop = signal(0);
export const safeBottom = signal(0);
export const sheetSnap = signal<Snap>('peek');
/**
 * Snap heights measured from the open view's DOM (src/ui/Panel.tsx, `measureSnaps`), so every snap
 * ends on a content boundary (docs/DESIGN.md → Layout): peek = the handle plus the view's header
 * block (`[data-peek-end]`, else its `ViewHeader`); half = the 50 % height moved up to the top of
 * the first text line or control it would cut. null until measured (and on desktop).
 */
export const measuredPeek = signal<number | null>(null);
export const measuredHalf = signal<number | null>(null);
/**
 * Where the open view's content ends, in the same px: no snap is taller (owner, 2026-12-06: "no
 * sheet taller than its content"). null while a view loads or the rider types in a field, so the
 * field never moves under the keyboard.
 */
export const measuredContent = signal<number | null>(null);
/** Sheet content above the bar at the peek snap for the open view. */
export const peekPx = computed(() => measuredPeek.value ?? PEEK_PX);
/**
 * Height in px of the floating map card (`MapCard`) on phones, 0 when none is shown. While it is
 * shown the status chip hides (the card carries the feed's words) and the map pads under it.
 */
export const mapCardPx = signal(0);
/**
 * The card folds to one row while the sheet is at full. `mapCardPx` keeps the
 * unfolded height meanwhile, so the fold never changes the map's padding.
 */
export const mapCardFolds = signal(false);
/**
 * The folded card's height: the 44 px row, its 4 px paddings and the border until it is measured
 * (two warnings on a bus at 320 px take one more line, never hidden).
 */
export const foldedCardPx = signal(54);
/** A drag has the sheet's edge over the unfolded card: the card folds before the release. */
export const sheetOverCard = signal(false);
/** The card's height under a fully expanded sheet. */
const fullCardPx = (): number =>
  mapCardFolds.value ? Math.min(foldedCardPx.value, mapCardPx.value) : mapCardPx.value;

/** The bar's band at the screen foot: bar, its --edge gaps and the bottom safe area under it. */
export const navSpacePx = computed(() => NAV_SPACE + safeBottom.value);

/** Room kept between the map card's foot and a fully expanded sheet (--edge, 8 px, twice). */
const CARD_GAP = 16;
/**
 * Space above a fully expanded sheet, under the top safe area: SHEET_TOP_GAP, or the map card and
 * its gaps while one is shown, so the sheet never covers the card's facts row.
 */
export const sheetTopGap = (cardPx: number): number =>
  Math.max(SHEET_TOP_GAP, cardPx ? cardPx + CARD_GAP : 0);

/**
 * The sheet runs from the smallest top gap (below the top safe area) to the screen bottom. The card
 * is left out: a height that changed with it would move the sheet's edge in one frame.
 */
export const sheetHeightPx = computed(() =>
  Math.max(PEEK_PX + navSpacePx.value + 40, viewportH.value - SHEET_TOP_GAP - safeTop.value),
);

/** Sheet content above the bar with the sheet up to its top gap, whatever the content's height. */
export const roomPx = (
  vh = viewportH.value,
  inset: { top: number; bottom: number } = { top: safeTop.value, bottom: safeBottom.value },
  cardPx = mapCardPx.value,
): number =>
  Math.max(PEEK_PX + 40, vh - sheetTopGap(cardPx) - inset.top - NAV_SPACE - inset.bottom);

/** Sheet content visible above the navigation bar at snap `s`. */
export function snapPx(
  s: Snap,
  vh = viewportH.value,
  inset: { top: number; bottom: number } = { top: safeTop.value, bottom: safeBottom.value },
  measured: { peek: number | null; half: number | null; content?: number | null } = {
    peek: measuredPeek.value,
    half: measuredHalf.value,
    content: measuredContent.value,
  },
  cardPx = mapCardPx.value,
): number {
  const end = measured.content ?? Infinity;
  if (s === 'full') return Math.min(roomPx(vh, inset, fullCardPx()), end);
  // The tallest the sheet gets under the unfolded card, which peek and half keep.
  const full = Math.min(roomPx(vh, inset, cardPx), end);
  const half = Math.min(full, Math.max(PEEK_PX + 40, Math.round(vh * 0.5)));
  // A measured peek never reaches past half: the view's header is taller than half the screen.
  const peek = Math.min(measured.peek ?? PEEK_PX, half);
  if (s === 'half') {
    const h = measured.half;
    // Measured: moved up to a content boundary, or down to the next one when up would meet the
    // peek (src/ui/Panel.tsx, `measureSnaps`); never the nominal 50 %, which may cut a line.
    if (h === null) return half;
    return Math.min(full, Math.max(h, peek + 1));
  }
  return peek;
}

/** The 50 % snap before it is moved to a content boundary (what `measureSnaps` starts from). */
export function nominalHalfPx(
  vh = viewportH.value,
  inset: { top: number; bottom: number } = { top: safeTop.value, bottom: safeBottom.value },
): number {
  return snapPx('half', vh, inset, { peek: 0, half: null }, mapCardPx.value);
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
  /** `mapCardPx`: the floating card's height (phone), 0 or absent when none. */
  cardPx?: number;
}): MapPadding {
  // The card's top sits where the status chip's does (--edge 8 px below the safe area).
  const top = sheetTopGap(l.cardPx ?? 0) + l.safeTop;
  return l.wide
    ? { top: 16, bottom: 16, left: PANEL_WIDTH + 24, right: 0 }
    : { top, bottom: l.sheetPx + l.navPx, left: 0, right: 0 };
}

/** Map camera commands from the map controls; `n` changes on every press. */
export type MapCommand = 'zoomIn' | 'zoomOut' | 'recenter';
export const mapCommand = signal<{ kind: MapCommand; n: number } | null>(null);
let commandN = 0;
export function sendMapCommand(kind: MapCommand): void {
  mapCommand.value = { kind, n: ++commandN };
}

/** Map left above a short view's full snap from which the map and its controls count as shown. */
const MIN_MAP_PX = 120;
/** Whether a meaningful part of the map is on screen. */
export const mapVisible = computed(
  () =>
    isWide.value ||
    sheetSnap.value !== 'full' ||
    roomPx(undefined, undefined, fullCardPx()) - sheetVisiblePx.value >= MIN_MAP_PX,
);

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
  motionMq?.addEventListener('change', (e) => (systemReducedMotion.value = e.matches));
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
