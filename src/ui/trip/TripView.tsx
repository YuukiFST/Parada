/**
 * "Como chegar": the trip list (`trip` route) and, with `option`, the trip detail
 * (docs/DESIGN-COMO-CHEGAR.md, sections 3 and 4).
 */
import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  clock,
  ensureSchedules,
  lastFixAt,
  network,
  offlineNow,
  online,
  liveUnavailable,
  schedules,
  schedulesError,
} from '../../state/app';
import { NBSP } from '../../state/format';
import { sheetSnap } from '../../state/layout';
import { locStatus, requestLocation, userPos } from '../../state/location';
import {
  accuracyText,
  distM,
  MOVED_M,
  ridesOf,
  stopRest,
  walkMin,
  optionKey,
} from '../../state/plan';
import { navigate } from '../../state/router';
import {
  addRecent,
  frameTrip,
  pickMode,
  tripAnnounce,
  tripDraw,
  tripLines,
} from '../../state/trip';
import { RAISED_WALK_M, type ChooseEnd, type Endpoint } from '../../state/url';
import { Empty, LineBadge, Loading, RouteLink, useResultCount, ViewHeader } from '../common';
import { IconChevron, IconSwap } from '../icons';
import { LocationNoteSlot as LocationNote } from '../location/lazy';
import { PIN_DETAIL } from './pin';
import { TripDetail } from './TripDetail';
import {
  DEFAULT_WALK_M,
  insideNetworkArea,
  liveBuses,
  noRouteOf,
  optionsAt,
  planOnce,
  planTrajetos,
  useEndpoint,
  useOrder,
  type OptionLive,
  type Planned,
  type Point,
  type Resolution,
} from './planner';
import {
  AQUI,
  DepartureMark,
  LaterHoliday,
  IconWalk,
  arrivalOf,
  departureSpoken,
  isProvavel,
  plannedText,
  rowDeparture,
  metres,
  nameOf,
  tokenOf,
  tripTo,
  TripFootnote,
  type TripRoute,
} from './shared';
import type { Itinerary, RideLeg } from '../../plan';
import { shownM } from './options';

/** A bus reaching the plan's lines this soon after a night plan re-plans it once. */
const LATE_BUS_REPLAN_MS = 60_000;

/** "Você já está perto": the destination is this close to the origin (straight line). */
const ALREADY_CLOSE_M = 150;
/** Rows drawn at first and added each time the list's end comes on screen. */
const ROWS_STEP = 10;
/** First-leg lines asked live for the drawn rows; the rows of any other line show the timetable. */
const LIVE_LINES_MAX = 8;
/** Stops drawn around the destination by "Ver pontos perto de <destino>". */
const NEAR_DEST_M = 800;

export interface PlanState {
  planned: Planned;
  from: Point;
  to: Point;
}

/** Plans once per endpoints, walking limit and "Atualizar opções" (never by itself). */
function usePlan(r: TripRoute, fromRes: Resolution, toRes: Resolution, nonce: number) {
  const net = network.value;
  const sch = schedules.value;
  const schReady = !!sch || schedulesError.value;
  const walkM = r.walkM ?? DEFAULT_WALK_M;
  const ok = !!net && schReady && fromRes.state === 'ok' && toRes.state === 'ok';
  const key = ok
    ? `${tokenOf(r.from ?? AQUI)}|${tokenOf(r.to)}|${walkM}|${nonce}|${toRes.at.lat},${toRes.at.lng}`
    : '';
  return useMemo((): PlanState | null => {
    if (!ok || fromRes.state !== 'ok' || toRes.state !== 'ok') return null;
    if (!insideNetworkArea(toRes.at) || !insideNetworkArea(fromRes.at)) return null;
    return {
      planned: planOnce(net, sch, fromRes.at, toRes.at, walkM),
      from: fromRes.at,
      to: toRes.at,
    };
    // Deps: the key says when to re-plan
  }, [key]);
}

const chooseRoute = (end: ChooseEnd, r: TripRoute) =>
  ({
    view: 'choose',
    end,
    to: r.to,
    ...(r.from ? { from: r.from } : {}),
    ...(r.walkM ? { walkM: r.walkM } : {}),
  }) as const;

