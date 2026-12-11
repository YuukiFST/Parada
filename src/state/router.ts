import { batch, effect, signal } from '@preact/signals';
import type { Network } from '../core/types';
import { usingFakes } from './deps';
import { readFavorites, safeLocalStorage } from './favorites';
import {
  decodeUrl,
  encodeUrl,
  pickDevParams,
  resolveLineKey,
  type ChooseEnd,
  type Endpoint,
  type TimetableDay,
  type TripParams,
  type UrlRoute,
} from './url';

/** The five tabs of the navigation bar, in their order (docs/design/r4/LACUNAS-PONTOOS.md, 3.b). */
export type Tab = 'lines' | 'stops' | 'go' | 'favs' | 'settings';
export const TABS: readonly Tab[] = ['lines', 'stops', 'go', 'favs', 'settings'];

export type Route =
  /**
   * Linhas; its field's query is `queryOf('lines')` (`?aba=linhas&busca=`). `q` only seeds the
   * field on navigation (a cross-link from Pontos); the router keeps it in the field, not the route.
   */
  | { view: 'lines'; q?: string }
  /** Pontos; its field's query is `queryOf('stops')`; `categoria` is an "Explorar" chip (a place kind). */
  | { view: 'stops'; q?: string; categoria?: string }
  /** Pontos → "Perto de você" → "Ver todos": the full nearby list (`?aba=pontos&perto=1`). */
  | { view: 'near'; to?: Endpoint }
  /** Ir para: the trip entry (Casa, Trabalho, recent destinations, "Escolher no mapa"). */
  | { view: 'go' }
  | { view: 'favs' }
  | { view: 'settings' }
  /** `horarios`: the line's full timetable for that day type, over the line view. */
  | { view: 'line'; lineId: string; trajetoId?: string; horarios?: TimetableDay }
  /** `aPartir` ("01:00"): "Mais tarde" shifted the planned section to that time. */
  | { view: 'stop'; stopId: string; to?: Endpoint; aPartir?: string }
  | { view: 'vehicle'; vehicleId: string }
  /** A place (`lugar:` ids of places.json) with the stops around it. */
  | { view: 'place'; placeId: string }
  /** "Como chegar": the trip list, or with `option` the trip detail. */
  | { view: 'trip'; to: Endpoint; from?: Endpoint; option?: string; walkM?: number }
  /** The endpoint chooser (search limited to places and stops), with the trip it returns to. */
  | ({ view: 'choose'; end: ChooseEnd } & TripParams);

interface HistState {
  parada: 1;
  depth: number;
  route: Route;
}

/** The tab a route belongs to, or null for a view any tab can open (line, stop, bus). */
export function tabOf(r: Route): Tab | null {
  switch (r.view) {
    case 'lines':
    case 'go':
    case 'favs':
    case 'settings':
      return r.view;
    case 'stops':
    case 'near':
    case 'place':
      return 'stops';
    case 'trip':
    case 'choose':
      return 'go';
    default:
      return null;
  }
}

/**
 * The route with no view in the URL (a cold open, Back past the first entry): Favoritos when the
 * rider has any favourite (the map draws those lines), else Linhas.
 */
export function openingRoute(): Route {
  const f = readFavorites(safeLocalStorage());
  return f.lines.length || f.stops.length ? { view: 'favs' } : { view: 'lines' };
}

export const route = signal<Route>(openingRoute());
/**
 * A text field that searches: Linhas, Pontos, and the endpoint chooser for each end (origin,
 * destination, Casa, Trabalho). Each owns its own query (owner's bug, 2026-12-05: "604" typed in
 * the main search showed up in the workplace field).
 */
export type FieldId = 'lines' | 'stops' | `choose:${ChooseEnd}`;
/** The field a route shows, if any. */
export const fieldOf = (r: Route): FieldId | null =>
  r.view === 'lines' || r.view === 'stops'
    ? r.view
    : r.view === 'choose'
      ? `choose:${r.end}`
      : null;
/**
 * The text typed in each field; kept so it survives opening a row and coming back, and in
 * `?busca=` of the field's own URL. A tab tap clears its tab's field; opening the chooser starts
 * its field empty.
 */
