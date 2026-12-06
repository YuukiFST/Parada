/**
 * Track 1A (shell). The search field of Linhas and Pontos, and the interim unified result list
 * both tabs show until their tracks replace it (docs/design/r4/CONTRATOS.md).
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { clock, getEngine, searchIndex, trackedCount } from '../../../state/app';
import { sheetSnap } from '../../../state/layout';
import { queryOf, setQuery, type FieldId } from '../../../state/router';
import { search } from '../../../state/search';
import { ensurePlaces, placesModule, type PlacesModule } from '../../../state/trip';
import { Empty, Fleet, LineRow, Loading, RouteLink, useResultCount } from '../../common';
import { IconBus, IconClose, IconPlace, IconSearch, IconStop } from '../../icons';

/**
 * A tab's field: writes its own query (`setQuery(field, …)`, kept in `?busca=` of the tab's URL by
 * the router, replacing the entry). `places`: focusing it fetches the places index (Pontos).
 */
export function SearchField({
  field,
  label,
  placeholder,
  places = false,
}: {
  field: 'lines' | 'stops';
  label: string;
  placeholder: string;
  places?: boolean;
}) {
  const q = queryOf(field);
  return (
    // The tab's header block ends here: the sheet's peek shows the field whole (Panel.tsx).
    <div class="search" role="search" data-peek-end>
      <span class="search-icon" aria-hidden="true">
        <IconSearch />
      </span>
      <input
        type="search"
        name="busca"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        spellcheck={false}
        placeholder={placeholder}
        aria-label={label}
        value={q}
        onFocus={() => {
          sheetSnap.value = 'full';
          if (places) ensurePlaces();
        }}
        onInput={(e) => {
          setQuery(field, e.currentTarget.value);
        }}
      />
      {q && (
        <button
          type="button"
          class="icon-btn"
          aria-label="Limpar busca"
          onClick={(e) => {
            setQuery(field, '');
            (
              e.currentTarget.parentElement?.querySelector('input') as HTMLInputElement | null
            )?.focus();
          }}
        >
          <IconClose />
        </button>
      )}
    </div>
  );
}

type Places = Awaited<ReturnType<PlacesModule['findPlaces']>>;

/** Places for the query, from the lazy places chunk (null while it or its index loads). */
function usePlaces(q: string): { mod: PlacesModule | null; found: Places | null } {
  const mod = placesModule.value;
  const [found, setFound] = useState<{ q: string; list: Places } | null>(null);
  useEffect(() => {
    if (!mod || !q.trim()) return;
    let live = true;
    mod
      .findPlaces(q, 8)
      .then((list) => live && setFound({ q, list }))
      .catch(() => live && setFound({ q, list: [] }));
    return () => {
      live = false;
    };
  }, [mod, q]);
  return { mod, found: found && found.q === q ? found.list : null };
}

/**
 * The interim result list: lines, stops, places and fleet numbers in one ranking (the retired
 * Buscar tab). Linhas (track 1D) and Pontos (track 1E) replace it with their own lists.
 */
export function SearchResults({
  field,
  empty,
}: {
  field: FieldId & ('lines' | 'stops');
  empty: ComponentChildren;
}) {
  const idx = searchIndex.value;
  const q = queryOf(field);
  // A cold `?busca=` link or a reload never focuses the field, which is what loads the places.
  useEffect(() => {
    if (q.trim()) ensurePlaces();
  }, [q]);
  const { mod, found } = usePlaces(q);
  // Fleet numbers too: the keyboard path to a bus (also one with no line). Reading the count
  // re-renders once the fleet arrives, so a cold `?busca=` link finds buses too.
  void trackedCount.value;
  const fleet = idx && q.trim() ? (getEngine()?.views(clock.peek()) ?? []).map((v) => v.fix) : [];
  const plain = idx && q.trim() ? search(idx, q, undefined, fleet) : [];
  const results = mod && found ? mod.mergePlaces(plain, found, q) : plain;
  const placesPending = !found;
  // The count with places, once they are in (the live region counts lines alone before that).
  useResultCount(field, results.length, !q.trim() || placesPending, 'resultado', 'resultados');
  if (!idx) return <Loading>Carregando linhas…</Loading>;
  if (!q.trim()) return <>{empty}</>;
  if (!results.length && !placesPending)
    return (
      <Empty>
        Nenhuma linha, ponto, lugar ou carro encontrado para “{q.trim()}”. Confira o número da linha
        ou tente parte do nome.
      </Empty>
    );
  return (
    <>
      <ul class="list" aria-label="Resultados da busca">
        {results.map((r) => {
          if (r.kind === 'place') {
            const p = r.place;
            const meta = mod!.placeMeta(p);
            return (
              <li key={`p${p.id}`}>
                <RouteLink
                  to={{ view: 'trip', to: { kind: 'lugar', id: p.id } }}
                  class="row"
                  aria-label={`${p.name}, lugar, ${mod!.kindLabel(p)}${p.detail ? ` em ${p.detail}` : ''}. Ver como chegar.`}
                >
                  <span class="row-icon" aria-hidden="true">
                    <IconPlace size={20} stroke={1.5} />
                  </span>
                  <span class="row-main">
                    <span translate={false}>{p.name}</span>
                    <span class="muted small">{meta}</span>
                  </span>
                </RouteLink>
              </li>
            );
          }
          if (r.kind === 'line') return <LineRow key={`l${r.line.id}`} line={r.line} />;
          if (r.kind === 'stop')
            return (
              <li key={`s${r.stop.id}`}>
                <RouteLink to={{ view: 'stop', stopId: r.stop.id }} class="row">
                  <span class="row-icon" aria-hidden="true">
                    <IconStop size={20} stroke={1.5} />
                  </span>
                  <span class="row-main" translate={false}>
                    {r.stop.nome}
                  </span>
                </RouteLink>
              </li>
            );
          const v = r;
          return (
            <li key={`v${v.id}`}>
              <RouteLink to={{ view: 'vehicle', vehicleId: v.id }} class="row">
                <span class="row-icon" aria-hidden="true">
                  <IconBus size={20} stroke={1.5} />
                </span>
                <span class="row-main">
                  <Fleet prefixo={v.prefixo} />
                </span>
              </RouteLink>
            </li>
          );
        })}
        {placesPending && (
          <li class="row muted" aria-hidden="true">
            Buscando lugares…
          </li>
        )}
      </ul>
    </>
  );
}
