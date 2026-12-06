import { computed, effect, signal } from '@preact/signals';
import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  FEED_STALE_SEC,
  feedAgeSec,
  feedInfo,
  feedStale,
  feedStatus,
  getEngine,
  loadNetworkOnce,
  network,
  networkError,
  networkExpired,
  online,
  searchIndex,
  trackedCount,
  liveIdle,
} from '../state/app';
import { saverOn } from '../state/saver';
import { ageAgo } from '../state/format';
import { formatYmd } from '../state/time';
import { MARK, markOnce } from '../state/marks';
import { isWide, mapVisible, reducedMotion, sendMapCommand } from '../state/layout';
import { locStatus, requestLocation } from '../state/location';
import {
  hrefFor,
  lastNav,
  navigate,
  route,
  searchQuery,
  setFocusCapture,
  type Route,
} from '../state/router';
import { search } from '../state/search';
import {
  destination,
  pickMode,
  pressedAt,
  listAnnounce,
  tripAnnounce,
  tripModule,
} from '../state/trip';
import { isDark, toggleTheme } from '../state/theme';
import { Empty, Loading } from './common';
import {
  IconFrame,
  IconHome,
  IconLocate,
  IconMinus,
  IconMoon,
  IconPlus,
  IconSearch,
  IconStar,
  IconStop,
  IconSun,
} from './icons';
import { bindMapControls, Panel } from './Panel';
import { FavsView, HomeView, NearView, SearchField, SearchView } from './views/Home';
import { Trip } from './TripSlot';
import { LocationCardSlot } from './location/lazy';

/**
 * A view in its own chunk (kept out of the entry, precached by the service worker), fetched when
 * it is about to open: on pointer-down or focus of a link to it (see prefetchViews), else on render.
 * Never at idle: three chunks nobody opened cost riders 11.5 kB and 3 requests on every cold start.
 */
function lazyView<M>(load: () => Promise<M>) {
  const mod = signal<M | null>(null);
  let pending: Promise<unknown> | null = null;
  const fetch = () =>
    (pending ??= load().then(
      (m) => (mod.value = m),
      () => (pending = null),
    ));
  const render = (draw: (m: M) => JSX.Element): JSX.Element => {
    const m = mod.value;
    if (m) return draw(m);
    void fetch();
    // Opened before its chunk arrived (a map tap): say so only if the wait is noticeable.
    return (
      <div class="appear-late">
        <Loading>Carregando…</Loading>
      </div>
    );
  };
  return { render, fetch, mod };
}
const lineView = lazyView(() => import('./views/LineView'));
const vehicleView = lazyView(() => import('./views/VehicleView'));
const stopView = lazyView(() => import('./views/StopView'));
/** Route parameter of a link → the view chunk it opens. */
const VIEW_PARAMS = [
  ['linha', lineView],
  ['ponto', stopView],
  ['veiculo', vehicleView],
] as const;

/**
 * Starts a detail view's chunk on pointer-down or focus of a link to it: the press-to-click gap
 * (about 100 ms on a phone) covers most of the fetch, and nothing loads for views never opened.
 */
function prefetchViews(): () => void {
  const onIntent = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.('a[href]');
    if (!a) return;
    const params = new URL((a as HTMLAnchorElement).href, location.href).searchParams;
    for (const [key, view] of VIEW_PARAMS) if (params.has(key)) void view.fetch();
  };
  document.addEventListener('pointerdown', onIntent, { capture: true, passive: true });
  document.addEventListener('focusin', onIntent, { capture: true });
  return () => {
    document.removeEventListener('pointerdown', onIntent, { capture: true });
    document.removeEventListener('focusin', onIntent, { capture: true });
  };
}

const STATUS_TEXT = {
  connecting: 'Conectando…',
  live: 'Ao vivo',
  reconnecting: 'Reconectando…',
  offline: 'Sem conexão',
  paused: 'Em pausa',
} as const;

/**
 * Age of the newest position, with its noun: "atualizado há 23 s", so "agora" never reads as part
 * of the status ("Sem conexão agora"). Below 360 px the noun drops before "há …" (app.css), where
 * the "·" and "há" already mark it as an age; it stays before "agora".
 */
const updatedAgo = (age: number) => {
  const text = ageAgo(age);
  return (
    <>
      <span class={text.startsWith('há') ? 'chip-age-noun' : undefined}>atualizado </span>
      {text}
    </>
  );
};

