/**
 * Shareable URL state: ?linha=<routeId>[&sentido=<trajetoId>] | ?ponto=<id> | ?veiculo=<id> |
 * ?busca=<texto> | ?aba=perto|favoritos, and for "Como chegar" ?para=<endpoint>[&de=<endpoint>]
 * [&opcao=<key>][&caminhada=1500] | ?escolher=de|para|casa|trabalho. Pure.
 *
 * `linha` carries the route id because line numbers are not unique (409, 706 and A07 each map to
 * two routes). Old links with a number in `linha` still resolve: see `resolveLineKey`.
 *
 * Endpoints (docs/DESIGN-COMO-CHEGAR.md, "URL state"): `aqui`, `ponto:<id>`, `lugar:<id>`,
 * `<lat>,<lng>` (a map pick, 5 decimals), `casa`, `trabalho`. The rider's own location is never
 * written: it is `aqui` (or no `de`), resolved on the device that opens the link.
 */
import type { Line } from '../core/types';

export type Endpoint =
  | { kind: 'aqui' }
  | { kind: 'ponto'; id: string }
  | { kind: 'lugar'; id: string }
  | { kind: 'mapa'; lat: number; lng: number }
  | { kind: 'casa' }
  | { kind: 'trabalho' };

/** What the endpoint chooser sets: an end of the trip, or a saved place. */
export type ChooseEnd = 'de' | 'para' | 'casa' | 'trabalho';

/** The raised walking limit; absent means the default 800 m. */
export const RAISED_WALK_M = 1500;

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;

/** `ponto:5007`, `-15.60123,-56.09876`… Never coordinates for `aqui`, `casa` or `trabalho`. */
export function formatEndpoint(e: Endpoint): string {
  switch (e.kind) {
    case 'ponto':
    case 'lugar':
      return `${e.kind}:${e.id}`;
    case 'mapa':
      return `${round5(e.lat)},${round5(e.lng)}`;
    default:
      return e.kind;
  }
}

