/**
 * Track 1A (shared). The floating card over the map for the line and vehicle views
 * (docs/design/r4/LACUNAS-PONTOOS.md, 3.a): back, plate and the trailing actions (or the bus) on the
 * first row; the name whole on its own row; the destination; the facts in `label-13`. With the sheet
 * at full it folds to one row: plate, destination or warning, and actions; or the bus and its facts. Phone: at the top of the screen where the
 * status chip sits, which hides while the card is shown (row 2 carries the feed's words). Desktop
 * (≥ 900 px): the same structure inline at the top of the side panel.
 *
 * The heading carries `data-view-heading`, so the shell focuses it after navigation.
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import {
  foldedCardPx,
  isWide,
  mapCardFolds,
  mapCardPx,
  sheetOverCard,
  sheetSnap,
} from '../state/layout';
import { goBack } from '../state/router';
import { IconBack } from './icons';
import { mapCardSlot } from './mapCardSlot';

export interface MapCardProps {
  /** The name, on its own row and never cut. */
  title: ComponentChildren;
  /** False when `aside` already says the name (a bus with no line): kept for screen readers. */
  titleShown?: boolean;
  /** Why the positions are not live: takes the destination's place in the folded card. */
  warning?: string | null;
  /** Beside the plate: the bus and its direction (vehicle view). */
  aside?: ComponentChildren;
  /** "para Centro" under the name; two lines at most, the full text stays in the element. */
  destination?: ComponentChildren;
  /** The plate (`LineBadge big`) or `NoLineBadge big`. */
  badge?: ComponentChildren;
  /** Trailing icon buttons in order ("Horários", then the star); the last one's ink ends on the edge. */
  actions?: ComponentChildren;
  /** Row 2: live dot, counts, trip time, length, freshness words. */
  facts?: ComponentChildren;
  /** Back chevron; default true. */
  back?: boolean;
  /** False for upstream proper names, shielded from auto-translate. */
  translateTitle?: boolean;
}

function Card({
  title,
  titleShown = true,
  warning,
  aside,
  destination,
  badge,
  actions,
  facts,
  back = true,
  translateTitle = true,
}: MapCardProps) {
  const ref = useRef<HTMLElement>(null);
  const wide = isWide.value;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || wide || typeof ResizeObserver === 'undefined') return;
    // Folded, the last unfolded height stands (the folded one only until there is another).
    const measure = () => {
      const px = Math.round(el.offsetHeight);
      const isFolded = el.matches('.is-folded');
      if (isFolded) foldedCardPx.value = px;
      if (!mapCardPx.peek() || !isFolded) mapCardPx.value = px;
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => {
      ro.disconnect();
      mapCardPx.value = 0;
    };
  }, [wide]);
  const canFold = !wide && !!(aside || destination);
  useLayoutEffect(() => {
    mapCardFolds.value = canFold;
    return () => {
      mapCardFolds.value = false;
    };
  }, [canFold]);
  const folded = canFold && (sheetSnap.value === 'full' || sheetOverCard.value);
  // Folded, what leaves the screen stays for screen readers, and the heading keeps its focus. A
  // bus keeps its facts in the row; a line's warning takes the destination's place.
  const destShown = !folded || !(aside || warning);
  const dest = destination && (
    <p class={destShown ? 'map-card-dest' : 'map-card-dest sr-only'}>{destination}</p>
  );
  const factsShown = !folded || !!aside;
  const factsRow = facts && (
    <div class={`map-card-facts ${factsShown ? 'muted small' : 'sr-only'}`}>{facts}</div>
  );
  return (
    <header ref={ref} class={`map-card${wide ? ' is-inline' : ''}${folded ? ' is-folded' : ''}`}>
      <div class="map-card-row">
        {back && (
          <button
            type="button"
            class="icon-btn edge-start"
            style={{ '--ink': '8px' }}
            onClick={goBack}
            aria-label="Voltar"
          >
            <IconBack />
          </button>
        )}
        {badge}
        {aside && (
          <div class="map-card-aside">
            {aside}
            {folded && factsRow}
          </div>
        )}
        <h2
          class={folded || !titleShown ? 'sr-only' : 'map-card-title'}
          tabIndex={-1}
          data-view-heading
          translate={translateTitle ? undefined : false}
        >
          {title}
        </h2>
        {folded && !aside && warning && <p class="map-card-warn warn-text small">{warning}</p>}
        {folded && dest}
        {actions && <div class="map-card-actions">{actions}</div>}
      </div>
      {!folded && dest}
      {!(folded && aside) && factsRow}
    </header>
  );
}

/** Put it first in a view; on phones it renders in the top bar, on desktop in place. */
export function MapCard(props: MapCardProps) {
  const wide = isWide.value;
  useLayoutEffect(() => {
    if (wide) return;
    mapCardSlot.value = <Card {...props} />;
  });
  useLayoutEffect(() => {
    if (wide) return;
    return () => {
      mapCardSlot.value = null;
    };
  }, [wide]);
  return wide ? <Card {...props} /> : null;
}