/** Chip text with nothing to show: the feed is not polled at all (src/state/interest.ts). */
const IDLE_TEXT = 'Nenhuma linha no mapa';

function StatusChip() {
  const idle = liveIdle.value;
  const s = online.value ? (idle ? 'paused' : feedStatus.value) : 'offline';
  const age = idle ? null : feedAgeSec.value;
  const old = s === 'live' && age !== null && age > FEED_STALE_SEC;
  const n = trackedCount.value;
  return (
    <div class={`chip-status st-${s}${old ? ' st-old' : ''}`} data-tracked={n}>
      <span class="dot" aria-hidden="true" />
      <span>{old ? 'Dados atrasados' : idle && s === 'paused' ? IDLE_TEXT : STATUS_TEXT[s]}</span>
      {/* Off the live state an age of "agora" says nothing yet: it shows from "há 5 s". */}
      {age !== null && (s === 'live' || age >= 5) && (
        <span class="chip-age num">
          <span aria-hidden="true">· </span>
          {updatedAgo(age)}
        </span>
      )}
      <span class="sr-only">, {n} ônibus acompanhados</span>
    </div>
  );
}

/**
 * The one polite live region, present from the first paint: result counts in search, the
 * endpoint chooser and the trip options (`listAnnounce`, set by those views), otherwise loading
 * and connection changes. Views and notices carry no live role of their own.
 */
const statusMessage = computed(() => {
  if (networkError.value) return 'Não foi possível carregar as linhas.';
  if (!network.value) return 'Carregando linhas…';
  const counted = listAnnounce.value;
  if (counted && counted.view === route.value.view && !tripAnnounce.value) return counted.text;
  if (route.value.view === 'search') {
    const q = searchQuery.value.trim();
    const idx = searchIndex.value;
    if (!q || !idx) return '';
    void trackedCount.value; // recount once the fleet arrives
    const fleet = (getEngine()?.views(Date.now()) ?? []).map((v) => v.fix);
    const n = search(idx, q, undefined, fleet).length;
    return n === 0 ? `Nada encontrado para “${q}”.` : n === 1 ? '1 resultado.' : `${n} resultados.`;
  }
  const said = tripAnnounce.value;
  if (said && route.value.view === 'trip') return said;
  const s = online.value ? feedStatus.value : 'offline';
  if (s === 'offline') return 'Sem conexão. Horários programados continuam disponíveis.';
  if (liveIdle.value) return IDLE_TEXT;
  if (feedStale.value) return 'Dados ao vivo atrasados.';
  return STATUS_TEXT[s];
});

function StatusRegion() {
  return (
    <div class="sr-only" role="status">
      {statusMessage.value}
    </div>
  );
}

/** Plain-language notices about data that cannot be trusted right now. */
function Notices() {
  const off = !online.value || feedStatus.value === 'offline';
  const stale = feedStale.value;
  const age = feedAgeSec.value;
  const expired = networkExpired.value;
  const f = feedInfo.value;
  // Data saver lowers freshness: say so wherever live positions are on screen.
  const saver = saverOn.value && !liveIdle.value && !off;
  if (!off && !stale && !expired && !saver) return null;
  return (
    <div class="notices">
      {saver && (
        <p class="notice">Economia de dados ligada: as posições ao vivo chegam a cada 1 min.</p>
      )}
      {off ? (
        <p class="notice notice-warn">
          Sem conexão. Linhas, pontos e horários programados funcionam offline; as posições ao vivo
          precisam de internet.
        </p>
      ) : (
        stale && (
          <p class="notice notice-warn">
            {age !== null
              ? `Dados ao vivo atrasados: a posição mais recente chegou ${ageAgo(age)}.`
              : 'Dados ao vivo atrasados.'}{' '}
            As previsões podem não refletir onde os ônibus estão.
          </p>
        )
      )}
      {expired && f && (
        <p class="notice">
          Os dados de linhas e horários valiam até {formatYmd(f.end)}. Trajetos e horários podem ter
          mudado.
        </p>
      )}
    </div>
  );
}