export function TripView({ r }: { r: TripRoute }) {
  useEffect(ensureSchedules, []);
  const from = r.from ?? AQUI;
  const fromRes = useEndpoint(from)!;
  const toRes = useEndpoint(r.to)!;
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (from.kind === 'aqui' && locStatus.peek() === 'idle') requestLocation();
  }, [from.kind]);
  // The destination becomes a recent once it resolves (never `aqui`, Casa or Trabalho).
  const toKey = tokenOf(r.to);
  useEffect(() => {
    if (toRes.state !== 'ok' || ['aqui', 'casa', 'trabalho'].includes(r.to.kind)) return;
    const { lat, lng, name, detail } = toRes.at;
    addRecent({ lat, lng, name, token: toKey, ...(detail ? { detail } : {}) });
  }, [toKey, toRes.state]);
  const plan = usePlan(r, fromRes, toRes, nonce);
  useLateBusReplan(r.option ? null : plan, `${tokenOf(from)}|${toKey}|${r.walkM ?? ''}`, () =>
    setNonce((n) => n + 1),
  );
  if (r.option && plan) {
    const it = plan.planned.result.itineraries.find((x) => optionKey(x) === r.option);
    if (it) return <TripDetail r={r} plan={plan} it={it} toName={nameOf(toRes)} />;
  }
  return (
    <TripList
      r={r}
      fromRes={fromRes}
      toRes={toRes}
      plan={plan}
      onRefresh={() => setNonce((n) => n + 1)}
    />
  );
}

/**
 * Past the timetable the plan rests on the buses on the road, but the feed is asked only for the
 * lines the trip lists (data economy), so they usually land after the first plan. A night plan
 * (next service, or a ride after the last departure) is re-planned once when a bus the plan did
 * not see is drawn on one of its trajetos within a minute: the list may then gain a same-night
 * option. Never later, so rows do not jump under a thumb.
 */
function useLateBusReplan(plan: PlanState | null, trip: string, replan: () => void) {
  // The trip (endpoints and walking limit) already re-planned: at most once per trip.
  const done = useRef<string | null>(null);
  const now = clock.value;
  const fixAt = lastFixAt.value;
  useEffect(() => {
    if (!plan || done.current === trip) return;
    const p = plan.planned;
    if (now - p.at > LATE_BUS_REPLAN_MS) return;
    const night =
      p.tomorrow || p.result.itineraries.some((it) => ridesOf(it).some((x) => x.afterTimetable));
    if (!night) return;
    const on = planTrajetos(p);
    if (liveBuses(now).some((b) => on.has(b.trajetoId) && !p.liveIds.has(b.vehicleId))) {
      done.current = trip;
      replan();
    }
  }, [plan, trip, now, fixAt]);
}

// ---------------------------------------------------------------- list

