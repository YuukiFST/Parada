/**
 * Track 1A (shared). The floating card over the map for the line and vehicle views
 * (docs/design/r4/LACUNAS-PONTOOS.md, 3.a): row 1 back, plate, name (two lines at most) and the
 * trailing actions; row 2 the facts in `label-13`. `stacked` (the line view) gives the name its own
 * row, whole, with the selected direction's destination under it. Phone: at the top of the screen where the
 * status chip sits, which hides while the card is shown (row 2 carries the feed's words). Desktop
 * (≥ 900 px): the same structure inline at the top of the side panel.
 *
 * The heading carries `data-view-heading`, so the shell focuses it after navigation.
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { isWide, mapCardPx } from '../state/layout';
import { goBack } from '../state/router';
import { IconBack } from './icons';
import { mapCardSlot } from './mapCardSlot';

export interface MapCardProps {
  /** The name; clamped to two lines unless `stacked`, the full text stays in the heading. */
  title: ComponentChildren;
  /** The name on its own row under the plate and actions, never cut. */
  stacked?: boolean;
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
  stacked = false,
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
    const ro = new ResizeObserver(() => (mapCardPx.value = Math.round(el.offsetHeight)));
    ro.observe(el);
    mapCardPx.value = Math.round(el.offsetHeight);
    return () => {
      ro.disconnect();
      mapCardPx.value = 0;
    };
  }, [wide]);
  return (
    <header ref={ref} class={`map-card${wide ? ' is-inline' : ''}${stacked ? ' is-stacked' : ''}`}>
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
        <h2
          class="map-card-title"
          tabIndex={-1}
          data-view-heading
          translate={translateTitle ? undefined : false}
        >
          {title}
        </h2>
        {actions && <div class="map-card-actions">{actions}</div>}
      </div>
      {destination && <p class="map-card-dest">{destination}</p>}
      {facts && <div class="map-card-facts muted small">{facts}</div>}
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
