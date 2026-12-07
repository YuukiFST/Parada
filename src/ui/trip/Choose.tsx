/**
 * The endpoint chooser (`choose` route): search limited to places and stops, with "Sua
 * localização" and "Escolher no mapa" first; and the map-pick and long-press panels.
 */
import { useEffect, useState } from 'preact/hooks';
import { network, searchIndex } from '../../state/app';
import { sheetSnap } from '../../state/layout';
import {
  goBack,
  navigate,
  queryOf,
  returnTo,
  route,
  setQuery,
  type Route,
} from '../../state/router';
import { search } from '../../state/search';
import {
  ensurePlaces,
  mapBridge,
  pickMode,
  placesModule,
  pressedAt,
  saved,
  setSaved,
  type SavedPoint,
} from '../../state/trip';
import type { ChooseEnd, Endpoint, TripParams } from '../../state/url';
import { Empty, useResultCount, ViewHeader } from '../common';
import { IconClose, IconLocate, IconPlace, IconSearch, IconStop } from '../icons';
import { isLink, isPointText, parsePoint } from './coords';
import { pinPoint } from './pin';
import { insideNetworkArea, rememberPlace, type Point } from './planner';
import type { Place } from './places';
import { IconCrosshair, tripTo } from './shared';

const TITLE: Record<ChooseEnd, string> = {
  de: 'Escolher partida',
  para: 'Escolher destino',
  casa: 'Definir casa',
  trabalho: 'Definir trabalho',
};

/** What choosing `e` (resolved to `at`) does for each end: back to the trip, or save the place. */
export function choose(
  end: ChooseEnd,
  ctx: TripParams,
  e: Endpoint,
  at: Point,
  how: 'return' | 'push' = 'return',
): void {
  const go = (r: Route) => (how === 'return' ? returnTo(r) : navigate(r));
  if (end === 'casa' || end === 'trabalho') {
    const token = e.kind === 'mapa' ? `${at.lat},${at.lng}` : formatToken(e);
    const p: SavedPoint = { name: at.name, lat: at.lat, lng: at.lng, token };
    if (at.detail) p.detail = at.detail;
    setSaved(end, p);
    if (how === 'return') goBack();
    return;
  }
  if (end === 'de') {
    if (ctx.to) go(tripTo(ctx.to, e, ctx.walkM));
    else go({ view: 'choose', end: 'para', from: e });
    return;
  }
  go(tripTo(e, ctx.from, ctx.walkM));
}

const formatToken = (e: Endpoint): string =>
  e.kind === 'ponto' || e.kind === 'lugar' ? `${e.kind}:${e.id}` : e.kind;

type ChooseRoute = Extract<Route, { view: 'choose' }>;