function ThemeButton() {
  const dark = isDark.value;
  return (
    <button
      type="button"
      class="icon-btn floating theme-btn"
      onClick={toggleTheme}
      aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
    >
      <span class="swap" data-on={String(!dark)} aria-hidden="true">
        <IconMoon />
      </span>
      <span class="swap" data-on={String(dark)} aria-hidden="true">
        <IconSun />
      </span>
    </button>
  );
}

function MapView() {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    import('../map/controller')
      .then((m) => {
        if (!cancelled && ref.current) dispose = m.mountMap(ref.current);
      })
      .catch((err: unknown) => {
        console.error('map failed to load', err);
        setFailed(true);
      });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);
  return (
    <div class="map" ref={ref}>
      {failed && (
        <p class="map-msg">Não foi possível carregar o mapa. As previsões continuam no painel.</p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ focus and title per view

/** Same key = same view: switching direction inside a line keeps focus where it is. */
const viewKey = (r: Route): string =>
  r.view === 'line'
    ? `line:${r.lineId}`
    : r.view === 'stop'
      ? `stop:${r.stopId}`
      : r.view === 'vehicle'
        ? `vehicle:${r.vehicleId}`
        : r.view === 'trip'
          ? `trip:${r.option ?? ''}`
          : r.view === 'choose'
            ? `choose:${r.end}`
            : r.view;

const TEXT_KEY = 'text:';
/** Leading text of a control, enough to tell rows apart (live ETAs further on may change). */
const leadText = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

/**
 * Describes the focused panel control so Back can focus it again: a selector (link href, data-id,
 * accessible name), else `text:` plus its leading text for unnamed buttons.
 */
function describeFocus(): string | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || !el.closest('#painel')) return null;
  const href = el.getAttribute('href');
  if (el.tagName === 'A' && href) return `a[href="${CSS.escape(href)}"]`;
  const id = el.closest('[data-id]')?.getAttribute('data-id');
  if (id) return `[data-id="${CSS.escape(id)}"]`;
  const label = el.getAttribute('aria-label');
  if (label) return `${el.tagName.toLowerCase()}[aria-label="${CSS.escape(label)}"]`;
  const text = leadText(el);
  return text ? `${TEXT_KEY}${el.tagName.toLowerCase()}:${text}` : null;
}

function findDescribed(root: HTMLElement, d: string): HTMLElement | null {
  if (!d.startsWith(TEXT_KEY)) return root.querySelector<HTMLElement>(d);
  const rest = d.slice(TEXT_KEY.length);
  const i = rest.indexOf(':');
  const tag = rest.slice(0, i);
  const text = rest.slice(i + 1);
  for (const el of root.querySelectorAll<HTMLElement>(tag)) if (leadText(el) === text) return el;
  return null;
}

/**
 * After a view change, focus moves to the view's heading (`[data-view-heading]`, else the panel),
 * or on Back to the control that opened the view we left, when it still exists. Typing in the
 * search field is never interrupted, and the first load moves nothing.
 */
function focusView(r: Route): void {
  const main = document.getElementById('painel');
  if (!main) return;
  const active = document.activeElement;
  // Typing in the search field, or a tab just activated in the bar: focus stays where it is.
  if (active instanceof HTMLInputElement || active?.closest('.nav')) return;
  const nav = lastNav.peek();
  if (nav.kind === 'pop' && nav.restore) {
    const el = findDescribed(main, nav.restore);
    if (el) return el.focus();
  }
  if (r.view === 'search') {
    main.querySelector<HTMLInputElement>('.search input')?.focus();
    return;
  }
  // The view title (`ViewHeader`); visually hidden headings are skipped, focus must be visible.
  const h = main.querySelector<HTMLElement>('[data-view-heading], .view-head h2');
  if (h) {
    if (!h.hasAttribute('tabindex')) h.tabIndex = -1;
    h.focus();
  } else main.focus({ preventScroll: true });
}

function useViewFocus(r: Route): void {
  const key = viewKey(r);
  // A view in a lazy chunk has its heading once the chunk is in.
  const ready =
    r.view === 'line'
      ? !!lineView.mod.value
      : r.view === 'vehicle'
        ? !!vehicleView.mod.value
        : r.view === 'stop'
          ? !!stopView.mod.value
          : r.view === 'trip' || r.view === 'choose'
            ? !!tripModule.value
            : true;
  useLayoutEffect(() => {
    if (lastNav.peek().kind === 'init' || !ready) return;
    // One frame later: views that render their header after a data read have it by then.
    const id = requestAnimationFrame(() => focusView(r));
    return () => cancelAnimationFrame(id);
  }, [key, ready]);
}

function viewTitle(r: Route): string | null {
  const net = network.value;
  switch (r.view) {
    case 'line': {
      const l = net?.lineById.get(r.lineId);
      return l ? `${l.numero} ${l.nome}` : net ? 'Linha não encontrada' : null;
    }
    case 'stop':
      return net?.stopById.get(r.stopId)?.nome ?? (net ? 'Ponto não encontrado' : null);
    case 'vehicle': {
      const p = getEngine()?.view(r.vehicleId, Date.now())?.fix.prefixo;
      return p ? `Carro ${p}` : 'Ônibus';
    }
    case 'trip':
      return tripModule.value?.tripTitle(r) ?? 'Como chegar';
    default:
      return null; // the tabs keep the app's name
  }
}

/** `document.title` names the open line, stop or bus; tabs keep "Parada". */
function startTitle(): () => void {
  return effect(() => {
    const t = viewTitle(route.value);
    document.title = t ? `${t} · Parada` : 'Parada';
  });
}

function PanelContent() {
  const r = route.value;
  const loaded = !!network.value;
  useLayoutEffect(() => {
    if (!loaded) return;
    markOnce(MARK.interactive);
  }, [loaded]);
  useEffect(prefetchViews, []);
  useViewFocus(r);
  if (networkError.value) {
    return (
      <Empty
        action={
          <button type="button" class="btn" onClick={() => void loadNetworkOnce()}>
            Tentar de novo
          </button>
        }
      >
        Não foi possível carregar as linhas. Verifique sua conexão.
      </Empty>
    );
  }
  if (pickMode.value) return <Trip>{(m) => <m.MapPickPanel />}</Trip>;
  const showSearch = r.view === 'home' || r.view === 'search';
  // The field first: at the peek snap a notice must never push the view's main control off screen.
  return (
    <>
      {pressedAt.value && <Trip>{(m) => <m.MapPressCard />}</Trip>}
      {showSearch && <SearchField />}
      <Notices />
      {!network.value ? (
        <Loading>Carregando linhas…</Loading>
      ) : r.view === 'search' ? (
        <SearchView />
      ) : r.view === 'favs' ? (
        <FavsView />
      ) : r.view === 'near' ? (
        <NearView to={r.to} />
      ) : r.view === 'line' ? (
        lineView.render((m) => (
          <m.LineView key={r.lineId} lineId={r.lineId} trajetoId={r.trajetoId} />
        ))
      ) : r.view === 'stop' ? (
        stopView.render((m) => <m.StopView key={r.stopId} stopId={r.stopId} to={r.to} />)
      ) : r.view === 'vehicle' ? (
        vehicleView.render((m) => <m.VehicleView key={r.vehicleId} vehicleId={r.vehicleId} />)
      ) : r.view === 'trip' ? (
        <Trip>{(m) => <m.TripView r={r} />}</Trip>
      ) : r.view === 'choose' ? (
        <Trip>{(m) => <m.ChooseView key={r.end} r={r} />}</Trip>
      ) : (
        <HomeView />
      )}
    </>
  );
}

const RECENTER_LABEL: Partial<Record<Route['view'], string>> = {
  line: 'Enquadrar a linha no mapa',
  stop: 'Centralizar o ponto no mapa',
  vehicle: 'Seguir o ônibus no mapa',
};

/**
 * Zoom, my location and recentre, grouped at the trailing edge just above the sheet. On phones the
 * sheet moves the stack (`bindMapControls`) with the same value as its own edge, drag included. At
 * the full snap the stack leaves after the sheet has covered it, not before.
 */
function MapControls() {
  const wide = isWide.value;
  const show = wide || mapVisible.value;
  const [gone, setGone] = useState(!show);
  useEffect(() => {
    if (show) return setGone(false);
    const t = setTimeout(() => setGone(true), reducedMotion.peek() ? 0 : 320); // --dur-sheet
    return () => clearTimeout(t);
  }, [show]);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    bindMapControls(wide ? null : ref.current);
    return () => bindMapControls(null);
  }, [wide, gone]);
  if (!show && gone) return null;
  const recenter = RECENTER_LABEL[route.value.view];
  return (
    <div ref={ref} class="map-controls" role="group" aria-label="Controles do mapa" inert={!show}>
      <div class="ctrl-group ctrl-zoom">
        <button
          type="button"
          class="ctrl"
          aria-label="Aproximar"
          onClick={() => sendMapCommand('zoomIn')}
        >
          <IconPlus size={20} />
        </button>
        <button
          type="button"
          class="ctrl"
          aria-label="Afastar"
          onClick={() => sendMapCommand('zoomOut')}
        >
          <IconMinus size={20} />
        </button>
      </div>
      <div class="ctrl-group">
        <button
          type="button"
          class="ctrl"
          aria-label="Mostrar minha localização"
          aria-busy={locStatus.value === 'pending'}
          onClick={requestLocation}
        >
          <IconLocate size={20} />
        </button>
        {recenter && (
          <button
            type="button"
            class="ctrl"
            aria-label={recenter}
            onClick={() => sendMapCommand('recenter')}
          >
            <IconFrame size={20} />
          </button>
        )}
      </div>
    </div>
  );
}

