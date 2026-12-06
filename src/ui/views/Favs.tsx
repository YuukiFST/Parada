/**
 * Favoritos tab (track 1F owns it from here; docs/design/r4/CONTRATOS.md). Contracts stub: the
 * favourite lines and stops, and what the map shows (the favourite lines' buses).
 */
import { favorites, liveIdle, network } from '../../state/app';
import { LineRow, RouteLink, ViewHeader } from '../common';
import { StopRow } from '../StopRow';

/**
 * What the map shows on Início: only the favourite lines' buses, so the rider learns why the map
 * is empty and how to fill it.
 */
function MapScopeHint() {
  const has = favorites.value.lines.length > 0;
  return (
    <p class="hint" data-peek-end>
      {liveIdle.value || !has
        ? 'O mapa mostra os ônibus de uma linha ou ponto que você abrir. Ou marque linhas favoritas para vê‑las aqui.'
        : 'No mapa: os ônibus das suas linhas favoritas.'}
    </p>
  );
}

function FavList({ limit }: { limit?: number }) {
  const net = network.value;
  const fav = favorites.value;
  if (!net) return null;
  const lines = fav.lines.map((id) => net.lineById.get(id)).filter((l) => !!l);
  const stops = fav.stops.map((id) => net.stopById.get(id)).filter((s) => !!s);
  if (!lines.length && !stops.length) {
    // U+2011 keeps "guardá-lo" whole: a break at the clitic hyphen reads as a broken word.
    return <p class="hint">Marque a estrela de uma linha ou ponto para guardá‑lo aqui</p>;
  }
  const total = lines.length + stops.length;
  const max = limit ?? Infinity;
  const shownLines = lines.slice(0, max);
  const shownStops = stops.slice(0, Math.max(0, max - shownLines.length));
  return (
    <>
      <ul class="list" aria-label="Favoritos">
        {shownLines.map((l) => (
          <LineRow key={`l${l.id}`} line={l} />
        ))}
        {shownStops.map((s) => (
          <StopRow key={`s${s.id}`} stop={s} />
        ))}
      </ul>
      {total > max && (
        <RouteLink to={{ view: 'favs' }} class="link-btn">
          Ver todos os favoritos ({total})
        </RouteLink>
      )}
    </>
  );
}

export function FavsView() {
  return (
    <>
      <ViewHeader title="Favoritos" back={false} />
      <MapScopeHint />
      <FavList />
    </>
  );
}
