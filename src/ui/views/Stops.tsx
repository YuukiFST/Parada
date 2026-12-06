/**
 * Pontos tab (track 1E; docs/design/r4/LACUNAS-PONTOOS.md 3.d, docs/design/r4/CONTRATOS.md).
 *
 * Empty field: "Perto de você" (the 5 nearest stops, or "Ver pontos perto de mim"), "Explorar"
 * (one chip per place kind, `?aba=pontos&categoria=<kind>`) and "Consultados" (the last stops
 * opened). Typed field: stops and places for the query; a place opens its own view (`?lugar=`),
 * lines are one link away in Linhas. `NearView` is the full nearby list (`?aba=pontos&perto=1`).
 *
 * Data: nothing beyond `network.json` until the rider types, taps a chip or opens a place; then
 * `places.json` once per version (about 71 kB gz, cached by the service worker). No live request.
 * Distances are straight lines from the rider, rounded to the fix's uncertainty; never minutes.
 */
import '../styles/stops.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { haversineM } from '../../core/geo';
import type { Stop } from '../../core/types';
import type { PlaceKind, PlaceRecord } from '../../plan/places-codec';
import { network, online, searchIndex } from '../../state/app';
import {
  locStatus,
  nearestStops,
  requestLocation,
  userPos,
  watchLocation,
} from '../../state/location';
import { clearRecents, recentViews } from '../../state/recents';
import { queryOf } from '../../state/router';
import { search } from '../../state/search';
import { ensurePlaces, loadPlaces, placesModule, type PlacesModule } from '../../state/trip';
import type { Endpoint } from '../../state/url';
import { LocationNoteSlot as LocationNote } from '../location/lazy';
import { stopDistanceLabel } from '../location/distance';
import { Trip } from '../TripSlot';
import { Empty, Loading, RouteLink, useResultCount, ViewHeader } from '../common';
import { IconBus, IconLocate, IconPlace, Svg } from '../icons';
import { StopRow } from '../StopRow';
import { SearchField } from './shared/Search';

// ------------------------------------------------------------------ kinds and their glyphs

/** One glyph per place kind, drawn on the shared 24 px grid (stroke in rendered pixels). */
export function KindGlyph({ kind, size = 20 }: { kind: PlaceKind; size?: number }) {
  const p = { size, stroke: 1.5 };
  switch (kind) {
    case 'saude':
      return (
        <Svg {...p}>
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <path d="M12 8.5v7M8.5 12h7" />
        </Svg>
      );
    case 'farmacia':
      return (
        <Svg {...p}>
          <path d="M10.6 4.9a4 4 0 0 1 5.7 5.7l-5.7 5.7a4 4 0 0 1-5.7-5.7z" />
          <path d="M7.8 7.8l5.6 5.6" />
          <path d="M17 16.5h4M19 14.5v4" />
        </Svg>
      );
    case 'mercado':
      return (
        <Svg {...p}>
          <path d="M3 4h2l2.2 10.2a1 1 0 0 0 1 .8h8.7a1 1 0 0 0 1-.8L19.5 8H6.1" />
          <circle cx="9" cy="19" r="1.3" />
          <circle cx="17" cy="19" r="1.3" />
        </Svg>
      );
    case 'shopping':
      return (
        <Svg {...p}>
          <path d="M5 8h14l-1 12H6z" />
          <path d="M9 10V7a3 3 0 0 1 6 0v3" />
        </Svg>
      );
    case 'terminal':
      return <IconBus {...p} />;
    case 'turismo':
      return (
        <Svg {...p}>
          <path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z" />
          <path d="M14.5 7.5v1.5M14.5 11.25v1.5M14.5 15v1.5" />
        </Svg>
      );
    case 'educacao':
      return (
        <Svg {...p}>
          <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" />
          <path d="M12 6.5v13" />
        </Svg>
      );
    case 'governo':
      return (
        <Svg {...p}>
          <path d="M3.5 9 12 4.5 20.5 9z" />
          <path d="M6 11.5v6M10 11.5v6M14 11.5v6M18 11.5v6M3.5 20h17" />
        </Svg>
      );
    case 'parque':
    case 'praca':
      return (
        <Svg {...p}>
          <path d="M12 3.5 16.5 10h-2.8l3.8 6h-11l3.8-6H7.5z" />
          <path d="M12 16v4.5" />
        </Svg>
      );
    case 'banco':
      return (
        <Svg {...p}>
          <rect x="3" y="6" width="18" height="12" rx="2" />
          <circle cx="12" cy="12" r="2.5" />
        </Svg>
      );
    case 'hotel':
      return (
        <Svg {...p}>
          <path d="M3 5.5V19M3 15h18v4M21 15v-2.5a3 3 0 0 0-3-3h-7V15" />
          <circle cx="7" cy="12" r="1.5" />
        </Svg>
      );
    case 'igreja':
      return (
        <Svg {...p}>
          <path d="M12 3v4.5M10 5h4" />
          <path d="M5.5 20.5v-8L12 7.5l6.5 5v8z" />
          <path d="M10 20.5V17a2 2 0 0 1 4 0v3.5" />
        </Svg>
      );
    case 'esporte':
      return (
        <Svg {...p}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M5.5 6.5c3 2 3 9 0 11M18.5 6.5c-3 2-3 9 0 11" />
        </Svg>
      );
    case 'rua':
      return (
        <Svg {...p}>
          <path d="M8 3.5 6 20.5M16 3.5l2 17M12 4v2.5M12 10.5v3M12 17.5v3" />
        </Svg>
      );
    default:
      return <IconPlace {...p} />;
  }
}

