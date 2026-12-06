/** Pieces the trip views share: routes, the destination bar, departures, small icons. */
import type { Network } from '../../core/types';
import type { Departures, LiveDeparture, LiveItinerary, PlannedDeparture } from '../../plan';
import { TABLE_PACE_BIAS } from '../../plan/router-time';
import { clock, getEngine } from '../../state/app';
import { NBSP } from '../../state/format';
import { durationSpoken, durationText } from '../../state/plan';
import { navigate, route, type Route } from '../../state/router';
import { formatClock, localTime } from '../../state/time';
import { destination } from '../../state/trip';
import { formatEndpoint, type Endpoint } from '../../state/url';
import { predictionTrust } from '../../state/vehicles';
import { Eta, Planned, RouteLink, etaLabel } from '../common';
import { IconClose, IconFlag, Svg, type P } from '../icons';
import { paceNow, useEndpoint, type Resolution } from './planner';

export type TripRoute = Extract<Route, { view: 'trip' }>;
export const AQUI: Endpoint = { kind: 'aqui' };

/** A trip route without `undefined` keys; `aqui` as origin is left out (it is the default). */
export function tripTo(
  to: Endpoint,
  from?: Endpoint | null,
  walkM?: number,
  option?: string,
): TripRoute {
  const r: TripRoute = { view: 'trip', to };
  if (from && from.kind !== 'aqui') r.from = from;
  if (walkM) r.walkM = walkM;
  if (option) r.option = option;
  return r;
}

export const tokenOf = (e: Endpoint | null | undefined): string => (e ? formatEndpoint(e) : '');

/** A resolved endpoint's name, or what stands for it while it resolves. */
export function nameOf(res: Resolution | null): string {
  if (res?.state === 'ok') return res.at.name;
  if (res?.state === 'unset') return res.which === 'casa' ? 'Casa' : 'Trabalho';
  return '…';
}

export const clockText = (ms: number): string => formatClock(localTime(ms).secOfDay);
export const metres = (m: number): string =>
  m >= 1000
    ? `${(Math.round(m / 100) / 10).toLocaleString('pt-BR')}${NBSP}km`
    : `${Math.max(10, Math.round(m / 10) * 10)}${NBSP}m`;

export const IconWalk = (p: P) => (
  <Svg {...p}>
    <circle cx="13" cy="4.5" r="1.5" />
    <path d="M10 21l2-6 3 3v3M9 12l2-4 3 1 2 3h2M11 8l-1 5" />
  </Svg>
);
export const IconCrosshair = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />
  </Svg>
);

// ---------------------------------------------------------------- departures

export type FirstDeparture =
  { kind: 'live'; d: LiveDeparture } | { kind: 'planned'; d: PlannedDeparture } | null;

/** The next departure the rider can catch, live first. */
export function firstCatchable(dep: Departures | undefined): FirstDeparture {
  if (!dep) return null;
  if (dep.kind === 'ao-vivo') {
    const d = dep.items.find((x) => x.catchable);
    return d ? { kind: 'live', d } : null;
  }
  if (dep.kind === 'programado') {
    const d = dep.items.find((x) => x.catchable);
    return d ? { kind: 'planned', d } : null;
  }
  return null;
}

export const trustOf = (d: LiveDeparture) =>
  predictionTrust(d.confidence, getEngine()?.view(d.vehicleId, clock.peek()));

/**
 * When an option arrives. Live: the duration range. On the timetable: the arrival clock with "~",
 * anchored on the next planned bus (its range is only the ride-time error). A first line with no
 * planned bus in the next hours: when it next leaves. Never a bare number.
 */
export function arrivalOf(live: LiveItinerary, nowMs: number): { text: string; spoken: string } {
  const off = live.rides[0]?.departures;
  if (off?.kind === 'fora-de-hora') {
    const when = `${off.tomorrow ? 'amanhã ' : ''}às ${clockText(off.nextAtMs)}`;
    return {
      text: `não está rodando agora · próxima saída ${when}`,
      spoken: `a linha não está rodando agora; a próxima saída é ${when}`,
    };
  }
  if (live.basis === 'programado') {
    const at = clockText(live.arriveEstMs);
    return { text: `chegada ~${at}`, spoken: `chegada por volta de ${at}` };
  }
  const lo = (live.arriveAt.earliestMs - nowMs) / 1000;
  const hi = (live.arriveAt.latestMs - nowMs) / 1000;
  return { text: durationText(lo, hi), spoken: `Total ${durationSpoken(lo, hi)}` };
}

/** The first ride's departure for the row's end: the next catchable bus, or the next planned pass. */
export function rowDeparture(dep: Departures | undefined): FirstDeparture {
  if (dep?.kind === 'fora-de-hora')
    return { kind: 'planned', d: { atMs: dep.nextAtMs, atFirstStop: false, catchable: false } };
  return firstCatchable(dep);
}

/** The trailing answer of a row: `Eta` (live) or `Planned` (compact). */
export function DepartureMark({ f }: { f: FirstDeparture }) {
  if (!f) return null;
  if (f.kind === 'live') return <Eta sec={f.d.etaS} trust={trustOf(f.d)} />;
  return <Planned secOfDay={localTime(f.d.atMs).secOfDay} compact />;
}

/** Spoken part of a departure: "em 4 minutos, previsão confiável" / "programado para 14:30". */
export function departureSpoken(f: FirstDeparture): string {
  if (!f) return '';
  if (f.kind === 'live') return etaLabel(f.d.etaS, trustOf(f.d));
  return `programado para ${clockText(f.d.atMs)}`;
}

// ---------------------------------------------------------------- riding time outside a plan

/** Estimated riding seconds between two points of a trajeto (as the planner estimates it). */
export function rideEstimateS(
  net: Network,
  trajetoId: string,
  fromM: number,
  toM: number,
  nowMs: number,
): number {
  const pace = paceNow(net, null, nowMs);
  const learned = pace.model?.remaining(trajetoId, fromM, toM, nowMs);
  if (learned && learned.learnedN > 0) return learned.sec;
  return (toM - fromM) * (3.6 / 18) * TABLE_PACE_BIAS;
}

// ---------------------------------------------------------------- destination bar

/** "Para <destino>" with a clear button, at the top of Perto and the stop view. */
export function DestinationBar({ to }: { to: Endpoint }) {
  const res = useEndpoint(to);
  const name = nameOf(res);
  const clear = () => {
    destination.value = null;
    const r = route.peek();
    const next: Route =
      r.view === 'near'
        ? { view: 'near' }
        : r.view === 'stop'
          ? { view: 'stop', stopId: r.stopId }
          : r;
    navigate(next, { replace: true });
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('#painel [data-view-heading]')?.focus(),
    );
  };
  return (
    <div class="dest-bar">
      <span class="dest-bar-icon" aria-hidden="true">
        <IconFlag size={18} stroke={1.5} />
      </span>
      <RouteLink class="dest-bar-name" to={tripTo(to)}>
        <span class="muted">Para </span>
        <span translate={false}>{name}</span>
      </RouteLink>
      <button type="button" class="icon-btn" aria-label="Limpar destino" onClick={clear}>
        <IconClose size={20} />
      </button>
    </div>
  );
}
