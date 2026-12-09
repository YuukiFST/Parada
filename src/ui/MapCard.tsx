/**
 * Track 1A (shared). The floating card over the map for the line and vehicle views, one row: plate,
 * the whole name (two 14/18 px lines make the card 56 px at 360 px wide; a longer name grows it,
 * never cut) and the trailing actions. Phone: at the top of the screen where the status chip sits,
 * which hides while the card is shown (the sheet's top row carries the feed's words). Desktop
 * (≥ 900 px): the same row inline at the top of the side panel, with back.
 *
 * With `heading`, the name carries `data-view-heading`, so the shell focuses it after navigation.
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { isWide, mapCardPx } from '../state/layout';
import { goBack } from '../state/router';
import { IconBack } from './icons';
import { mapCardSlot } from './mapCardSlot';

export interface MapCardProps {
  /** The name, never cut. */
  title: ComponentChildren;
  /** The plate (`LineBadge big`) or `NoLineBadge big`. */
  badge?: ComponentChildren;
  /** Trailing icon buttons in order ("Horários", then the star); the last one's ink ends on the edge. */
  actions?: ComponentChildren;
  /** Back chevron; default false. */
  back?: boolean;
  /** False where the sheet carries the view's heading. */
  heading?: boolean;
  /** False for upstream proper names, shielded from auto-translate. */
  translateTitle?: boolean;
}

function Card({
  title,
  badge,
  actions,
  back = false,
  heading = true,
  translateTitle = true,
}: MapCardProps) {
  const ref = useRef<HTMLElement>(null);
  const wide = isWide.value;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || wide || typeof ResizeObserver === 'undefined') return;
    const measure = () => (mapCardPx.value = Math.round(el.offsetHeight));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => {
      ro.disconnect();
      mapCardPx.value = 0;
    };
  }, [wide]);
  const Title = heading ? 'h2' : 'p';
  return (
    <header ref={ref} class={`map-card${wide ? ' is-inline' : ''}`}>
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
      <Title
        class="map-card-title"
        {...(heading ? { tabIndex: -1, 'data-view-heading': true } : {})}
        translate={translateTitle ? undefined : false}
      >
        {title}
      </Title>
      {actions && <div class="map-card-actions">{actions}</div>}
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