/** An "Explorar" chip: a place kind riders browse by (counts in docs/como-chegar-roteador.md). */
interface Category {
  /** `?categoria=`: the first kind's code. */
  id: PlaceKind;
  label: string;
  kinds: readonly PlaceKind[];
}

/** In the order riders look for them; "Comércio", "Serviço", "Bairro" and "Rua" stay search-only. */
export const CATEGORIES: readonly Category[] = [
  { id: 'saude', label: 'Saúde', kinds: ['saude'] },
  { id: 'farmacia', label: 'Farmácias', kinds: ['farmacia'] },
  { id: 'mercado', label: 'Mercados', kinds: ['mercado'] },
  { id: 'shopping', label: 'Shoppings', kinds: ['shopping'] },
  { id: 'terminal', label: 'Terminais', kinds: ['terminal'] },
  { id: 'turismo', label: 'Cultura e lazer', kinds: ['turismo'] },
  { id: 'educacao', label: 'Educação', kinds: ['educacao'] },
  { id: 'governo', label: 'Órgãos públicos', kinds: ['governo'] },
  { id: 'parque', label: 'Parques e praças', kinds: ['parque', 'praca'] },
  { id: 'banco', label: 'Bancos', kinds: ['banco'] },
  { id: 'hotel', label: 'Hospedagem', kinds: ['hotel'] },
  { id: 'igreja', label: 'Igrejas', kinds: ['igreja'] },
  { id: 'esporte', label: 'Esporte', kinds: ['esporte'] },
];

// ------------------------------------------------------------------ location helpers

/** The rider's position when one is in use, else null (never asks). */
function riderPos(): { lat: number; lng: number; accuracyM: number } | null {
  const pos = userPos.value;
  return locStatus.value === 'ok' && pos ? pos : null;
}