function TripList({
  r,
  fromRes,
  toRes,
  plan,
  onRefresh,
}: {
  r: TripRoute;
  fromRes: Resolution;
  toRes: Resolution;
  plan: PlanState | null;
  onRefresh: () => void;
}) {
  const sch = schedules.value;
  const now = clock.value;
  const order = useOrder(plan?.planned ?? null, sch);
  const [rows, setRows] = useState(ROWS_STEP);
  useEffect(() => setRows(ROWS_STEP), [plan]);
  const [nearDest, setNearDest] = useState(false);
  const close = plan && plan.planned.result.directM < ALREADY_CLOSE_M;
  const list = close ? order.filter((it) => it.walkOnly) : order;
  const shown = optionsAt(list.slice(0, rows), sch, now);
  const toName = nameOf(toRes);

  // Live positions: the first-leg lines of the drawn rows.
  const linesKey = [...new Set(shown.flatMap((o) => (o.firstLine ? [o.firstLine] : [])))]
    .slice(0, LIVE_LINES_MAX)
    .join(',');
  useEffect(() => {
    tripLines.value = linesKey ? linesKey.split(',') : [];
  }, [linesKey]);

  // The map: origin and destination (and, on request, the stops around the destination).
  const drawKey = plan
    ? `${plan.from.lat},${plan.from.lng}|${plan.to.lat},${plan.to.lng}|${nearDest}`
    : '';
  useEffect(() => {
    if (!plan) return;
    const net = network.peek()!;
    const points: NonNullable<typeof tripDraw.value>['points'] = [
      { kind: 'dest', lng: plan.to.lng, lat: plan.to.lat, label: plan.to.name },
    ];
    if (r.from && r.from.kind !== 'aqui')
      points.push({ kind: 'origin', lng: plan.from.lng, lat: plan.from.lat, label: 'Partida' });
    const box: [number, number, number, number] = [
      plan.to.lng,
      plan.to.lat,
      plan.to.lng,
      plan.to.lat,
    ];
    const grow = (lng: number, lat: number) => {
      box[0] = Math.min(box[0], lng);
      box[1] = Math.min(box[1], lat);
      box[2] = Math.max(box[2], lng);
      box[3] = Math.max(box[3], lat);
    };
    if (nearDest) {
      for (const s of net.stops)
        if (distM(s, plan.to) <= NEAR_DEST_M) {
          points.push({ kind: 'stop', id: s.id, lng: s.lng, lat: s.lat });
          grow(s.lng, s.lat);
        }
      sheetSnap.value = 'peek';
    } else grow(plan.from.lng, plan.from.lat);
    tripDraw.value = { legs: [], points, trajetos: null };
    frameTrip(box);
    // Deps: drawKey covers it
  }, [drawKey]);

  // "Opções calculadas: <n> opções", once per plan.
  useEffect(() => {
    if (!plan) return;
    const n = list.length;
    tripAnnounce.value = `Opções calculadas: ${n} ${n === 1 ? 'opção' : 'opções'}`;
    // Deps: once per plan
  }, [plan]);

  const walkM = r.walkM ?? DEFAULT_WALK_M;
  const raise =
    walkM < RAISED_WALK_M ? (
      <button
        type="button"
        class="btn btn-quiet"
        onClick={() => navigate(tripTo(r.to, r.from, RAISED_WALK_M), { replace: true })}
      >
        Aceitar caminhar até 1,5{NBSP}km
      </button>
    ) : null;
  const choose = (end: ChooseEnd, label: string) => (
    <RouteLink class="btn btn-quiet" to={chooseRoute(end, r)}>
      {label}
    </RouteLink>
  );

  let slot: ComponentChildren = null;
  if (fromRes.state === 'locating') slot = <Loading>Procurando sua localização…</Loading>;
  else if (fromRes.state === 'denied')
    slot = (
      <Empty
        action={
          <div class="actions">
            {choose('de', 'Buscar partida')}
            <PickButton end="de" r={r} />
          </div>
        }
      >
        Sem permissão de localização. Escolha de onde sair pela busca ou no mapa.
      </Empty>
    );
  else if (fromRes.state === 'unavailable')
    slot = (
      <Empty
        action={
          <div class="actions">
            <button type="button" class="btn btn-quiet" onClick={requestLocation}>
              Tentar de novo
            </button>
            {choose('de', 'Buscar partida')}
          </div>
        }
      >
        Não foi possível obter sua localização. Escolha de onde sair ou tente de novo.
      </Empty>
    );
  else if (toRes.state === 'unset' || fromRes.state === 'unset') {
    const which =
      toRes.state === 'unset' ? toRes.which : fromRes.state === 'unset' ? fromRes.which : 'casa';
    slot = (
      <Empty
        action={
          <RouteLink class="btn btn-quiet" to={{ view: 'choose', end: which }}>
            {which === 'casa' ? 'Definir casa' : 'Definir trabalho'}
          </RouteLink>
        }
      >
        {which === 'casa'
          ? 'A casa não está definida neste aparelho.'
          : 'O trabalho não está definido neste aparelho.'}
      </Empty>
    );
  } else if (toRes.state === 'unknown' || fromRes.state === 'unknown')
    slot = (
      <Empty
        action={choose(
          toRes.state === 'unknown' ? 'para' : 'de',
          toRes.state === 'unknown' ? 'Buscar destino' : 'Buscar partida',
        )}
      >
        Este lugar não foi encontrado. Procure pelo nome.
      </Empty>
    );
  else if (
    fromRes.state === 'ok' &&
    toRes.state === 'ok' &&
    (!insideNetworkArea(toRes.at) || !insideNetworkArea(fromRes.at))
  )
    slot = (
      <Empty
        action={choose(
          insideNetworkArea(toRes.at) ? 'de' : 'para',
          insideNetworkArea(toRes.at) ? 'Escolher outra partida' : 'Escolher outro destino',
        )}
      >
        Este lugar fica fora da área das linhas da MTU.
      </Empty>
    );
  else if (!plan)
    slot = (
      <div aria-busy="true">
        <Loading>Calculando opções…</Loading>
        <ul class="list trip-skeleton" aria-hidden="true">
          <li />
          <li />
          <li />
        </ul>
      </div>
    );
  else if (!list.length) {
    const reason = noRouteOf(plan.planned);
    slot =
      reason === 'sem-ponto-na-origem' ? (
        <Empty
          action={
            <div class="actions">
              {raise}
              {choose('de', 'Escolher outra partida')}
            </div>
          }
        >
          Nenhum ponto de ônibus a até {walkM === RAISED_WALK_M ? `1,5${NBSP}km` : `800${NBSP}m`} da
          partida.
        </Empty>
      ) : reason === 'sem-ponto-no-destino' ? (
        <Empty
          action={
            <div class="actions">
              {raise}
              {choose('para', 'Escolher outro destino')}
            </div>
          }
        >
          Nenhum ponto de ônibus a até {walkM === RAISED_WALK_M ? `1,5${NBSP}km` : `800${NBSP}m`} de{' '}
          <span translate={false}>{toName}</span>.
        </Empty>
      ) : (
        <Empty
          action={
            <div class="actions">
              {raise}
              <button type="button" class="btn btn-quiet" onClick={() => setNearDest(true)}>
                Ver pontos perto de <span translate={false}>{toName}</span>
              </button>
            </div>
          }
        >
          Nenhuma linha leva até lá com até 1 baldeação.
        </Empty>
      );
  }

  const optionGone = !!r.option && !!plan && list.length > 0;
  useResultCount('trip', list.length, !plan, 'opção', 'opções');
  const moved =
    plan &&
    originOf(r).kind === 'aqui' &&
    userPos.value &&
    distM(userPos.value, plan.from) > MOVED_M;

  return (
    <>
      <ViewHeader title="Como chegar" />
      <EndpointBlock r={r} fromRes={fromRes} toRes={toRes} />
      {originOf(r).kind === 'aqui' && fromRes.state === 'ok' && <LocationNote />}
      {walkM >= RAISED_WALK_M && (
        <p class="hint trip-limit">
          Caminhada até 1,5{NBSP}km{' '}
          <button
            type="button"
            class="link-btn"
            onClick={() => navigate(tripTo(r.to, r.from), { replace: true })}
          >
            Voltar para 800{NBSP}m
          </button>
        </p>
      )}
      {moved && (
        <p class="hint trip-moved">
          Você saiu do lugar usado no cálculo.{' '}
          <button type="button" class="link-btn" onClick={onRefresh}>
            Atualizar opções
          </button>
        </p>
      )}
      {optionGone && (
        <p class="notice trip-note">
          Esta opção não está mais disponível. Veja as opções de agora.
        </p>
      )}
      {plan && <NightLead plan={plan} list={list} />}
      <LaterHoliday lives={shown.map((o) => o.live)} />
      {offlineNow() && list.length > 0 && (
        <p class="notice trip-note">
          {online.value && liveUnavailable.value
            ? 'As posições ao vivo estão indisponíveis agora: as opções usam os horários programados.'
            : 'Sem conexão: as opções usam os horários programados. As previsões ao vivo voltam com a internet.'}
        </p>
      )}
      {close && list[0] && (
        <p class="hint">
          Você já está perto: {walkMin(list[0].totals.walkS)}
          {NBSP}min a pé.
        </p>
      )}
      {slot}
      {shown.length > 0 && (
        <ol class="list trip-options" aria-label="Opções">
          {shown.map((o, i) => (
            <TripOptionRow key={o.key} o={o} n={i + 1} r={r} />
          ))}
        </ol>
      )}
      {list.length > shown.length && (
        <MoreRows key={rows} onNear={() => setRows(rows + ROWS_STEP)} />
      )}
      {list.length > 0 && <TripFootnote />}
    </>
  );
}

