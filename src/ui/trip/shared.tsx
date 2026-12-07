/** Pieces the trip views share: routes, the destination bar, departures, small icons. */
import type { Network } from '../../core/types';
import type {
  Departures,
  LiveDeparture,
  LiveItinerary,
  PlannedDeparture,
  ProbableDeparture,
} from '../../plan';
import { holidayOf, holidayText } from '../../data/holidays';
import { TABLE_PACE_BIAS } from '../../plan/router-time';
import { clock, getEngine, localNow, offlineNow } from '../../state/app';
import { NBSP } from '../../state/format';
import { durationSpoken, durationText } from '../../state/plan';
import { navigate, route, type Route } from '../../state/router';
import { addDaysYmd, formatClock, localTime } from '../../state/time';
import { destination } from '../../state/trip';
import { formatEndpoint, type Endpoint } from '../../state/url';
import { predictionTrust } from '../../state/vehicles';
import { Eta, Planned, RouteLink, etaLabel } from '../common';
import { IconClose, IconFlag, Svg, type P } from '../icons';
import { paceNow, tripRange, useEndpoint, type Resolution } from './planner';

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
/** On a holiday there is no timetable of its own: every planned time of that day is approximate. */
export const onHoliday = (ms: number): boolean => holidayOf(localTime(ms).date) !== null;
/** A timetable clock time in running text: "05:50", or "~05:50" on a holiday. */
export const plannedText = (ms: number): string => `${onHoliday(ms) ? '~' : ''}${clockText(ms)}`;
/** `Planned` for a moment: the holiday mark is that of its own day, not today's. */
export const PlannedAt = ({ ms }: { ms: number }) => {
  const { date, secOfDay } = localTime(ms);
  return <Planned secOfDay={secOfDay} ymd={date} compact />;
};

/** Timetable moments a trip rests on. */
const plannedMs = (live: LiveItinerary): number[] =>
  live.rides.flatMap(({ departures: d }) =>
    d.kind === 'programado'
      ? d.items.slice(0, 1).map((x) => x.atMs)
      : d.kind === 'fora-de-hora'
        ? [d.nextAtMs]
        : [],
  );

/** The holiday notice of trips on a later day's timetable (today's is on every screen already). */
export function LaterHoliday({ lives }: { lives: readonly LiveItinerary[] }) {
  const today = localNow.value.date;
  const ymd = lives
    .flatMap(plannedMs)
    .map((ms) => localTime(ms).date)
    .find((d) => d !== today && holidayOf(d));
  if (!ymd) return null;
  const day = ymd === addDaysYmd(today, 1) ? 'amanhã' : 'nesse dia';
  return <p class="notice trip-note">{holidayText(holidayOf(ymd)!, day)}</p>;
}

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

/** What the times on screen rest on, true for the state; under the list and the steps. */
export const TripFootnote = () => (
  <p class="footnote">
    {offlineNow()
      ? 'Tempos estimados com a tabela de horários, sem posições ao vivo.'
      : 'Tempos estimados com as posições ao vivo e a tabela de horários.'}{' '}
    Confira a linha e o destino no letreiro do ônibus.
  </p>
);

// ---------------------------------------------------------------- departures

export type FirstDeparture =
  | { kind: 'live'; d: LiveDeparture }
  | { kind: 'planned'; d: PlannedDeparture }
  | { kind: 'provavel'; d: ProbableDeparture }
  | null;

/**
 * The next departure the rider can catch: live, planned, or a bus on an inferred line. `walkS`: a
 * walk starting now that it must also leave time for, a live bus by the early end of its range.
 */
export function firstCatchable(dep: Departures | undefined, walkS = 0): FirstDeparture {
  if (!dep) return null;
  if (dep.kind === 'ao-vivo') {
    const d = dep.items.find((x) => x.catchable && x.earliestS >= walkS);
    return d ? { kind: 'live', d } : null;
  }
  if (dep.kind === 'programado') {
    const d = dep.items.find((x) => x.catchable && x.atMs >= clock.peek() + walkS * 1000);
    return d ? { kind: 'planned', d } : null;
  }
  if (dep.kind === 'provavel') {
    const d = dep.items.find((x) => x.catchable && x.earliestS >= walkS);
    return d ? { kind: 'provavel', d } : null;
  }
  return null;
}

