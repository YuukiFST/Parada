import { batch, effect, signal } from '@preact/signals';
import type { Network } from '../core/types';
import { usingFakes } from './deps';
import {
  decodeUrl,
  encodeUrl,
  pickDevParams,
  resolveLineKey,
  type ChooseEnd,
  type Endpoint,
  type TripParams,
  type UrlRoute,
} from './url';

export type Route =
  | { view: 'home' }
  | { view: 'search' }
  | { view: 'favs' }
  | { view: 'near'; to?: Endpoint }
  | { view: 'line'; lineId: string; trajetoId?: string }
  | { view: 'stop'; stopId: string; to?: Endpoint }
  | { view: 'vehicle'; vehicleId: string }
  /** "Como chegar": the trip list, or with `option` the trip detail. */
  | { view: 'trip'; to: Endpoint; from?: Endpoint; option?: string; walkM?: number }
  /** The endpoint chooser (search limited to places and stops), with the trip it returns to. */
  | ({ view: 'choose'; end: ChooseEnd } & TripParams);

interface HistState {
  parada: 1;
  depth: number;
  route: Route;
}

export const route = signal<Route>({ view: 'home' });
/** Text typed in the search field; kept here so it survives switching views, and in `?busca=`. */
export const searchQuery = signal('');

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
  switch (r.view) {
    case 'line':
      return r.trajetoId
        ? { kind: 'line', key: r.lineId, trajetoId: r.trajetoId }
        : { kind: 'line', key: r.lineId };
    case 'stop':
      return r.to
        ? { kind: 'stop', stopId: r.stopId, to: r.to }
        : { kind: 'stop', stopId: r.stopId };
    case 'vehicle':
      return { kind: 'vehicle', vehicleId: r.vehicleId };
    case 'search':
      return { kind: 'search', q: searchQuery.peek() };
    case 'trip':
      return { kind: 'trip', to: r.to, ...tripExtras(r) };
    case 'choose':
      return { kind: 'choose', end: r.end, q: searchQuery.peek(), ...tripExtras(r) };
    case 'near':
      return r.to ? { kind: 'tab', tab: 'perto', to: r.to } : { kind: 'tab', tab: 'perto' };
    case 'favs':
      return { kind: 'tab', tab: 'favoritos' };
    default:
      return { kind: 'none' };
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
      if (!n) return { view: 'line', lineId: u.key };
      const res = resolveLineKey(u.key, n.lineById, n.lines);
      if (res.kind === 'line') {
        return u.trajetoId
          ? { view: 'line', lineId: res.lineId, trajetoId: u.trajetoId }
          : { view: 'line', lineId: res.lineId };
      }
      if (res.kind === 'ambiguous') {
        // An old ?linha=<numero> link for a duplicated number: let the rider pick.
        searchQuery.value = res.numero;
        return { view: 'search' };
      }
      // Unknown key: keep it as id so the line view shows its "not found" state.
      return { view: 'line', lineId: `?${u.key}` };
    }
    case 'stop':
      return u.to
        ? { view: 'stop', stopId: u.stopId, to: u.to }
        : { view: 'stop', stopId: u.stopId };
    case 'vehicle':
      return { view: 'vehicle', vehicleId: u.vehicleId };
    case 'search':
      searchQuery.value = u.q;
      return { view: 'search' };
    case 'trip':
      return { view: 'trip', to: u.to, ...tripExtras(u) };
    case 'choose':
      searchQuery.value = u.q;
      return { view: 'choose', end: u.end, ...tripExtras(u) };
    case 'tab':
      return u.tab === 'perto'
        ? u.to
          ? { view: 'near', to: u.to }
          : { view: 'near' }
        : { view: 'favs' };
    default:
      return { view: 'home' };
  }
}

/** `?fake=1` (and `frota`) ride along every in-app URL, so a reload stays on the fakes. */
const keep = (): string => (usingFakes ? pickDevParams(location.search) : '');
/** The in-app URL of a route, for `<a href>` on rows and tabs. */
export const hrefFor = (r: Route): string =>
  location.pathname + encodeUrl(toUrlRoute(r), keep()) + location.hash;
const hereUrl = (): string => location.pathname + location.search;

function go(r: Route, kind: Exclude<NavKind, 'pop'>): void {
  const replace = kind === 'replace';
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

/** In-app "back": pops our own history entry when there is one, otherwise returns home. */
export function goBack(): void {
  if (depth > 0) history.back();
  else navigate({ view: 'home' }, { replace: true });
}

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
      if (
        (s.route.view === 'search' && u.kind === 'search') ||
        (s.route.view === 'choose' && u.kind === 'choose')
      )
        searchQuery.value = u.q;
      lastNav.value = how();
      route.value = s.route;
    });
    return;
  }
  const u = decodeUrl(location.search);
  depth = 0;
  if (u.kind === 'none') {
    batch(() => {
      lastNav.value = how();
      route.value = { view: 'home' };
    });
    return;
  }
  if (!net && u.kind === 'line') {
    pendingUrl = u;
    return;
  }
  openDeepLink(fromUrlRoute(u, net));
}

/** A deep link gets a home entry underneath, so Android back closes the view instead of the app. */
function openDeepLink(r: Route): void {
  try {
    history.replaceState(
      { parada: 1, depth: 0, route: { view: 'home' } } satisfies HistState,
      '',
      hrefFor({ view: 'home' }),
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
  // Typing replaces the search entry's URL, so a refresh, a shared link or Back keeps the query.
  effect(() => {
    const q = searchQuery.value;
    const r = route.value;
    if (r.view !== 'search' && r.view !== 'choose') return;
    void q;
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