export function ChooseView({ r }: { r: ChooseRoute }) {
  const field = `choose:${r.end}` as const;
  const q = queryOf(field);
  // Coordinates and links stay here: the field's query is written to the URL.
  const [pointText, setPointText] = useState('');
  const parsed = parsePoint(pointText);
  const point =
    parsed && insideNetworkArea(parsed) ? pinPoint(network.value, parsed.lat, parsed.lng) : null;
  const idx = searchIndex.value;
  const mod = placesModule.value;
  const [places, setPlaces] = useState<Place[] | null>(null);
  useEffect(ensurePlaces, []);
  useEffect(() => {
    if (!mod || !q.trim()) return setPlaces(null);
    let live = true;
    mod
      .findPlaces(q, 8)
      .then((p) => live && setPlaces(p))
      .catch(() => live && setPlaces([]));
    return () => {
      live = false;
    };
  }, [mod, q]);
  const ctx: TripParams = {
    ...(r.to ? { to: r.to } : {}),
    ...(r.from ? { from: r.from } : {}),
    ...(r.walkM ? { walkM: r.walkM } : {}),
  };
  const stops = idx && q.trim() ? search(idx, q).filter((x) => x.kind === 'stop') : [];
  const merged = mod && places ? mod.mergePlaces(stops, places, q) : stops;
  useResultCount('choose', merged.length, !q.trim() || !places, 'resultado', 'resultados');
  const hereRow = r.end === 'de' || (r.end === 'para' && !!r.from && r.from.kind !== 'aqui');
  const savedNow = r.end === 'casa' || r.end === 'trabalho' ? saved.value[r.end] : undefined;
  return (
    <>
      <ViewHeader title={TITLE[r.end]} />
      <div class="search" role="search">
        <span class="search-icon" aria-hidden="true">
          <IconSearch />
        </span>
        <input
          type="search"
          name="lugar"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellcheck={false}
          placeholder="Lugar, ponto ou coordenadas…"
          aria-label="Buscar ponto ou lugar"
          value={pointText || q}
          onFocus={ensurePlaces}
          onInput={(e) => {
            const text = e.currentTarget.value;
            const isPoint = isPointText(text) || parsePoint(text) !== null;
            setPointText(isPoint ? text : '');
            setQuery(field, isPoint ? '' : text);
          }}
        />
      </div>
      <ul class="list" aria-label="Resultados">
        {point && (
          <li>
            <button
              type="button"
              class="row"
              onClick={() =>
                choose(r.end, ctx, { kind: 'mapa', lat: point.lat, lng: point.lng }, point)
              }
            >
              <span class="row-icon" aria-hidden="true">
                <IconPlace size={20} stroke={1.5} />
              </span>
              <span class="row-main">
                <span>Usar este local</span>
                <span class="muted small">
                  <span translate={false}>{point.name}</span> · {point.detail}
                </span>
              </span>
            </button>
          </li>
        )}
        {hereRow && (
          <li>
            <button
              type="button"
              class="row"
              onClick={() => {
                // The origin is the rider's position: with no destination yet, nothing to plan;
                // back to where the chooser was opened from.
                if (r.end === 'de') {
                  if (r.to) returnTo(tripTo(r.to, null, r.walkM));
                  else goBack();
                } else returnTo(tripTo({ kind: 'aqui' }, r.from, r.walkM));
              }}
            >
              <span class="row-icon" aria-hidden="true">
                <IconLocate size={20} stroke={1.5} />
              </span>
              <span class="row-main">Sua localização</span>
            </button>
          </li>
        )}
        <li>
          <button
            type="button"
            class="row"
            onClick={() => {
              pickMode.value = { end: r.end, ctx };
              sheetSnap.value = 'peek';
            }}
          >
            <span class="row-icon" aria-hidden="true">
              <IconCrosshair size={20} stroke={1.5} />
            </span>
            <span class="row-main">Escolher no mapa</span>
          </button>
        </li>
        {merged.map((x) =>
          x.kind === 'place' ? (
            <li key={`p${x.place.id}`}>
              <button
                type="button"
                class="row"
                onClick={() => {
                  rememberPlace(x.place);
                  choose(
                    r.end,
                    ctx,
                    { kind: 'lugar', id: x.place.id },
                    {
                      lat: x.place.lat,
                      lng: x.place.lng,
                      name: x.place.name,
                      ...(x.place.detail ? { detail: x.place.detail } : {}),
                    },
                  );
                }}
              >
                <span class="row-icon" aria-hidden="true">
                  <IconPlace size={20} stroke={1.5} />
                </span>
                <span class="row-main">
                  <span translate={false}>{x.place.name}</span>
                  <span class="muted small">{mod?.placeMeta(x.place)}</span>
                </span>
              </button>
            </li>
          ) : x.kind === 'stop' ? (
            <li key={`s${x.stop.id}`}>
              <button
                type="button"
                class="row"
                onClick={() =>
                  choose(
                    r.end,
                    ctx,
                    { kind: 'ponto', id: x.stop.id },
                    {
                      lat: x.stop.lat,
                      lng: x.stop.lng,
                      name: x.stop.nome,
                    },
                  )
                }
              >
                <span class="row-icon" aria-hidden="true">
                  <IconStop size={20} stroke={1.5} />
                </span>
                <span class="row-main" translate={false}>
                  {x.stop.nome}
                </span>
              </button>
            </li>
          ) : null,
        )}
        {q.trim() && !mod && (
          <li class="row muted" aria-live="off">
            Buscando lugares…
          </li>
        )}
      </ul>
      {parsed && !point && <Empty>Este lugar fica fora da área das linhas da MTU.</Empty>}
      {!parsed && isLink(pointText) && (
        <Empty>
          Este link não traz as coordenadas. Copie as coordenadas do lugar no app de mapas e cole
          aqui, ou escolha no mapa.
        </Empty>
      )}
      {q.trim() && mod && places && merged.length === 0 && (
        <Empty>Nenhum ponto ou lugar encontrado para “{q.trim()}”. Tente parte do nome.</Empty>
      )}
      {savedNow && (
        <button
          type="button"
          class="btn btn-quiet"
          onClick={() => {
            setSaved(r.end as 'casa' | 'trabalho', null);
            goBack();
          }}
        >
          {r.end === 'casa' ? 'Remover casa' : 'Remover trabalho'}
        </button>
      )}
    </>
  );
}

