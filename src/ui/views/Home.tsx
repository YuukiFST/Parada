import { useEffect, useState } from 'preact/hooks';
import {
  clock,
  favorites,
  getEngine,
  liveIdle,
  network,
  searchIndex,
  trackedCount,
} from '../../state/app';
import { saverOn, setSaver } from '../../state/saver';
import { sheetSnap } from '../../state/layout';
import {
  locStatus,
  nearestStops,
  requestLocation,
  userPos,
  watchLocation,
} from '../../state/location';
import { LocationNoteSlot as LocationNote } from '../location/lazy';
import { stopDistanceLabel } from '../location/distance';
import { goBack, navigate, route, searchQuery } from '../../state/router';
import { search } from '../../state/search';
import {
  ensurePlaces,
  ensureTrip,
  pickMode,
  placesModule,
  recents,
  RECENTS_SHOWN,
  saved,
  type PlacesModule,
} from '../../state/trip';
import { parseEndpoint, type Endpoint } from '../../state/url';
import { Trip } from '../TripSlot';
import { Empty, Fleet, LineRow, Loading, ViewHeader, RouteLink, useResultCount } from '../common';
import {
  IconBack,
  IconBus,
  IconClose,
  IconHome,
  IconLocate,
  IconPlace,
  IconSearch,
  IconStop,
} from '../icons';