/**
 * The list's lead line when nothing runs tonight: when the first bus option leaves on the next
 * service. A walk listed above it is the faster answer and needs no lead.
 */
function NightLead({ plan, list }: { plan: PlanState; list: readonly Itinerary[] }) {
  if (!plan.planned.result.nextService) return null;
  const buses = optionsAt(
    list.filter((it) => !it.walkOnly),
    schedules.value,
    clock.value,
  );
  if (!buses.length || buses.some((o) => !o.live.startsLater)) return null;
  // The rows' own first departures (`planOnce` sets `firstDepartureMs` to the same at plan time;
  // the rows are recomputed every tick, so they stay the source).
  const first = Math.min(...buses.map((o) => o.live.startsLater!.departureMs));
  const tomorrow = buses.some((o) => o.live.startsLater!.tomorrow);
  return (
    <p class="notice trip-note num">
      {tomorrow
        ? `Pela tabela, sem mais ônibus hoje para esse trajeto. A primeira opção amanhã sai às ${plannedText(first)}.`
        : `Pela tabela, sem ônibus agora para esse trajeto. A primeira opção sai às ${plannedText(first)}.`}
    </p>
  );
}

/** The end of the drawn rows: asks for more as it comes on screen, since drawn rows are polled. */
function MoreRows({ onNear }: { onNear: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const io = new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && onNear(), {
      root: document.getElementById('painel'),
      rootMargin: '100px',
    });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} />;
}