// ---------------------------------------------------------------- map pick and long press

/** Pick mode in the sheet: the instruction, "Confirmar este local", "Cancelar". */
export function MapPickPanel() {
  const pm = pickMode.value;
  useEffect(() => {
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('#painel .pick-confirm')?.focus(),
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') pickMode.value = null;
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  if (!pm) return null;
  const confirm = () => {
    const c = mapBridge.center();
    pickMode.value = null;
    if (!c) return;
    const at: Point = pinPoint(network.peek(), c.lat, c.lng);
    const e: Endpoint = { kind: 'mapa', lat: c.lat, lng: c.lng };
    // From a chooser: its entry is consumed. From a trip list or "Ir para": a new view.
    const fromChooser = route.peek().view === 'choose';
    choose(pm.end, pm.ctx, e, at, fromChooser ? 'return' : 'push');
  };
  return (
    <div class="map-card is-pick">
      <p>Aproxime e mova o mapa até o local ficar na mira</p>
      <div class="actions">
        <button type="button" class="btn pick-confirm" onClick={confirm}>
          Confirmar este local
        </button>
        <button type="button" class="btn btn-quiet" onClick={() => (pickMode.value = null)}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** The crosshair over the map's visible centre while picking. */
export function PickCrosshair() {
  if (!pickMode.value) return null;
  return (
    <div class="pick-crosshair" aria-hidden="true">
      <IconCrosshair size={32} stroke={2} />
    </div>
  );
}

/** The long-press (or right-click) card: "Ir para cá", "Sair daqui". */
export function MapPressCard() {
  const at = pressedAt.value;
  useEffect(() => {
    if (!at) return;
    requestAnimationFrame(() => document.querySelector<HTMLElement>('#painel .press-go')?.focus());
  }, [at]);
  if (!at) return null;
  const e: Endpoint = { kind: 'mapa', lat: at.lat, lng: at.lng };
  return (
    <div class="map-card is-pick" role="group" aria-labelledby="h-press">
      <div class="map-card-head">
        <h3 id="h-press">Local escolhido no mapa</h3>
        <button
          type="button"
          class="icon-btn"
          aria-label="Fechar"
          onClick={() => (pressedAt.value = null)}
        >
          <IconClose size={20} />
        </button>
      </div>
      <div class="actions">
        <button
          type="button"
          class="btn press-go"
          onClick={() => {
            pressedAt.value = null;
            navigate(tripTo(e));
          }}
        >
          Ir para cá
        </button>
        <button
          type="button"
          class="btn btn-quiet"
          onClick={() => {
            pressedAt.value = null;
            navigate({ view: 'choose', end: 'para', from: e });
          }}
        >
          Sair daqui
        </button>
      </div>
    </div>
  );
}