export function parseEndpoint(raw: string | null | undefined): Endpoint | null {
  const v = raw?.trim();
  if (!v) return null;
  if (v === 'aqui' || v === 'casa' || v === 'trabalho') return { kind: v };
  const m = /^(ponto|lugar):(.+)$/.exec(v);
  if (m) return { kind: m[1] as 'ponto' | 'lugar', id: m[2]! };
  const c = /^(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(v);
  if (c) {
    const lat = Number(c[1]);
    const lng = Number(c[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { kind: 'mapa', lat, lng };
  }
  return null;
}

export const sameEndpoint = (a: Endpoint | null | undefined, b: Endpoint | null | undefined) =>
  (!a && !b) || (!!a && !!b && formatEndpoint(a) === formatEndpoint(b));

/** The trip context carried by a trip list, its chooser, Perto and a stop view. */
export interface TripParams {
  to?: Endpoint;
  /** Absent = the rider's location (`aqui`). */
  from?: Endpoint;
  walkM?: number;
}

export type UrlRoute =
  | { kind: 'none' }
  | { kind: 'line'; key: string; trajetoId?: string }
  | { kind: 'stop'; stopId: string; to?: Endpoint }
  | { kind: 'vehicle'; vehicleId: string }
  | { kind: 'search'; q: string }
  | { kind: 'tab'; tab: UrlTab; to?: Endpoint }
  | { kind: 'trip'; to: Endpoint; from?: Endpoint; option?: string; walkM?: number }
  | ({ kind: 'choose'; end: ChooseEnd; q: string } & TripParams);

/** Tabs other than Início (no param) and Buscar (`busca`). */
export type UrlTab = 'perto' | 'favoritos';

const CHOOSE_ENDS: readonly string[] = ['de', 'para', 'casa', 'trabalho'];

/** `{ ...o, k: v }` only when v is set, so a round trip never grows `undefined` keys. */
function withOpt<T extends object, K extends string, V>(o: T, k: K, v: V | undefined | null) {
  return (v === undefined || v === null ? o : { ...o, [k]: v }) as T & { [P in K]?: V };
}

/**
 * When several params are present the most specific wins: veiculo > ponto > linha > escolher >
 * busca > aba; `para` is a modifier read beside `ponto` and `aba=perto`, and alone it is the trip
 * list (with `opcao`, the trip detail).
 */
export function decodeUrl(search: string): UrlRoute {
  const p = new URLSearchParams(search);
  const to = parseEndpoint(p.get('para'));
  const veiculo = p.get('veiculo')?.trim();
  if (veiculo) return { kind: 'vehicle', vehicleId: veiculo };
  const ponto = p.get('ponto')?.trim();
  if (ponto) return withOpt({ kind: 'stop', stopId: ponto }, 'to', to);
  const linha = p.get('linha')?.trim();
  if (linha) {
    const sentido = p.get('sentido')?.trim();
    return sentido
      ? { kind: 'line', key: linha, trajetoId: sentido }
      : { kind: 'line', key: linha };
  }
  const walk = Number(p.get('caminhada')) === RAISED_WALK_M ? RAISED_WALK_M : undefined;
  const from = parseEndpoint(p.get('de'));
  const fromOpt = from && from.kind !== 'aqui' ? from : null;
  const escolher = p.get('escolher')?.trim();
  if (escolher && CHOOSE_ENDS.includes(escolher)) {
    const base = { kind: 'choose' as const, end: escolher as ChooseEnd, q: p.get('busca') ?? '' };
    return withOpt(withOpt(withOpt(base, 'to', to), 'from', fromOpt), 'walkM', walk);
  }
  // An empty `busca=` is the search tab with nothing typed yet.
  const busca = p.get('busca');
  if (busca !== null) return { kind: 'search', q: busca };
  const aba = p.get('aba')?.trim();
  if (aba === 'perto') return withOpt({ kind: 'tab', tab: 'perto' }, 'to', to);
  if (aba === 'favoritos') return { kind: 'tab', tab: aba };
  if (to) {
    const opcao = p.get('opcao')?.trim();
    const base = { kind: 'trip' as const, to };
    return withOpt(withOpt(withOpt(base, 'from', fromOpt), 'option', opcao || null), 'walkM', walk);
  }
  return { kind: 'none' };
}

/** Dev-only params that must survive in-app navigation (see src/state/deps.ts). */
export const DEV_PARAMS = ['fake', 'frota'] as const;

/** The DEV_PARAMS present in `search`, as a query string without "?" ("" when none). */
export function pickDevParams(search: string): string {
  const from = new URLSearchParams(search);
  const p = new URLSearchParams();
  for (const k of DEV_PARAMS) {
    const v = from.get(k);
    if (v !== null) p.set(k, v);
  }
  return p.toString();
}

/**
 * Returns the query string including "?", or "" for no view and nothing to keep. `keep` (a query
 * string without "?", from `pickDevParams`) is appended after the view's own params.
 */
export function encodeUrl(r: UrlRoute, keep = ''): string {
  const p = new URLSearchParams();
  const trip = (t: TripParams) => {
    if (t.to) p.set('para', formatEndpoint(t.to));
    if (t.from && t.from.kind !== 'aqui') p.set('de', formatEndpoint(t.from));
  };
  if (r.kind === 'line') {
    p.set('linha', r.key);
    if (r.trajetoId) p.set('sentido', r.trajetoId);
  } else if (r.kind === 'stop') {
    p.set('ponto', r.stopId);
    trip(r);
  } else if (r.kind === 'vehicle') p.set('veiculo', r.vehicleId);
  else if (r.kind === 'search') p.set('busca', r.q);
  else if (r.kind === 'tab') {
    p.set('aba', r.tab);
    trip(r);
  } else if (r.kind === 'trip') {
    trip(r);
    if (r.option) p.set('opcao', r.option);
    if (r.walkM) p.set('caminhada', String(r.walkM));
  } else if (r.kind === 'choose') {
    p.set('escolher', r.end);
    trip(r);
    if (r.walkM) p.set('caminhada', String(r.walkM));
    p.set('busca', r.q);
  }
  for (const [k, v] of new URLSearchParams(keep)) p.append(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

export type LineKeyResolution =
  { kind: 'line'; lineId: string } | { kind: 'ambiguous'; numero: string } | { kind: 'unknown' };

/** `linha` value -> line: a route id first, else a public number when exactly one line has it. */
export function resolveLineKey(
  key: string,
  lineById: ReadonlyMap<string, Line>,
  lines: readonly Line[],
): LineKeyResolution {
  if (lineById.has(key)) return { kind: 'line', lineId: key };
  const want = key.toUpperCase();
  const matches = lines.filter((l) => l.numero.toUpperCase() === want);
  if (matches.length === 1) return { kind: 'line', lineId: matches[0]!.id };
  if (matches.length > 1) return { kind: 'ambiguous', numero: matches[0]!.numero };
  return { kind: 'unknown' };
}