type Tab = 'home' | 'search' | 'near' | 'favs';
/** Outline glyphs, filled on the active tab (search has no filled form). */
const TABS: { view: Tab; label: string; icon: (on: boolean) => JSX.Element }[] = [
  { view: 'home', label: 'Início', icon: (on) => <IconHome size={22} filled={on} /> },
  { view: 'search', label: 'Buscar', icon: () => <IconSearch size={22} /> },
  { view: 'near', label: 'Perto', icon: (on) => <IconStop size={22} filled={on} /> },
  { view: 'favs', label: 'Favoritos', icon: (on) => <IconStar size={22} filled={on} /> },
];
const isTab = (v: Route['view']): v is Tab =>
  v === 'home' || v === 'search' || v === 'near' || v === 'favs';

/** Thumb-reach navigation: a bar under the sheet on phones, the top row of the side panel on desktop. */
export function NavBar() {
  const current = route.value.view;
  const dest = destination.value;
  const tabRoute = (view: Tab): Route => (view === 'near' && dest ? { view, to: dest } : { view });
  const open = (view: Tab) => {
    if (view !== current)
      navigate(tabRoute(view), { replace: isTab(current) && current !== 'home' });
    if (view === 'search')
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.search input')?.focus(),
      );
  };
  return (
    <nav class="nav" aria-label="Navegação principal">
      {TABS.map((t) => (
        <a
          key={t.view}
          class="nav-tab"
          href={hrefFor(tabRoute(t.view))}
          aria-current={current === t.view ? 'page' : undefined}
          onClick={(e) => {
            // Ctrl, Cmd, Shift or middle click: the browser opens the link as usual.
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            open(t.view);
          }}
        >
          {t.icon(current === t.view)}
          <span>{t.label}</span>
        </a>
      ))}
    </nav>
  );
}