/** Straight-line distance from the rider, rounded to the fix's uncertainty; null when unknown. */
export function distanceFromRider(lat: number, lng: number): string | null {
  const pos = riderPos();
  return pos ? stopDistanceLabel(haversineM(pos.lat, pos.lng, lat, lng), pos.accuracyM) : null;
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

// ------------------------------------------------------------------ places data

type PlacesState =
  | { status: 'loading' }
  | { status: 'failed'; retry: () => void }
  | { status: 'ready'; mod: PlacesModule; records: readonly PlaceRecord[] };

/** The places chunk and index, loaded on mount (one download per version, then the cache). */
export function usePlaceRecords(): PlacesState {
  const [state, setState] = useState<PlacesState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    ensurePlaces();
    setState({ status: 'loading' });
    loadPlaces()
      .then(async (mod) => {
        // The index the places chunk already decoded, with each place's importance.
        const records = (await mod.preload()).places;
        if (live) setState({ status: 'ready', mod, records });
      })
      .catch(() => {
        if (live) setState({ status: 'failed', retry: () => setAttempt((n) => n + 1) });
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  return state;
}

/** What to say when the places could not load: offline blames the connection, with a retry. */
export function PlacesFailed({ retry }: { retry: () => void }) {
  return (
    <Empty
      action={
        <button type="button" class="btn btn-quiet" onClick={retry}>
          Tentar de novo
        </button>
      }
    >
      {online.value
        ? 'Não foi possível carregar os lugares. Tente de novo em instantes.'
        : 'Sem conexão: os lugares aparecem quando a internet voltar. A busca de pontos funciona offline.'}
    </Empty>
  );
}

// ------------------------------------------------------------------ rows

type AnyPlace = {
  id: string;
  name: string;
  kind: PlaceKind;
  detail: string | null;
  lat: number;
  lng: number;
};

/** A place in a list: kind glyph in the slot, name, meta, straight-line distance at the end. */
function PlaceRow({
  place,
  meta,
  kindLabel,
}: {
  place: AnyPlace;
  meta: string | null;
  kindLabel: string;
}) {
  const dist = distanceFromRider(place.lat, place.lng);
  const where = place.detail ? ` em ${place.detail}` : '';
  const far = dist ? `, a ${dist.replace('~', 'cerca de ')} em linha reta` : '';
  return (
    <li>
      <RouteLink
        to={{ view: 'place', placeId: place.id }}
        class="row"
        aria-label={`${place.name}, lugar, ${kindLabel}${where}${far}. Ver pontos perto.`}
      >
        <span class="row-icon" aria-hidden="true">
          <KindGlyph kind={place.kind} />
        </span>
        <span class="row-main">
          <span translate={false}>{place.name}</span>
          {meta && <span class="muted small">{meta}</span>}
        </span>
        {dist && <span class="row-end num">{dist}</span>}
      </RouteLink>
    </li>
  );
}

// ------------------------------------------------------------------ Perto de você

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
 * Pontos → "Ver todos" (`?aba=pontos&perto=1`, the retired Perto tab): asks for the location once
 * on open, then lists the nearest stops; with a destination, the stops with a direct line there
 * first (lazy trip chunk).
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

function NearSection() {
  const ok = locStatus.value === 'ok';
  return (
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
  );
}

// ------------------------------------------------------------------ Explorar

/** One scrolling row of chips; starts on the leading edge and bleeds past the trailing one. */
function Explore({ title = 'Explorar' }: { title?: string }) {
  return (
    <section aria-labelledby="h-explore">
      <h3 id="h-explore" class="section-title">
        {title}
      </h3>
      <ul class="stops-chips" aria-labelledby="h-explore">
        {CATEGORIES.map((c) => (
          <li key={c.id}>
            <RouteLink to={{ view: 'stops', categoria: c.id }} class="stops-chip">
              <KindGlyph kind={c.id} />
              <span>{c.label}</span>
            </RouteLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ Consultados

function Recent() {
  const net = network.value;
  const ids = recentViews.value.pontos;
  if (!net || !ids.length) return null;
  const stops = ids.map((id) => net.stopById.get(id)).filter((s): s is Stop => !!s);
  if (!stops.length) return null;
  return (
    <section aria-labelledby="h-recent">
      <div class="stops-sec-head">
        <h3 id="h-recent" class="section-title">
          Consultados
        </h3>
        <button
          type="button"
          class="stops-clear"
          aria-label="Limpar pontos consultados"
          onClick={() => clearRecents('pontos')}
        >
          Limpar
        </button>
      </div>
      <ul class="list" aria-labelledby="h-recent">
        {stops.map((s) => (
          <StopRow key={s.id} stop={s} distance={distanceFromRider(s.lat, s.lng)} />
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ search results

type Found = Awaited<ReturnType<PlacesModule['findPlaces']>>;

/** Places for the query (null while the chunk or its index loads; `failed` when it cannot). */
function usePlaces(q: string): { mod: PlacesModule | null; found: Found | null; failed: boolean } {
  const mod = placesModule.value;
  const [found, setFound] = useState<{ q: string; list: Found; failed: boolean } | null>(null);
  // A cold `?busca=` link or a reload never focuses the field, which is what loads the places.
  useEffect(() => {
    if (q.trim()) ensurePlaces();
  }, [q]);
  useEffect(() => {
    if (!mod || !q.trim()) return;
    let live = true;
    mod
      .findPlaces(q, 8)
      .then((list) => live && setFound({ q, list, failed: false }))
      .catch(() => live && setFound({ q, list: [], failed: true }));
    return () => {
      live = false;
    };
  }, [mod, q]);
  const mine = found && found.q === q ? found : null;
  return { mod, found: mine ? mine.list : null, failed: !!mine?.failed };
}

/** Stops and places for the query; lines are one link away in Linhas. */
function Results({ q }: { q: string }) {
  const idx = searchIndex.value;
  const { mod, found, failed } = usePlaces(q);
  const plain = useMemo(() => (idx ? search(idx, q, 60) : []), [idx, q]);
  const stops = plain.filter((r) => r.kind === 'stop').slice(0, 20);
  const lineCount = plain.length - plain.filter((r) => r.kind === 'stop').length;
  const results = mod && found ? mod.mergePlaces(stops, found, q) : stops;
  const pending = !found && !failed;
  useResultCount('stops', results.length, pending, 'resultado', 'resultados');
  if (!idx) return <Loading>Carregando pontos…</Loading>;
  const text = q.trim();
  const toLines = lineCount > 0 && (
    <RouteLink to={{ view: 'lines', q: text }} class="link-btn">
      {lineCount === 1 ? '1 linha' : `${lineCount} linhas`} com “{text}” em Linhas
    </RouteLink>
  );
  const lineFirst = /^\d/.test(text);
  if (!results.length && !pending)
    return (
      <>
        <Empty action={toLines || undefined}>
          Nenhum ponto, rua ou lugar encontrado para “{text}”. Confira o nome ou tente só uma parte
          dele, como “Prainha”.
        </Empty>
        {failed && <OfflinePlacesHint />}
        <Explore title="Ou explore por tipo de lugar" />
      </>
    );
  return (
    <>
      {lineFirst && toLines}
      <ul class="list" aria-label="Resultados da busca">
        {results.map((r) => {
          if (r.kind === 'place') {
            const p = r.place;
            return (
              <PlaceRow
                key={`p${p.id}`}
                place={p}
                meta={mod!.placeMeta(p)}
                kindLabel={mod!.kindLabel(p)}
              />
            );
          }
          if (r.kind === 'stop')
            return (
              <StopRow
                key={`s${r.stop.id}`}
                stop={r.stop}
                distance={distanceFromRider(r.stop.lat, r.stop.lng)}
              />
            );
          return null;
        })}
        {pending && (
          <li class="row muted" aria-hidden="true">
            Buscando lugares…
          </li>
        )}
      </ul>
      {failed && <OfflinePlacesHint />}
      {!lineFirst && toLines}
    </>
  );
}

function OfflinePlacesHint() {
  return (
    <p class="hint">
      {online.value
        ? 'Os lugares não carregaram agora; aparecem na próxima busca.'
        : 'Sem conexão: só pontos na busca. Os lugares aparecem quando a internet voltar.'}
    </p>
  );
}

// ------------------------------------------------------------------ category list

/** Rows shown before "Mostrar mais". */
const CATEGORY_PAGE = 40;

function CategoryView({ cat }: { cat: Category }) {
  const state = usePlaceRecords();
  const [shown, setShown] = useState(CATEGORY_PAGE);
  const pos = riderPos();
  // Recomputed only when the place list, the category or the position changes.
  const lat = pos?.lat;
  const lng = pos?.lng;
  const sorted = useMemo(() => {
    if (state.status !== 'ready') return null;
    const kinds = new Set<PlaceKind>(cat.kinds);
    const list = state.records.filter((p) => kinds.has(p.kind));
    if (lat !== undefined && lng !== undefined) {
      const d = new Map(list.map((p) => [p, haversineM(lat, lng, p.lat, p.lng)]));
      return list.sort((a, b) => d.get(a)! - d.get(b)!);
    }
    return list.sort(
      (a, b) => b.importance - a.importance || a.name.localeCompare(b.name, 'pt-BR'),
    );
  }, [state, cat, lat, lng]);
  const total = sorted?.length ?? 0;
  const subtitle = sorted
    ? `${total} ${total === 1 ? 'lugar' : 'lugares'}${pos ? ', do mais perto ao mais longe' : ''}`
    : undefined;
  return (
    <>
      <ViewHeader title={cat.label} subtitle={subtitle} />
      {state.status === 'loading' && <Loading>Carregando lugares…</Loading>}
      {state.status === 'failed' && <PlacesFailed retry={state.retry} />}
      {state.status === 'ready' && sorted && (
        <>
          {pos ? (
            <p class="hint">Distâncias em linha reta a partir de você.</p>
          ) : locStatus.value === 'pending' ? (
            <LocationNote />
          ) : locStatus.value === 'idle' ? (
            <>
              <p class="hint">Os mais conhecidos primeiro.</p>
              <LocateButton label="Ordenar por distância" quiet />
            </>
          ) : (
            <>
              <LocationNote />
              <p class="hint">Sem sua localização: os mais conhecidos primeiro.</p>
            </>
          )}
          {total === 0 ? (
            <Empty>Nenhum lugar desse tipo no mapa. Procure pelo nome na busca.</Empty>
          ) : (
            <ul class="list" aria-label={cat.label}>
              {sorted.slice(0, shown).map((p) => (
                <PlaceRow
                  key={p.id}
                  place={p}
                  meta={cat.kinds.length > 1 ? state.mod.placeMeta(p) : p.detail}
                  kindLabel={state.mod.kindLabel(p)}
                />
              ))}
            </ul>
          )}
          {total > shown && (
            <button
              type="button"
              class="link-btn more-btn"
              onClick={() => setShown((n) => n + CATEGORY_PAGE)}
            >
              Mostrar mais {Math.min(CATEGORY_PAGE, total - shown)}
            </button>
          )}
          <Attribution mod={state.mod} />
        </>
      )}
    </>
  );
}

/** The ODbL credit wherever places from OpenStreetMap are listed. */
export function Attribution({ mod }: { mod: PlacesModule }) {
  const a = mod.OSM_ATTRIBUTION;
  return (
    <p class="hint stops-attrib">
      Lugares:{' '}
      <a href={a.copyrightUrl} target="_blank" rel="noopener noreferrer">
        {a.text}
      </a>
      .{' '}
      <a href={a.fixTheMapUrl} target="_blank" rel="noopener noreferrer">
        Corrigir o mapa
      </a>
    </p>
  );
}

// ------------------------------------------------------------------ the tab

function Root({ children }: { children: ComponentChildren }) {
  return (
    <>
      <ViewHeader title="Pontos" back={false} />
      <SearchField
        field="stops"
        label="Buscar ponto, rua ou lugar"
        placeholder="Ex.: Alencastro ou UFMT…"
        places
      />
      {children}
    </>
  );
}

export function StopsView({ categoria }: { categoria?: string | undefined }) {
  // Once the rider asked, the nearby list follows them while Pontos is open, as Perto did.
  const asked = locStatus.value !== 'idle';
  useEffect(() => (asked ? watchLocation() : undefined), [asked]);
  const q = queryOf('stops');
  if (categoria) {
    const cat = CATEGORIES.find(
      (c) => c.id === categoria || c.kinds.includes(categoria as PlaceKind),
    );
    if (!cat)
      return (
        <>
          <ViewHeader title="Categoria não encontrada" />
          <Empty
            action={
              <RouteLink to={{ view: 'stops' }} class="link-btn">
                Ver as categorias
              </RouteLink>
            }
          >
            Esse tipo de lugar não existe. Escolha outro em Explorar ou procure pelo nome.
          </Empty>
        </>
      );
    return <CategoryView key={cat.id} cat={cat} />;
  }
  return (
    <Root>
      {q.trim() ? (
        <Results q={q} />
      ) : (
        <>
          <NearSection />
          <Explore />
          <Recent />
        </>
      )}
    </Root>
  );
}