const queries = signal<Partial<Record<FieldId, string>>>({});
/** A field's query (reads the signal: a component re-renders when it changes). */
export const queryOf = (f: FieldId): string => queries.value[f] ?? '';
export function setQuery(f: FieldId, q: string): void {
  if ((queries.peek()[f] ?? '') !== q) queries.value = { ...queries.peek(), [f]: q };
}
const peekQuery = (f: FieldId | null): string => (f ? (queries.peek()[f] ?? '') : '');
/** The tab the bar marks: the open route's, else the last tab the rider was on (a detail view). */
export const activeTab = signal<Tab>(tabOf(route.peek()) ?? 'lines');

/**
 * How the current route was reached, for focus handling in the UI: `init` (first load or a deep
 * link), `push`, `replace`, or `pop` (Back/Forward). On `pop`, `restore` describes the control
 * that was activated to leave this view, as captured by `setFocusCapture`.
 */
export type NavKind = 'init' | 'push' | 'replace' | 'pop';
export const lastNav = signal<{ kind: NavKind; restore: string | null }>({
  kind: 'init',
  restore: null,
});

let depth = 0;
/** Our history entries under the current one (0: the first entry, Back would leave the app). */
export const navDepth = (): number => depth;
let net: Network | null = null;
/** Deep-link resolution (line numbers, legacy links) is pending until the network arrives. */
let pendingUrl: UrlRoute | null = null;
let captureFocus: () => string | null = () => null;
/** URL of a view -> the control that was activated to leave it (for Back). */
const focusByUrl = new Map<string, string>();

/** The UI tells the router how to describe the focused control before a view is left. */
export function setFocusCapture(fn: () => string | null): void {
  captureFocus = fn;
}

function toUrlRoute(r: Route): UrlRoute {
  const q = 'q' in r && r.q !== undefined ? r.q : peekQuery(fieldOf(r));
  switch (r.view) {
    case 'line': {
      const base: UrlRoute = { kind: 'line', key: r.lineId };
      return {
        ...base,
        ...(r.trajetoId ? { trajetoId: r.trajetoId } : {}),
        ...(r.horarios ? { horarios: r.horarios } : {}),
      };
    }
    case 'stop':
      return {
        kind: 'stop',
        stopId: r.stopId,
        ...(r.to ? { to: r.to } : {}),
        ...(r.aPartir ? { aPartir: r.aPartir } : {}),
      };
    case 'vehicle':
      return { kind: 'vehicle', vehicleId: r.vehicleId };
    case 'place':
      return { kind: 'place', placeId: r.placeId };
    case 'trip':
      return { kind: 'trip', to: r.to, ...tripExtras(r) };
    case 'choose':
      return { kind: 'choose', end: r.end, q, ...tripExtras(r) };
    case 'near':
      return r.to ? { kind: 'tab', tab: 'perto', to: r.to } : { kind: 'tab', tab: 'perto' };
    case 'lines':
      return q ? { kind: 'tab', tab: 'linhas', q } : { kind: 'tab', tab: 'linhas' };
    case 'stops':
      return {
        kind: 'tab',
        tab: 'pontos',
        ...(q ? { q } : {}),
        ...(r.categoria ? { categoria: r.categoria } : {}),
      };
    case 'go':
      return { kind: 'tab', tab: 'ir' };
    case 'favs':
      return { kind: 'tab', tab: 'favoritos' };
    case 'settings':
      return { kind: 'tab', tab: 'ajustes' };
  }
}

/** The optional trip fields that are set (never `undefined` keys). */
function tripExtras(x: TripParams & { option?: string | undefined }) {
  return {
    ...(x.to ? { to: x.to } : {}),
    ...(x.from ? { from: x.from } : {}),
    ...(x.walkM ? { walkM: x.walkM } : {}),
    ...(x.option ? { option: x.option } : {}),
  };
}