export function SearchField() {
  const inSearch = route.value.view === 'search';
  const q = searchQuery.value;
  return (
    <div class="search" role="search">
      {inSearch ? (
        <button type="button" class="icon-btn" onClick={goBack} aria-label="Fechar busca">
          <IconBack />
        </button>
      ) : (
        <span class="search-icon" aria-hidden="true">
          <IconSearch />
        </span>
      )}
      <input
        type="search"
        name="busca"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        spellcheck={false}
        placeholder="Ex.: 609B, Alencastro ou Shopping…"
        aria-label="Buscar linha, ponto, lugar ou carro"
        value={q}
        onFocus={() => {
          sheetSnap.value = 'full';
          ensurePlaces();
        }}
        onInput={(e) => {
          searchQuery.value = e.currentTarget.value;
          if (route.peek().view !== 'search') navigate({ view: 'search' });
        }}
      />
      {q && (
        <button
          type="button"
          class="icon-btn"
          aria-label="Limpar busca"
          onClick={(e) => {
            searchQuery.value = '';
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

export function SearchView() {
  const idx = searchIndex.value;
  const q = searchQuery.value;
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
  useResultCount('search', results.length, !q.trim() || placesPending, 'resultado', 'resultados');
  if (!idx) return <Loading>Carregando linhas…</Loading>;
  if (!q.trim())
    return (
      <>
        <Empty>Digite o número da linha, o nome do ponto, um lugar ou o número do carro</Empty>
        <GoToSection />
      </>
    );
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

/** "Ir para": Casa, Trabalho, up to 3 recent destinations, "Escolher no mapa". */
function GoToSection() {
  const s = saved.value;
  const rec = recents.value.slice(0, RECENTS_SHOWN);
  return (
    <section aria-labelledby="h-goto">
      <h3 id="h-goto" class="section-title">
        Ir para
      </h3>
      <ul class="list">
        {(['casa', 'trabalho'] as const).map((w) => {
          const label = w === 'casa' ? 'Casa' : 'Trabalho';
          const icon = (
            <span class="row-icon" aria-hidden="true">
              {w === 'casa' ? (
                <IconHome size={20} stroke={1.5} />
              ) : (
                <IconPlace size={20} stroke={1.5} />
              )}
            </span>
          );
          return s[w] ? (
            <li key={w} class="goto-row">
              <RouteLink class="row" to={{ view: 'trip', to: { kind: w } }}>
                {icon}
                <span class="row-main">{label}</span>
              </RouteLink>
              <RouteLink
                class="link-btn"
                to={{ view: 'choose', end: w }}
                aria-label={`Alterar ${w}`}
              >
                Alterar
              </RouteLink>
            </li>
          ) : (
            <li key={w}>
              <RouteLink class="row" to={{ view: 'choose', end: w }}>
                {icon}
                <span class="row-main">{w === 'casa' ? 'Definir casa' : 'Definir trabalho'}</span>
              </RouteLink>
            </li>
          );
        })}
        {rec.map((p) => {
          const e: Endpoint | null = parseEndpoint(p.token);
          return (
            e && (
              <li key={p.token}>
                <RouteLink class="row" to={{ view: 'trip', to: e }}>
                  <span class="row-icon" aria-hidden="true">
                    <IconPlace size={20} stroke={1.5} />
                  </span>
                  <span class="row-main">
                    <span translate={false}>{p.name}</span>
                    {p.detail && <span class="muted small">{p.detail}</span>}
                  </span>
                </RouteLink>
              </li>
            )
          );
        })}
        <li>
          <button
            type="button"
            class="row"
            onClick={() => {
              void ensureTrip();
              pickMode.value = { end: 'para', ctx: {} };
              sheetSnap.value = 'peek';
            }}
          >
            <span class="row-icon" aria-hidden="true">
              <IconLocate size={20} stroke={1.5} />
            </span>
            <span class="row-main">Escolher no mapa</span>
          </button>
        </li>
      </ul>
    </section>
  );
}

export function FavList({ limit }: { limit?: number }) {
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
      <ul class="list">
        {shownLines.map((l) => (
          <LineRow key={`l${l.id}`} line={l} />
        ))}
        {shownStops.map((s) => (
          <li key={`s${s.id}`}>
            <RouteLink to={{ view: 'stop', stopId: s.id }} class="row">
              <span class="row-icon" aria-hidden="true">
                <IconStop size={20} stroke={1.5} />
              </span>
              <span class="row-main" translate={false}>
                {s.nome}
              </span>
            </RouteLink>
          </li>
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
      <FavList />
    </>
  );
}

function Nearby() {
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
        {near.map(({ stop, distM }) => (
          <li key={stop.id}>
            <RouteLink to={{ view: 'stop', stopId: stop.id }} class="row">
              <span class="row-icon" aria-hidden="true">
                <IconStop size={20} stroke={1.5} />
              </span>
              <span class="row-main" translate={false}>
                {stop.nome}
              </span>
              <span class="row-end num">{stopDistanceLabel(distM, pos.accuracyM)}</span>
            </RouteLink>
          </li>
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
 * The "Perto" tab: asks for the location once on open, then lists the nearest stops; with a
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

/**
 * What the map shows on Início: only the favourite lines' buses, so the rider learns why the map
 * is empty and how to fill it.
 */
function MapScopeHint() {
  const has = favorites.value.lines.length > 0;
  return (
    <p class="hint">
      {liveIdle.value || !has
        ? 'O mapa mostra os ônibus de uma linha ou ponto que você abrir. Ou marque linhas favoritas para vê‑las aqui.'
        : 'No mapa: os ônibus das suas linhas favoritas.'}
    </p>
  );
}

/**
 * "Economia de dados": two radios drawn as a segmented switch, so the state reads on the control
 * itself (r2 audit, F5), and what it costs in freshness said under it.
 */
function SaverToggle() {
  const on = saverOn.value;
  return (
    <fieldset class="saver-pick" aria-describedby="saver-hint">
      <legend class="section-title">Economia de dados</legend>
      <div class="seg-switch">
        {(
          [
            [false, 'Desligada'],
            [true, 'Ligada'],
          ] as const
        ).map(([value, text]) => (
          <label key={text}>
            <input
              type="radio"
              class="sr-only"
              name="economia"
              checked={on === value}
              onChange={() => setSaver(value)}
            />
            {text}
          </label>
        ))}
      </div>
      <p class="hint" id="saver-hint">
        {on
          ? 'As posições ao vivo chegam a cada 1 min, em vez de a cada 15 a 30 s.'
          : 'Ligue para receber as posições a cada 1 min e gastar menos internet.'}
      </p>
    </fieldset>
  );
}

export function HomeView() {
  return (
    <>
      <h2 class="sr-only">Início</h2>
      <MapScopeHint />
      <section aria-labelledby="h-favs">
        <h3 id="h-favs" class="section-title">
          Favoritos
        </h3>
        <FavList limit={4} />
      </section>
      <GoToSection />
      <section aria-labelledby="h-near">
        <h3 id="h-near" class="section-title">
          Perto de você
        </h3>
        {/* A shortcut on Início, not its task: the fill stays with Perto (r2 audit, F2). */}
        <LocateButton label="Ver pontos perto de mim" quiet />
        <Nearby />
      </section>
      <SaverToggle />
    </>
  );
}