/** `?diag=loc`: the hidden location diagnostics (src/ui/location/Diag.tsx), loaded only then. */
const DIAG_LOC = new URLSearchParams(location.search).get('diag') === 'loc';
function LocDiagSlot() {
  const [Diag, setDiag] = useState<(() => JSX.Element) | null>(null);
  useEffect(() => {
    void import('./location/Diag').then((m) => setDiag(() => m.LocDiag));
  }, []);
  return Diag ? <Diag /> : null;
}

export function App() {
  const wide = isWide.value;
  useEffect(() => {
    setFocusCapture(describeFocus);
    return startTitle();
  }, []);
  return (
    <>
      <a
        class="skip"
        href="#painel"
        onClick={(e) => {
          // A hash navigation would fire popstate and reset the route: move focus by hand.
          e.preventDefault();
          document.getElementById('painel')?.focus();
        }}
      >
        Ir para o painel
      </a>
      <h1 class="sr-only">Parada: ônibus ao vivo</h1>
      <StatusRegion />
      <MapView />
      {pickMode.value && tripModule.value && <tripModule.value.PickCrosshair />}
      <div class="topbar">
        <StatusChip />
        <ThemeButton />
      </div>
      <Panel nav={<NavBar />}>
        <PanelContent />
      </Panel>
      <MapControls />
      <LocationCardSlot />
      {DIAG_LOC && <LocDiagSlot />}
      {!wide && <NavBar />}
    </>
  );
}