/** Resolves a decoded URL; `n` is needed only for `line` (null resolves the others). */
function fromUrlRoute(u: UrlRoute, n: Network | null): Route {
  switch (u.kind) {
    case 'line': {
      const extras = {
        ...(u.trajetoId ? { trajetoId: u.trajetoId } : {}),
        ...(u.horarios ? { horarios: u.horarios } : {}),
      };
      if (!n) return { view: 'line', lineId: u.key, ...extras };
      const res = resolveLineKey(u.key, n.lineById, n.lines);
      if (res.kind === 'line') return { view: 'line', lineId: res.lineId, ...extras };
      if (res.kind === 'ambiguous') {
        // An old ?linha=<numero> link for a duplicated number: let the rider pick in Linhas.
        setQuery('lines', res.numero);
        return { view: 'lines' };
      }
      // Unknown key: keep it as id so the line view shows its "not found" state.
      return { view: 'line', lineId: `?${u.key}` };
    }
    case 'stop':
      return {
        view: 'stop',
        stopId: u.stopId,
        ...(u.to ? { to: u.to } : {}),
        ...(u.aPartir ? { aPartir: u.aPartir } : {}),
      };
    case 'vehicle':
      return { view: 'vehicle', vehicleId: u.vehicleId };
    case 'place':
      return { view: 'place', placeId: u.placeId };
    case 'trip':
      return { view: 'trip', to: u.to, ...tripExtras(u) };
    case 'choose':
      setQuery(`choose:${u.end}`, u.q);
      return { view: 'choose', end: u.end, ...tripExtras(u) };
    case 'tab':
      switch (u.tab) {
        case 'perto':
          return u.to ? { view: 'near', to: u.to } : { view: 'near' };
        case 'linhas':
          setQuery('lines', u.q ?? '');
          return { view: 'lines' };
        case 'pontos':
          setQuery('stops', u.q ?? '');
          return u.categoria ? { view: 'stops', categoria: u.categoria } : { view: 'stops' };
        case 'ir':
          return { view: 'go' };
        case 'favoritos':
          return { view: 'favs' };
        case 'ajustes':
          return { view: 'settings' };
      }
      break;
    case 'none':
      break;
  }
  return openingRoute();
}

/** `?fake=1` (and `frota`) ride along every in-app URL, so a reload stays on the fakes. */
const keep = (): string => (usingFakes ? pickDevParams(location.search) : '');
/** The in-app URL of a route, for `<a href>` on rows and tabs. */
export const hrefFor = (r: Route): string =>
  location.pathname + encodeUrl(toUrlRoute(r), keep()) + location.hash;
const hereUrl = (): string => location.pathname + location.search;

function go(to: Route, kind: Exclude<NavKind, 'pop'>): void {
  const replace = kind === 'replace';
  // The rider opened something else before the network arrived: the link they opened no longer
  // takes over. A view's own replace (a field, a normalised URL) never cancels it.
  if (kind === 'push') pendingUrl = null;
  // A route's `q` seeds its field, then leaves the route (the field owns the text from here).
  let r = to;
  if ((r.view === 'lines' || r.view === 'stops') && r.q !== undefined) {
    const { q, ...rest } = r;
    setQuery(r.view, q);
    r = rest;
  }
  // The chooser opens on an empty field of its own (a deep link sets it from `busca` instead).
  if (r.view === 'choose' && kind !== 'init' && route.peek().view !== 'choose')
    setQuery(`choose:${r.end}`, '');
  if (!replace) {
    const d = captureFocus();
    if (d) focusByUrl.set(hereUrl(), d);
    else focusByUrl.delete(hereUrl());
  }
  const next = replace ? depth : depth + 1;
  const state: HistState = { parada: 1, depth: next, route: r };
  try {
    if (replace) history.replaceState(state, '', hrefFor(r));
    else history.pushState(state, '', hrefFor(r));
  } catch {
    /* history can throw in sandboxed frames; the in-memory route still works */
  }
  depth = next;
  batch(() => {
    lastNav.value = { kind, restore: null };
    route.value = r;
  });
}

export function navigate(r: Route, opts: { replace?: boolean } = {}): void {
  go(r, opts.replace ? 'replace' : 'push');
}

/** Set by `returnTo`: the route that replaces the entry Back lands on. */
let afterPop: Route | null = null;

/**
 * Leaves the current view (the endpoint chooser) and replaces the view under it with `r`, so the
 * chooser's history entry is consumed: Back from `r` goes to whatever opened the view under it.
 * Focus returns to the control that opened the chooser (as on Back).
 */
export function returnTo(r: Route): void {
  if (depth > 0) {
    afterPop = r;
    history.back();
  } else navigate(r, { replace: true });
}

/** In-app "back": pops our own history entry when there is one, otherwise the opening tab. */
export function goBack(): void {
  if (depth > 0) history.back();
  else navigate(openingRoute(), { replace: true });
}

/**
 * A tab tap: the tab's root with an empty field, replacing the entry when moving between tabs (so
 * Back leaves the app from a tab, as before) and pushing from a detail view.
 */
const TAB_ROOT: Record<Tab, Route> = {
  lines: { view: 'lines' },
  stops: { view: 'stops' },
  go: { view: 'go' },
  favs: { view: 'favs' },
  settings: { view: 'settings' },
};

