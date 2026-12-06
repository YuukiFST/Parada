/**
 * A place and the stops around it, `?lugar=<id>` (track 1E owns it from here;
 * docs/design/r4/CONTRATOS.md). Contracts stub: the place's name and "Como chegar".
 */
import { useEffect, useState } from 'preact/hooks';
import { ensurePlaces, placesModule } from '../../state/trip';
import { Empty, Loading, RouteLink, ViewHeader } from '../common';

type Place = NonNullable<Awaited<ReturnType<NonNullable<typeof placesModule.value>['placeById']>>>;

export function PlaceView({ placeId }: { placeId: string }) {
  const mod = placesModule.value;
  const [place, setPlace] = useState<Place | null | undefined>(undefined);
  useEffect(() => ensurePlaces(), []);
  useEffect(() => {
    if (!mod) return;
    let live = true;
    mod
      .placeById(placeId)
      .then((p) => live && setPlace(p))
      .catch(() => live && setPlace(null));
    return () => {
      live = false;
    };
  }, [mod, placeId]);
  if (place === undefined) return <Loading>Carregando lugar…</Loading>;
  if (!place)
    return (
      <>
        <ViewHeader title="Lugar não encontrado" />
        <Empty>Esse lugar não está mais no mapa.</Empty>
      </>
    );
  return (
    <>
      <ViewHeader title={place.name} subtitle={mod?.placeMeta(place)} translateTitle={false} />
      <RouteLink class="btn" to={{ view: 'trip', to: { kind: 'lugar', id: place.id } }}>
        Como chegar
      </RouteLink>
    </>
  );
}