const originOf = (r: TripRoute): Endpoint => r.from ?? AQUI;

/** "Escolher no mapa": pick mode with this trip as context. */
export function PickButton({ end, r }: { end: ChooseEnd; r?: TripRoute }) {
  return (
    <button
      type="button"
      class="btn btn-quiet"
      onClick={() => {
        pickMode.value = {
          end,
          ctx: r
            ? {
                to: r.to,
                ...(r.from ? { from: r.from } : {}),
                ...(r.walkM ? { walkM: r.walkM } : {}),
              }
            : {},
        };
        sheetSnap.value = 'peek';
      }}
    >
      Escolher no mapa
    </button>
  );
}

// ---------------------------------------------------------------- endpoint block

function EndpointBlock({
  r,
  fromRes,
  toRes,
}: {
  r: TripRoute;
  fromRes: Resolution;
  toRes: Resolution;
}) {
  const missing = fromRes.state === 'denied' || fromRes.state === 'unavailable';
  const fromName = missing ? 'Escolha de onde sair' : nameOf(fromRes);
  const approx =
    fromRes.state === 'ok' && fromRes.at.accuracyM !== undefined
      ? accuracyText(fromRes.at.accuracyM)
      : null;
  const toName = nameOf(toRes);
  const swap = () => {
    const f = originOf(r);
    navigate(tripTo(f, r.to, r.walkM), { replace: true });
  };
  return (
    <div class="endpoints">
      <div class="endpoint-rows">
        <RouteLink
          class="endpoint"
          to={chooseRoute('de', r)}
          aria-label={`Partida: ${fromName}. Alterar partida.`}
        >
          <span class="endpoint-key muted">De</span>
          <span class="endpoint-val">
            <span translate={false}>{fromName}</span>
            {approx && <span class="muted small">{approx}</span>}
            {originOf(r).kind === 'mapa' && <span class="muted small">{PIN_DETAIL}</span>}
          </span>
        </RouteLink>
        <RouteLink
          class="endpoint"
          to={chooseRoute('para', r)}
          aria-label={`Destino: ${toName}. Alterar destino.`}
        >
          <span class="endpoint-key muted">Para</span>
          <span class="endpoint-val">
            <span translate={false}>{toName}</span>
            {r.to.kind === 'mapa' && <span class="muted small">{PIN_DETAIL}</span>}
          </span>
        </RouteLink>
      </div>
      <button type="button" class="icon-btn" aria-label="Inverter partida e destino" onClick={swap}>
        <IconSwap size={20} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- one option

/** "Trajeto da linha 853 pode estar errado no cadastro", for rides with `suspectTrajeto`. */
function suspectText(rides: readonly RideLeg[]): string | null {
  const n = [...new Set(rides.filter((x) => x.suspectTrajeto).map((x) => x.lineNumber))];
  if (!n.length) return null;
  return `Trajeto ${n.length === 1 ? 'da linha' : 'das linhas'} ${n.join(' e ')} pode estar errado no cadastro`;
}

/** A ride past the end point (`passesTerminal`): no source confirms that the rider may stay aboard. */
const UNCONFIRMED = 'Passa do ponto final, não confirmado: confirme com o motorista';

function TripOptionRow({ o, n, r }: { o: OptionLive; n: number; r: TripRoute }) {
  const net = network.value!;
  const to = tripTo(r.to, r.from, r.walkM, o.key);
  if (o.walkOnly) {
    const km = metres(o.walkM);
    const label = `A pé: ${walkMin(o.it.totals.walkS)} minutos, ${spokenDistance(o.walkM)}, caminho estimado.`;
    return (
      <li>
        <RouteLink class="row trip-option" to={to} aria-label={label}>
          <span class="row-icon" aria-hidden="true">
            <IconWalk size={20} stroke={1.5} />
          </span>
          <span class="row-main">
            <span>A pé</span>
            <span class="muted small">{km} a pé · caminho estimado</span>
          </span>
          <span class="row-end num trip-walk-min">
            {walkMin(o.it.totals.walkS)}
            {NBSP}min
          </span>
        </RouteLink>
      </li>
    );
  }
  const rides = ridesOf(o.it);
  const first = rides[0]!;
  const board = net.stopById.get(first.boardStopId);
  const dep = rowDeparture(o.live);
  const arrival = arrivalOf(o.live, clock.peek());
  const provavel = isProvavel(o.live);
  const unconfirmed = rides.some((x) => x.passesTerminal);
  const suspect = suspectText(rides);
  const transfers = o.transfers;
  const label =
    `Opção ${n}: linha ${first.lineNumber} para ${first.headsign}, do ponto ${stopRest(board?.nome ?? first.boardStopId)}` +
    `${dep ? `, ${departureSpoken(dep)}` : ''}${arrival.startSpoken ? `; ${arrival.startSpoken}` : ''}. ` +
    `${shownM(o.walkM) ? `${walkMin(o.it.totals.walkS)} minutos a pé no total, ${spokenDistance(o.walkM)}` : 'Sem caminhada'}. ` +
    (arrival.startSpoken
      ? `${arrival.spoken[0]!.toUpperCase()}${arrival.spoken.slice(1)}`
      : arrival.spoken) +
    (transfers
      ? `, com ${transfers} baldeação para a linha ${rides
          .slice(1)
          .map((x) => x.lineNumber)
          .join(' e ')}.`
      : '.') +
    (unconfirmed ? ` ${UNCONFIRMED}.` : '') +
    (suspect ? ` ${suspect}.` : '');
  return (
    <li>
      <RouteLink class="row trip-option" to={to} aria-label={label}>
        <span class="row-main">
          <span class="trip-plates">
            {rides.map((x, i) => (
              <Fragment key={i}>
                {i > 0 && (
                  <span class="trip-chev" aria-hidden="true">
                    <IconChevron size={14} />
                  </span>
                )}
                <LineBadge
                  numero={x.lineNumber}
                  sentido={x.sentido}
                  probable={x.afterTimetable === 'linha-provavel'}
                />
              </Fragment>
            ))}
          </span>
          <span class="trip-board clamp-2" translate={false}>
            Ponto {stopRest(board?.nome ?? first.boardStopId)}
          </span>
          {arrival.start && (
            <span class="small trip-start num">
              {arrival.start} <span class="muted trip-start-tag">· programado</span>
            </span>
          )}
          <span class="muted small meta">
            <span class="num">{shownM(o.walkM) ? `${metres(o.walkM)} a pé` : 'sem caminhada'}</span>
            <span aria-hidden="true">·</span>
            <span class="num">{arrival.text}</span>
            {transfers > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {transfers} {transfers === 1 ? 'baldeação' : 'baldeações'}
                </span>
              </>
            )}
            {dep?.kind === 'planned' && (
              <>
                <span aria-hidden="true">·</span>
                <span>programado</span>
              </>
            )}
            {provavel && (
              <>
                <span aria-hidden="true">·</span>
                <span>linha provável</span>
              </>
            )}
          </span>
          {unconfirmed && <span class="small">{UNCONFIRMED}</span>}
          {suspect && <span class="small">{suspect}</span>}
        </span>
        {dep && (
          <span class="row-end trip-dep">
            <DepartureMark f={dep} />
          </span>
        )}
      </RouteLink>
    </li>
  );
}

const spokenDistance = (m: number): string =>
  m >= 1000
    ? `${(Math.round(m / 100) / 10).toLocaleString('pt-BR')} quilômetro${m >= 2000 ? 's' : ''}`
    : `${Math.round(m / 10) * 10} metros`;
