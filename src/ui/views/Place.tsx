/**
 * A place and the stops around it, `?lugar=<id>` (track 1E; docs/design/r4/LACUNAS-PONTOOS.md 3.d).
 * Header with the kind in the subtitle, "Como chegar", then "Pontos perto": stops within 600 m (1 000 m when none),
 * with their lines and straight-line distance (no walking minutes, §2.2). The map shows the place
 * and those stops; no bus until a stop opens. Data: `places.json` (cached per version), no request.
 */
import '../styles/stops.css';
import { useEffect, useMemo } from 'preact/hooks';
import { formatDistance } from '../../state/format';
import { network } from '../../state/app';
import { nearestStops } from '../../state/location';
import { frameTrip, tripDraw, type TripDraw } from '../../state/trip';
import { Empty, Loading, RouteLink, ViewHeader } from '../common';
import { IconFlag } from '../icons';
import { StopRow } from '../StopRow';
import { Attribution, PlacesFailed, usePlaceRecords } from './Stops';

/** Stops listed: within this radius first, the wider one when none is that close. */
const NEAR_M = 600;
const WIDER_M = 1000;
const MAX_STOPS = 10;

export function PlaceView({ placeId }: { placeId: string }) {
  const state = usePlaceRecords();
  const net = network.value;
  const place = state.status === 'ready' ? state.records.find((p) => p.id === placeId) : undefined;
  const near = useMemo(() => {
    if (!place || !net) return null;
    const close = nearestStops(net.stops, place.lat, place.lng, MAX_STOPS, NEAR_M);
    return close.length ? close : nearestStops(net.stops, place.lat, place.lng, MAX_STOPS, WIDER_M);
  }, [place, net]);

  // The map: the place's pin and its stops, framed together; cleared when the view closes.
  useEffect(() => {
    if (!place || !near) return;
    const draw: TripDraw = {
      legs: [],
      points: [
        ...near.map(({ stop }) => ({
          kind: 'stop' as const,
          id: stop.id,
          lng: stop.lng,
          lat: stop.lat,
          label: stop.nome,
        })),
        { kind: 'dest', lng: place.lng, lat: place.lat, label: place.name },
      ],
      trajetos: null,
    };
    tripDraw.value = draw;
    let [w, s, e, n] = [place.lng, place.lat, place.lng, place.lat];
    for (const { stop } of near) {
      w = Math.min(w, stop.lng);
      e = Math.max(e, stop.lng);
      s = Math.min(s, stop.lat);
      n = Math.max(n, stop.lat);
    }
    // At least ~250 m across, so a lone place does not zoom to the street.
    const pad = 0.0012;
    frameTrip([w - pad, s - pad, e + pad, n + pad]);
    return () => {
      if (tripDraw.peek() === draw) tripDraw.value = null;
    };
  }, [place, near]);

  if (state.status === 'failed')
    return (
      <>
        <ViewHeader title="Lugar" />
        <PlacesFailed retry={state.retry} />
      </>
    );
  if (state.status === 'loading' || !net) return <Loading>Carregando lugar…</Loading>;
  if (!place)
    return (
      <>
        <ViewHeader title="Lugar não encontrado" />
        <Empty
          action={
            <RouteLink to={{ view: 'stops' }} class="link-btn">
              Buscar em Pontos
            </RouteLink>
          }
        >
          Esse lugar não está mais no mapa. Procure pelo nome em Pontos.
        </Empty>
      </>
    );
  const mod = state.mod;
  const list = near ?? [];
  const widened = list.length > 0 && list[0]!.distM > NEAR_M;
  return (
    <>
      <ViewHeader title={place.name} subtitle={mod.placeMeta(place)} translateTitle={false} />
      <RouteLink class="btn" to={{ view: 'trip', to: { kind: 'lugar', id: place.id } }}>
        <IconFlag size={20} />
        Como chegar
      </RouteLink>
      <section aria-labelledby="h-place-stops">
        <h3 id="h-place-stops" class="section-title">
          Pontos perto
        </h3>
        {list.length ? (
          <>
            <p class="hint">
              {widened
                ? 'Nenhum ponto a menos de 600 m; estes ficam até 1 km. Distância em linha reta.'
                : 'Distância em linha reta.'}
            </p>
            <ul class="list" aria-label={`Pontos perto de ${place.name}`}>
              {list.map(({ stop, distM }) => (
                <StopRow key={stop.id} stop={stop} distance={formatDistance(distM)} />
              ))}
            </ul>
          </>
        ) : (
          <Empty>
            Nenhum ponto de ônibus a menos de 1 km deste lugar. “Como chegar” mostra o caminho com
            ônibus e a pé.
          </Empty>
        )}
      </section>
      <Attribution mod={mod} />
    </>
  );
}