export const trustOf = (d: LiveDeparture) =>
  predictionTrust(d.confidence, getEngine()?.view(d.vehicleId, clock.peek()));

/** "~12 min", the approximate minutes of a bus on an inferred line (never `Eta`). */
export const approxMin = (s: number): string => `~${Math.max(1, Math.round(s / 60))}${NBSP}min`;

/** The option rests on a bus whose line the engine inferred. */
export const isProvavel = (live: LiveItinerary): boolean =>
  live.itinerary.provavel || live.basis === 'provavel';

/** "amanhã às 05:50" / "às 05:50" (after midnight, the next service is the same day). */
export const laterText = (s: { departureMs: number; tomorrow: boolean }): string =>
  `${s.tomorrow ? 'amanhã ' : ''}às ${plannedText(s.departureMs)}`;
const laterSpoken = (s: { departureMs: number; tomorrow: boolean }): string =>
  laterText(s).replace('às ~', 'por volta de ');

/**
 * When an option arrives, and how long the trip itself takes. Never a bare number:
 * - starting on a later service: when it leaves and the trip's own range (the wait is not in it);
 * - on an inferred line: the range with "~" and "linha provável";
 * - on the timetable: the arrival clock with "~" (the range is only the ride-time error);
 * - live or estimated: the duration range.
 */
export function arrivalOf(
  live: LiveItinerary,
  nowMs: number,
): { text: string; spoken: string; start?: string; startSpoken?: string } {
  const { lo, hi } = tripRange(live, nowMs);
  if (live.startsLater) {
    const when = laterText(live.startsLater);
    return {
      start: `Primeira saída ${when}`,
      startSpoken: `a primeira saída é ${laterSpoken(live.startsLater)}`,
      text: `${durationText(lo, hi)} de viagem`,
      spoken: `a viagem leva ${durationSpoken(lo, hi)}`,
    };
  }
  if (isProvavel(live)) {
    const d = durationText(lo, hi);
    return {
      text: d.startsWith('~') ? d : `~${d}`,
      spoken: `Total ${durationSpoken(lo, hi)}, linha provável`,
    };
  }
  if (live.basis === 'programado') {
    const at = clockText(live.arriveEstMs);
    return { text: `chegada ~${at}`, spoken: `chegada por volta de ${at}` };
  }
  return { text: durationText(lo, hi), spoken: `Total ${durationSpoken(lo, hi)}` };
}

/** The first ride's departure for the row's end; none when the trip starts on a later service. */
export function rowDeparture(live: LiveItinerary): FirstDeparture {
  if (live.startsLater) return null;
  return firstCatchable(live.rides[0]?.departures);
}

/** The trailing answer of a row: `Eta` (live), `Planned` (compact) or "~12 min" (linha provável). */
export function DepartureMark({ f }: { f: FirstDeparture }) {
  if (!f) return null;
  if (f.kind === 'live') return <Eta sec={f.d.etaS} trust={trustOf(f.d)} />;
  if (f.kind === 'provavel')
    return (
      <span class="trip-approx num">
        <span class="sr-only">cerca de {Math.max(1, Math.round(f.d.approxS / 60))} minutos</span>
        <span aria-hidden="true">{approxMin(f.d.approxS)}</span>
      </span>
    );
  return <PlannedAt ms={f.d.atMs} />;
}

/** Spoken part of a departure: "em 4 minutos, previsão confiável" / "programado para 14:30". */
export function departureSpoken(f: FirstDeparture): string {
  if (!f) return '';
  if (f.kind === 'live') return etaLabel(f.d.etaS, trustOf(f.d));
  if (f.kind === 'provavel')
    return `ônibus em cerca de ${Math.max(1, Math.round(f.d.approxS / 60))} minutos, linha provável`;
  return `programado para ${onHoliday(f.d.atMs) ? 'cerca de ' : ''}${clockText(f.d.atMs)}`;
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
