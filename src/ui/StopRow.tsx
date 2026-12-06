/**
 * Track 1A (shared). One stop in any list (Pontos, Perto, search, Consultados, Favoritos, place
 * view): pin in the slot, name on the text column, line chips on the meta line, distance at the
 * trailing edge when known, then the star. docs/design/r4/LACUNAS-PONTOOS.md, 3.d.
 *
 * Renders its own `<li>`; put it in a `<ul class="list">`. The row is a link (`?ponto=<id>`, or
 * `to` when given); the star is a sibling button, never inside the link.
 */
import type { ComponentChildren } from 'preact';
import type { Stop } from '../core/types';
import { favorites, toggleFavStop } from '../state/app';
import type { Route } from '../state/router';
import type { Endpoint } from '../state/url';
import { FavButton, RouteLink } from './common';
import { IconStop } from './icons';
import { LineChips } from './LineChips';

export interface StopRowProps {
  stop: Stop;
  /** Distance text at the trailing edge, already formatted ("350 m", "~1,2 km"); none when unknown. */
  distance?: string | null;
  /** The trip destination the stop view keeps (`?ponto=<id>&para=…`). */
  to?: Endpoint;
  /** Where the row goes instead of the stop view. */
  route?: Route;
  /** The star; default true. */
  star?: boolean;
  /** Called after the star removed this stop from the favourites, so a list can offer undo. */
  onUnstar?: (stopId: string) => void;
  /** Extra meta after the chips (a list's own fact). */
  meta?: ComponentChildren;
  /** Accessible name for the link when the visible text is not enough. */
  label?: string;
}

export function StopRow({
  stop,
  distance,
  to,
  route,
  star = true,
  onUnstar,
  meta,
  label,
}: StopRowProps) {
  const fav = favorites.value.stops.includes(stop.id);
  const target: Route =
    route ?? (to ? { view: 'stop', stopId: stop.id, to } : { view: 'stop', stopId: stop.id });
  const hasEnd = !!distance || star;
  return (
    <li class={star ? 'stop-row has-star' : 'stop-row'}>
      <RouteLink class="row" to={target} {...(label ? { 'aria-label': label } : {})}>
        <span class="row-icon" aria-hidden="true">
          <IconStop size={20} stroke={1.5} />
        </span>
        <span class="row-main">
          <span translate={false}>{stop.nome}</span>
          <span class="meta muted small">
            <LineChips trajetoIds={stop.trajetoIds} />
            {meta}
          </span>
        </span>
        {hasEnd && (
          <span class="row-end num stop-row-end">
            {distance}
            {star && <span class="stop-row-star-space" aria-hidden="true" />}
          </span>
        )}
      </RouteLink>
      {star && (
        <FavButton
          on={fav}
          what={`o ponto ${stop.nome}`}
          onToggle={() => {
            toggleFavStop(stop.id);
            if (fav) onUnstar?.(stop.id);
          }}
        />
      )}
    </li>
  );
}
