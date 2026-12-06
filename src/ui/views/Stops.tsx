/**
 * Pontos tab and its nearby list (track 1E owns them from here; docs/design/r4/CONTRATOS.md).
 * Contracts stub: title, field with the interim unified results, "Perto de você" (the 5 nearest
 * stops and "Ver todos"), and the full nearby list (`NearView`, the retired Perto tab).
 */
import '../styles/stops.css';
import { useEffect } from 'preact/hooks';
import { network } from '../../state/app';
import {
  locStatus,
  nearestStops,
  requestLocation,
  userPos,
  watchLocation,
} from '../../state/location';
import type { Endpoint } from '../../state/url';
import { LocationNoteSlot as LocationNote } from '../location/lazy';
import { stopDistanceLabel } from '../location/distance';
import { Trip } from '../TripSlot';
import { Empty, Loading, RouteLink, ViewHeader } from '../common';
import { IconLocate } from '../icons';
import { StopRow } from '../StopRow';
import { SearchField, SearchResults } from './shared/Search';

/** "Perto de você" on the tab's root: 5 stops at most. */
const NEAR_SHOWN = 5;

/** The nearest stops once the location is known; `limit` rows at most. */
function Nearby({ limit }: { limit?: number }) {
  const st = locStatus.value;
  const pos = userPos.value;
  const net = network.value;
  if (st === 'idle') return null;
  // Asking, denied, unavailable, timeout: the note is the whole answer (src/ui/location).
  if (st !== 'ok' || !pos) return <LocationNote />;
  if (!net) return <Loading>Carregando pontos…</Loading>;
  const near = nearestStops(net.stops, pos.lat, pos.lng);
  if (!near.length)
    return (
      <>
        <LocationNote />
        <Empty>Nenhum ponto de ônibus a menos de 3 km de você</Empty>
      </>
    );
  return (
    <>
      <LocationNote />
      <ul class="list" aria-label="Pontos perto de você">
        {near.slice(0, limit ?? near.length).map(({ stop, distM }) => (
          <StopRow key={stop.id} stop={stop} distance={stopDistanceLabel(distM, pos.accuracyM)} />
        ))}
      </ul>
    </>
  );
}

/**
 * Asks for the location. `aria-disabled`, not `disabled`, while asking: a disabled button drops
 * the keyboard focus to <body>.
 */
function LocateButton({ label, quiet }: { label: string; quiet?: boolean }) {
  const pending = locStatus.value === 'pending';
  return (
    <button
      type="button"
      class={quiet ? 'btn btn-quiet' : 'btn'}
      aria-disabled={pending}
      onClick={() => {
        if (!pending) requestLocation();
      }}
    >
      <IconLocate size={20} />
      {label}
    </button>
  );
}

/**
 * Pontos → "Ver todos" (`?aba=pontos&perto=1`, the retired Perto tab): asks for the location once on open, then lists the nearest stops; with a
 * destination, the stops with a direct line there first (lazy trip chunk).
 */
export function NearView({ to }: { to?: Endpoint | undefined }) {
  useEffect(() => {
    if (locStatus.peek() === 'idle') requestLocation();
    // While Perto is open the list follows the rider as they walk; GPS goes off when it closes.
    return watchLocation();
  }, []);
  const ok = locStatus.value === 'ok';
  return (
    <>
      <ViewHeader title="Perto de você" back={false} />
      {to && ok ? (
        <Trip>{(m) => <m.NearDest to={to} all={<Nearby />} />}</Trip>
      ) : (
        <>
          {to && <Trip>{(m) => <m.DestinationBar to={to} />}</Trip>}
          {/* After the first ask, the location note offers "Tentar de novo". */}
          {locStatus.value === 'idle' && <LocateButton label="Ver pontos perto de mim" />}
          <Nearby />
        </>
      )}
    </>
  );
}

export function StopsView({ categoria }: { categoria?: string | undefined }) {
  void categoria; // "Explorar" chips: track 1E
  const ok = locStatus.value === 'ok';
  // Once the rider asked, the nearby list follows them while Pontos is open, as Perto did.
  const asked = locStatus.value !== 'idle';
  useEffect(() => (asked ? watchLocation() : undefined), [asked]);
  return (
    <>
      <ViewHeader title="Pontos" back={false} />
      <SearchField
        field="stops"
        label="Buscar ponto, rua ou lugar"
        placeholder="Ex.: Alencastro, UFMT ou Rua 13 de Junho…"
        places
      />
      <SearchResults
        field="stops"
        empty={
          <section aria-labelledby="h-near">
            <h3 id="h-near" class="section-title">
              Perto de você
            </h3>
            {locStatus.value === 'idle' && <LocateButton label="Ver pontos perto de mim" quiet />}
            <Nearby limit={NEAR_SHOWN} />
            {ok && (
              <RouteLink to={{ view: 'near' }} class="link-btn">
                Ver todos
              </RouteLink>
            )}
          </section>
        }
      />
    </>
  );
}