export function openTab(t: Tab): void {
  const cur = route.peek();
  const next = TAB_ROOT[t];
  const atRoot = cur.view === t && !(cur.view === 'stops' && cur.categoria);
  const field = fieldOf(next);
  // Already there, unless a link still waiting for the network would take the screen next.
  if (atRoot && !pendingUrl && !peekQuery(field)) return;
  // A tab tap is the rider leaving, also while a link still waits for the network.
  pendingUrl = null;
  if (field) setQuery(field, '');
  navigate(next, { replace: isTabRoot(cur) });
}

/** A tab's own root view (not a detail opened inside it, such as a trip or a place). */
export const isTabRoot = (r: Route): boolean =>
  r.view === 'lines' ||
  r.view === 'stops' ||
  r.view === 'near' ||
  r.view === 'go' ||
  r.view === 'favs' ||
  r.view === 'settings';

function isHistState(s: unknown): s is HistState {
  return !!s && typeof s === 'object' && (s as HistState).parada === 1;
}

function applyLocation(e?: PopStateEvent): void {
  if (e && afterPop) {
    const next = afterPop;
    afterPop = null;
    const restore = focusByUrl.get(hereUrl()) ?? null;
    if (isHistState(history.state)) depth = history.state.depth;
    go(next, 'replace');
    if (restore) focusByUrl.set(hereUrl(), restore);
    lastNav.value = { kind: 'pop', restore };
    return;
  }
  const s: unknown = history.state;
  const how = (): { kind: NavKind; restore: string | null } =>
    e
      ? { kind: 'pop', restore: focusByUrl.get(hereUrl()) ?? null }
      : { kind: 'init', restore: null };
  if (isHistState(s)) {
    depth = s.depth;
    const u = decodeUrl(location.search);
    batch(() => {
      // The typed query lives in the entry's URL (replaced on input), so refresh and Back keep it.
      const f = fieldOf(s.route);
      if (f) setQuery(f, u.kind === 'choose' || (u.kind === 'tab' && 'q' in u) ? (u.q ?? '') : '');
      lastNav.value = how();
      route.value = s.route;
    });
    return;
  }
  const u = decodeUrl(location.search);
  depth = 0;
  if (u.kind === 'none') {
    // No view in the URL: the opening tab, written to the URL so a reload stays on it.
    const r = openingRoute();
    try {
      history.replaceState({ parada: 1, depth: 0, route: r } satisfies HistState, '', hrefFor(r));
    } catch {
      /* ignore */
    }
    batch(() => {
      lastNav.value = how();
      route.value = r;
    });
    return;
  }
  if (!net && u.kind === 'line') {
    pendingUrl = u;
    return;
  }
  openDeepLink(fromUrlRoute(u, net));
}

/**
 * A deep link gets the opening tab underneath, so Android back closes the view instead of the app.
 * A tab link is itself that entry.
 */
function openDeepLink(r: Route): void {
  if (isTabRoot(r)) {
    try {
      history.replaceState({ parada: 1, depth: 0, route: r } satisfies HistState, '', hrefFor(r));
    } catch {
      /* ignore */
    }
    depth = 0;
    batch(() => {
      lastNav.value = { kind: 'init', restore: null };
      route.value = r;
    });
    return;
  }
  const base = openingRoute();
  try {
    history.replaceState(
      { parada: 1, depth: 0, route: base } satisfies HistState,
      '',
      hrefFor(base),
    );
  } catch {
    /* ignore */
  }
  depth = 0;
  go(r, 'init');
}

export function startRouter(): void {
  addEventListener('popstate', applyLocation);
  applyLocation();
  effect(() => {
    const t = tabOf(route.value);
    if (t) activeTab.value = t;
  });
  // Typing replaces the entry's URL, so a refresh, a shared link or Back keeps the query.
  effect(() => {
    const r = route.value;
    const f = fieldOf(r);
    if (!f) return;
    void queryOf(f);
    const want = hrefFor(r);
    if (location.pathname + location.search + location.hash === want) return;
    try {
      history.replaceState(history.state, '', want);
    } catch {
      /* ignore */
    }
  });
}

/** Called once the network is loaded so ?linha=<id|numero> can be resolved. */
export function setRouterNetwork(n: Network): void {
  net = n;
  if (pendingUrl) {
    const u = pendingUrl;
    pendingUrl = null;
    openDeepLink(fromUrlRoute(u, n));
  }
}
