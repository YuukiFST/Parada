/** The trip detail: header facts, "Acompanhar viagem", the steps, and the itinerary on the map. */
import { effect } from '@preact/signals';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type {
  Itinerary,
  LiveDeparture,
  LiveItinerary,
  PlannedDeparture,
  ProbableDeparture,
  RideLeg,
  WalkLeg,
} from '../../plan';
import type { WalkPath } from '../../plan/walk';
import { clock, getEngine, network, online, schedules } from '../../state/app';
import { safeLocalStorage } from '../../state/favorites';
import { NBSP } from '../../state/format';
import { locStatus, userPos, watchLocation } from '../../state/location';
import { startAlertWatch } from '../../state/alertWatch';
import { leaveAlert, notify, notifyPermission, requestNotify } from '../../state/notify';
import {
  distM,
  durationText,
  followState,
  missedText,
  ridesOf,
  rideText,
  stopRest,
  stopsLeftText,
  walkMin,
  type FollowRide,
  type FollowState,
} from '../../state/plan';
import { frameTrip, tripAnnounce, tripDraw, tripLines, type TripDraw } from '../../state/trip';
import { hrefFor, route } from '../../state/router';
import { isInferred } from '../../state/vehicles';
import {
  ConfidenceBars,
  DirTag,
  Eta,
  Fleet,
  LineBadge,
  Passengers,
  RouteLink,
  ViewHeader,
  dirClass,
  etaLabel,
} from '../common';
import { alertable, leaveMin, leaveNow, leaveOf, type Leave } from './leave';
import { liveOf, tripRange, type Point } from './planner';
import {
  LaterHoliday,
  PlannedAt,
  approxMin,
  clockText,
  isProvavel,
  laterText,
  metres,
  onHoliday,
  plannedText,
  trustOf,
  TripFootnote,
  type TripRoute,
} from './shared';
import type { PlanState } from './TripView';

/** "Acompanhar viagem" is offered within this distance of the first boarding stop. */
const FOLLOW_NEAR_M = 1000;
/** The toggle turns itself off this long after the destination is reached. */
const ARRIVED_OFF_MS = 120_000;
/** The sheet follows the current step only if the rider has not scrolled for this long. */
const SCROLL_QUIET_MS = 10_000;
/** Walking paths asked of the routing server per itinerary. */
const MAX_ROUTED_WALKS = 3;
const ROUTE_CONSENT_KEY = 'parada:rota-a-pe';

/**
 * The walking-route client (FOSSGIS request, polyline decoding, consent copy) loads only when a
 * detail with a walk is open and the rider has not declined: it is not in the planner's chunk.
 */
type WalkModule = typeof import('../../plan/walk');
let walkModule: WalkModule | null = null;
const loadWalk = (): Promise<WalkModule> => import('../../plan/walk').then((m) => (walkModule = m));

const storage = safeLocalStorage();
const readConsent = (): '1' | '0' | null => {
  try {
    const v = storage?.getItem(ROUTE_CONSENT_KEY);
    return v === '1' || v === '0' ? v : null;
  } catch {
    return null;
  }
};

type Box = [number, number, number, number];
function boxOf(flat: readonly number[], into?: Box): Box {
  const b: Box = into ?? [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    b[0] = Math.min(b[0], flat[i]!);
    b[1] = Math.min(b[1], flat[i + 1]!);
    b[2] = Math.max(b[2], flat[i]!);
    b[3] = Math.max(b[3], flat[i + 1]!);
  }
  return b;
}
const flatOf = (pts: readonly { lng: number; lat: number }[]): number[] =>
  pts.flatMap((p) => [p.lng, p.lat]);

export function TripDetail({
  r,
  plan,
  it,
  toName,
}: {
  r: TripRoute;
  plan: PlanState;
  it: Itinerary;
  toName: string;
}) {
  const net = network.value!;
  const sch = schedules.value;
  const now = clock.value;
  // Always at the real now: a later-service trip says when it starts and keeps the wait out.
  const live = liveOf(it, sch, now);
  const rides = ridesOf(it);
  const { lo, hi } = tripRange(live, now);
  const lineNo = rides[0]?.lineNumber;

  // ------------------------------------------------ walking paths (consent first)
  const [consent, setConsent] = useState(readConsent);
  const [paths, setPaths] = useState<Map<number, WalkPath>>(new Map());
  const optionKey = r.option ?? '';
  const hasWalk = it.legs.some((l) => l.kind === 'walk' && l.distanceM >= 50);
  const [walkMod, setWalkMod] = useState(walkModule);
  useEffect(() => {
    if (walkMod || consent === '0' || !hasWalk || !online.value) return;
    let alive = true;
    loadWalk()
      .then((m) => alive && setWalkMod(m))
      .catch(() => {
        /* no routing offered; the walks stay estimates */
      });
    return () => {
      alive = false;
    };
  }, [consent, hasWalk]);
  useEffect(() => {
    if (consent !== '1' || !walkMod || !online.value) return;
    const { walkPath } = walkMod;
    const ctl = new AbortController();
    const walks = it.legs
      .map((l, i) => [l, i] as const)
      .filter((x): x is readonly [WalkLeg, number] => x[0].kind === 'walk' && x[0].distanceM >= 50)
      .slice(0, MAX_ROUTED_WALKS);
    void (async () => {
      for (const [leg, i] of walks) {
        // walkPath keeps FOSSGIS's one request per second; it falls back to the estimate itself.
        const p = await walkPath(leg.from, leg.to, { online: true, signal: ctl.signal });
        if (ctl.signal.aborted) return;
        setPaths((m) => new Map(m).set(i, p));
      }
    })();
    return () => ctl.abort();
    // Deps: once per option and consent
  }, [optionKey, consent, walkMod]);
  const decide = (v: '1' | '0') => {
    try {
      storage?.setItem(ROUTE_CONSENT_KEY, v);
    } catch {
      /* the choice holds for this session */
    }
    setConsent(v);
  };
  const routed = (i: number) => paths.get(i)?.source === 'rota';
  const firstWalkS =
    it.legs[0]?.kind === 'walk' ? (routed(0) ? paths.get(0)!.durationS : it.legs[0].durationS) : 0;
  const leave = leaveOf(it, live, firstWalkS, now);

  // ------------------------------------------------ map
  const drawKey = `${optionKey}|${[...paths.keys()].join(',')}`;
  // The camera frames the trip once per option; a routed path arriving later only redraws.
  const framedFor = useRef('');
  useEffect(() => {
    const legs: TripDraw['legs'] = [];
    const points: TripDraw['points'] = [];
    let box: Box | undefined;
    it.legs.forEach((l, i) => {
      if (l.kind === 'ride') {
        legs.push({
          kind: 'ride',
          shape: l.shape,
          sentido: l.sentido,
          estimated: l.shapeEstimated,
        });
        box = boxOf(l.shape, box);
        l.stopIds.forEach((id, k) => {
          const s = net.stopById.get(id);
          if (!s) return;
          const kind = k === 0 ? 'board' : k === l.stopIds.length - 1 ? 'alight' : 'stop';
          points.push({
            kind,
            id: s.id,
            lng: s.lng,
            lat: s.lat,
            sentido: l.sentido,
            ...(kind === 'board'
              ? { label: 'Pegue aqui' }
              : kind === 'alight'
                ? { label: 'Desça aqui' }
                : {}),
          });
        });
      } else {
        const p = paths.get(i);
        const shape = p?.source === 'rota' ? p.geometry.flat() : flatOf([l.from, l.to]);
        legs.push({ kind: 'walk', shape, routed: p?.source === 'rota' });
        box = boxOf(shape, box);
      }
    });
    points.push({ kind: 'dest', lng: plan.to.lng, lat: plan.to.lat, label: plan.to.name });
    if (r.from && r.from.kind !== 'aqui')
      points.push({ kind: 'origin', lng: plan.from.lng, lat: plan.from.lat, label: 'Partida' });
    box = boxOf([plan.to.lng, plan.to.lat, plan.from.lng, plan.from.lat], box);
    tripDraw.value = { legs, points, trajetos: new Set(rides.map((x) => x.trajetoId)) };
    tripLines.value = [...new Set(rides.map((x) => x.lineId))];
    if (framedFor.current !== optionKey) {
      framedFor.current = optionKey;
      frameTrip(box);
    }
    // Deps: drawKey covers it
  }, [drawKey]);

  const frameLeg = (shape: readonly number[]) => frameTrip(boxOf(shape));
  const framePoint = (p: { lng: number; lat: number }) =>
    frameTrip([p.lng - 0.002, p.lat - 0.002, p.lng + 0.002, p.lat + 0.002]);

  // ------------------------------------------------ following
  const firstBoard = rides[0] ? net.stopById.get(rides[0].boardStopId) : null;
  const pos = userPos.value;
  const canFollow =
    !r.from ||
    r.from.kind === 'aqui' ||
    (!!pos && !!firstBoard && distM(pos, firstBoard) <= FOLLOW_NEAR_M);
  const follow = useFollow(it, plan.to, toName);

  const stepClass = (key: string) => (follow.current === key ? 'step is-current' : 'step');
  const current = (key: string) => (follow.current === key ? ('step' as const) : undefined);

  // Steps, in order.
  const steps: JSX.Element[] = [];
  let rideIdx = 0;
  it.legs.forEach((l, i) => {
    if (l.kind === 'walk') {
      const p = paths.get(i);
      const m = p?.source === 'rota' ? p.distanceM : l.distanceM;
      const s = p?.source === 'rota' ? p.durationS : l.durationS;
      const toStop = l.toStopId ? net.stopById.get(l.toStopId) : null;
      const key = toStop ? `walk-${rideIdx}` : 'walk-end';
      const isFirst = i === 0;
      const atStop = isFirst && toStop && l.distanceM < 30;
      const shape = p?.source === 'rota' ? p.geometry.flat() : flatOf([l.from, l.to]);
      steps.push(
        <li key={`w${i}`} class={`${stepClass(key)} step-walk`} aria-current={current(key)}>
          <h3>
            <button type="button" class="step-btn" onClick={() => frameLeg(shape)}>
              {atStop ? (
                <>
                  Você está no ponto <span translate={false}>{stopRest(toStop.nome)}</span>
                </>
              ) : toStop ? (
                <>
                  Caminhe até o ponto <span translate={false}>{stopRest(toStop.nome)}</span>
                </>
              ) : (
                <>
                  Caminhe até <span translate={false}>{toName}</span>
                </>
              )}
            </button>
          </h3>
          {!atStop && (
            <p class="muted small meta">
              <span class="num">{metres(m)}</span>
              <span aria-hidden="true">·</span>
              <span class="num">
                {walkMin(s)}
                {NBSP}min a pé
              </span>
              {!routed(i) && <span class="tag-estimate">caminho estimado</span>}
            </p>
          )}
          {!atStop && !routed(i) && (
            <p class="hint">Caminho em linha reta: as ruas podem fazer a caminhada ser maior.</p>
          )}
        </li>,
      );
      return;
    }
    const k = rideIdx++;
    const prev = it.legs[i - 1];
    // Two rides back to back: the transfer is at the same stop.
    if (k > 0 && prev?.kind === 'ride')
      steps.push(
        <li
          key={`stay${k}`}
          class={`${stepClass(`walk-${k}`)} step-walk`}
          aria-current={current(`walk-${k}`)}
        >
          <h3>Fique no mesmo ponto</h3>
        </li>,
      );
    const lr = live.rides.find((x) => x.legIndex === i);
    steps.push(
      <WaitStep
        key={`wait${k}`}
        leg={l}
        k={k}
        departures={lr?.departures}
        walkS={k === 0 ? firstWalkS : 0}
        cls={stepClass(`wait-${k}`)}
        cur={current(`wait-${k}`)}
        onFrame={() => {
          const s = net.stopById.get(l.boardStopId);
          if (s) framePoint(s);
        }}
      />,
    );
    steps.push(
      <RideStep
        key={`ride${k}`}
        leg={l}
        cls={stepClass(`ride-${k}`)}
        cur={current(`ride-${k}`)}
        meta={
          follow.state?.kind === 'ride' && follow.state.ride === k
            ? stopsLeftText(follow.state.stopsLeft)
            : null
        }
        paused={follow.paused && follow.current === `ride-${k}`}
        onFrame={() => frameLeg(l.shape)}
      />,
    );
    const alight = net.stopById.get(l.alightStopId);
    const before = net.stopById.get(l.stopIds[l.stopIds.length - 2] ?? '');
    steps.push(
      <li key={`alight${k}`} class={`step step-ride ${dirClass(l.sentido)}`}>
        <h3>
          Desça no ponto{' '}
          <RouteLink to={{ view: 'stop', stopId: l.alightStopId, to: r.to }}>
            <span translate={false}>{stopRest(alight?.nome ?? l.alightStopId)}</span>
          </RouteLink>
        </h3>
        {before && l.stopIds.length > 2 && (
          <p class="small">
            O ponto anterior é <span translate={false}>{before.nome}</span>: prepare-se para descer.
          </p>
        )}
      </li>,
    );
  });
  steps.push(
    <li key="arrive" class={`${stepClass('arrive')} step-arrive`} aria-current={current('arrive')}>
      <h3>
        <button type="button" class="step-btn" onClick={() => framePoint(plan.to)}>
          {live.basis === 'programado'
            ? `Chegada por volta de ${clockText(live.arriveEstMs)}, entre ${clockText(live.arriveAt.earliestMs)} e ${clockText(live.arriveAt.latestMs)}.`
            : `Chegada estimada entre ${clockText(live.arriveAt.earliestMs)} e ${clockText(live.arriveAt.latestMs)}.`}
        </button>
      </h3>
    </li>,
  );

  const transfers = it.totals.transfers;
  return (
    <>
      <ViewHeader
        title={
          <>
            Até <span translate={false}>{toName}</span>
          </>
        }
      />
      <p class="trip-facts num">
        {factsText(live, Math.max(0, lo), Math.max(0, hi))}
        {transfers > 0 && ` · ${transfers} ${transfers === 1 ? 'baldeação' : 'baldeações'}`}
      </p>
      <LaterHoliday lives={[live]} />
      {(() => {
        const followBtn = canFollow ? (
          <button
            type="button"
            class="btn follow-btn"
            aria-pressed={follow.on}
            onClick={() => follow.toggle()}
          >
            Acompanhar viagem
          </button>
        ) : null;
        return leave ? <LeaveBlock leave={leave} now={now} extra={followBtn} /> : followBtn;
      })()}
      {follow.denied && (
        <p class="hint">Sem permissão de localização: o acompanhamento precisa dela.</p>
      )}
      {follow.on && follow.paused && !follow.current.startsWith('ride') && (
        <p class="hint">
          Acompanhamento pausado: localização imprecisa. Confira os pontos pelo nome.
        </p>
      )}
      {follow.banner && (
        <div class="next-stop-banner">
          <h3>Desça no próximo ponto</h3>
          <p translate={false}>{follow.banner}</p>
        </div>
      )}
      {consent === null && hasWalk && walkMod && !!online.value && (
        <div class="route-consent">
          <p class="small">{walkMod.WALK_ROUTING.notice}</p>
          <div class="actions">
            <button type="button" class="btn btn-quiet" onClick={() => decide('1')}>
              Traçar caminho a pé
            </button>
            <button type="button" class="link-btn" onClick={() => decide('0')}>
              Agora não
            </button>
          </div>
        </div>
      )}
      <ol class="steps" aria-label="Passo a passo">
        {steps}
      </ol>
      {walkMod && [...paths.values()].some((p) => p.source === 'rota') && (
        <p class="footnote">{walkMod.WALK_ROUTING.attribution}</p>
      )}
      <TripFootnote />
      {lineNo && <span hidden data-trip-line={lineNo} />}
    </>
  );
}

/** The header's facts: when it starts (later service), how long, when it arrives. */
function factsText(live: LiveItinerary, lo: number, hi: number): string {
  const between = `chegada entre ${clockText(live.arriveAt.earliestMs)} e ${clockText(live.arriveAt.latestMs)}`;
  if (live.startsLater)
    return `Primeira saída ${laterText(live.startsLater)} · ${durationText(lo, hi)} de viagem`;
  if (isProvavel(live)) {
    const d = durationText(lo, hi);
    return `${d.startsWith('~') ? d : `~${d}`} · linha provável · ${between}`;
  }
  if (live.basis === 'programado')
    return `chegada ~${clockText(live.arriveEstMs)} · entre ${clockText(live.arriveAt.earliestMs)} e ${clockText(live.arriveAt.latestMs)}`;
  return `${durationText(lo, hi)} · ${between}`;
}

// ---------------------------------------------------------------- leave time and its alert

/**
 * "Saia em 6 min para pegar o 103" (live bus with a reported line), "Saia às 23:15 …" with the
 * `Planned` face, or "Saia por volta de 23:31 … · linha provável"; and "Me avise".
 */
function LeaveBlock({
  leave,
  now,
  extra,
}: {
  leave: Leave;
  now: number;
  /** "Acompanhar viagem", in the same row as the alert. */
  extra: JSX.Element | null;
}) {
  // The alert lives app-wide (src/state/alertWatch.ts): it fires on any screen while Parada is
  // open and visible; this block keeps its time current while the trip is on screen.
  const key = hrefFor(route.value);
  const set = leaveAlert.value;
  const on = !!set && set.key === key;
  const fired = on && !!set.firedAt;
  const perm = notifyPermission.value;
  const can = alertable(leave, now);
  const due = leaveNow(leave, now);
  const trust = leave.kind === 'live' ? trustOf(leave.d) : null;
  const vary = trust ? trust.level !== 'alta' : onHoliday(leave.atMs);

  useEffect(() => {
    const cur = leaveAlert.peek();
    if (!cur || cur.key !== key || cur.firedAt || leave.kind === 'provavel') return;
    if (cur.atMs !== leave.atMs || cur.vary !== vary)
      leaveAlert.value = { ...cur, atMs: leave.atMs, vary };
  }, [key, leave.atMs, leave.kind, vary]);

  const turn = () => {
    if (on) return void (leaveAlert.value = null);
    if (leave.kind === 'provavel') return;
    leaveAlert.value = { key, atMs: leave.atMs, lineNumber: leave.lineNumber, vary };
    startAlertWatch();
    void requestNotify();
  };

  const badge = <span translate={false}>{leave.lineNumber}</span>;
  let line;
  if (leave.kind === 'live')
    line = due ? (
      <>Saia agora para pegar o {badge}</>
    ) : (
      <>
        Saia em {leaveMin(leave.inS)}
        {NBSP}min para pegar o {badge}
      </>
    );
  else if (leave.kind === 'planned')
    line = (
      <>
        Saia {leave.tomorrow ? 'amanhã ' : ''}às <PlannedAt ms={leave.atMs} /> para pegar o {badge}
      </>
    );
  else
    line = (
      <>
        Saia por volta de {clockText(leave.atMs)} para pegar o {badge}
      </>
    );
  const tag =
    leave.kind === 'planned'
      ? 'programado'
      : leave.kind === 'provavel'
        ? 'linha provável'
        : trust && trust.level !== 'alta'
          ? 'previsão aproximada, pode variar'
          : 'ao vivo';

  return (
    <div class="leave">
      <p class="leave-line num">
        {line} <span class="muted leave-tag">· {tag}</span>
      </p>
      <div class="leave-actions">
        {(can || (on && !fired)) && (
          <button
            type="button"
            class="btn leave-alert"
            aria-pressed={on}
            aria-label="Me avise na hora de sair"
            aria-describedby={on ? 'leave-note' : undefined}
            onClick={turn}
          >
            Me avise
          </button>
        )}
        {extra}
      </div>
      {on && fired && <p class="hint">Aviso de saída enviado.</p>}
      {on && !fired && (
        <p class="hint" id="leave-note">
          O aviso funciona com o Parada aberto e visível, em qualquer tela do app; em segundo plano
          ele não chega.
          {perm === 'granted'
            ? ''
            : perm === 'default'
              ? ' Permita as notificações para receber o aviso.'
              : ' Sem permissão de notificação: o celular vibra e o aviso aparece na tela.'}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- wait and ride steps

function WaitStep({
  leg,
  k,
  departures,
  walkS,
  cls,
  cur,
  onFrame,
}: {
  leg: RideLeg;
  k: number;
  departures: ReturnType<typeof liveOf>['rides'][number]['departures'] | undefined;
  /** The walk ahead, routed when traced: the buses listed leave time for it, as "Saia em" does. */
  walkS: number;
  cls: string;
  cur: 'step' | undefined;
  onFrame: () => void;
}) {
  const now = clock.value;
  const eng = getEngine();
  const liveItems: LiveDeparture[] = departures?.kind === 'ao-vivo' ? departures.items : [];
  const planned: PlannedDeparture[] = departures?.kind === 'programado' ? departures.items : [];
  const caught = (d: LiveDeparture | ProbableDeparture) => d.catchable && d.earliestS >= walkS;
  const probable: ProbableDeparture[] =
    departures?.kind === 'provavel' ? departures.items.filter(caught).slice(0, 3) : [];
  const missed = liveItems.filter((d) => !caught(d)).length;
  const liveShown = liveItems.filter(caught).slice(0, 3);
  const plannedShown = planned
    .filter((d) => d.catchable && d.atMs >= now + walkS * 1000)
    .slice(0, 3);
  return (
    <li class={`${cls} step-ride ${dirClass(leg.sentido)}`} aria-current={cur}>
      <h3>
        <button type="button" class="step-btn" onClick={onFrame}>
          Pegue a linha{' '}
          <LineBadge
            numero={leg.lineNumber}
            sentido={leg.sentido}
            probable={leg.afterTimetable === 'linha-provavel'}
          />{' '}
          para <span translate={false}>{leg.headsign}</span>
        </button>
      </h3>
      <DirTag sentido={leg.sentido} />
      {missed > 0 && <p class="hint">{missedText(missed)}</p>}
      {departures?.kind === 'fora-de-hora' && (
        <p class="hint">
          Pela tabela, a linha {leg.lineNumber} não roda agora. Próxima saída deste ponto{' '}
          {departures.tomorrow ? 'amanhã ' : ''}às <PlannedAt ms={departures.nextAtMs} />
        </p>
      )}
      {leg.afterTimetable && departures?.kind !== 'fora-de-hora' && (
        <p class="hint">
          {leg.afterTimetable === 'linha-provavel'
            ? 'Depois do último horário: um ônibus com linha provável ainda está na rua. Confira o letreiro.'
            : 'Depois do último horário: um ônibus desta linha ainda está na rua.'}
        </p>
      )}
      {liveItems.length === 0 &&
        probable.length === 0 &&
        !leg.afterTimetable &&
        departures?.kind !== 'fora-de-hora' && (
          <p class="hint">
            Nenhum ônibus desta linha ao vivo agora. Parte da frota circula sem linha informada,
            então o horário programado é a referência.
          </p>
        )}
      <ul class="list">
        {liveShown.map((d) => {
          const view = eng?.view(d.vehicleId, now);
          const trust = trustOf(d);
          return (
            <li key={d.vehicleId}>
              <RouteLink
                to={{ view: 'vehicle', vehicleId: d.vehicleId }}
                class="row arrival"
                aria-label={`Linha ${leg.lineNumber}, carro ${d.prefixo}, ${etaLabel(d.etaS, trust)}. Seguir no mapa.`}
              >
                <LineBadge numero={leg.lineNumber} sentido={leg.sentido} />
                <span class="row-main">
                  <span class="muted small meta">
                    <Fleet prefixo={d.prefixo} />
                    <ConfidenceBars c={trust.level} />
                    {trust.reason === 'old' && <span>posição antiga</span>}
                    {!isInferred(view) && (
                      <Passengers p={passengerOf(d.vehicleId, leg.boardStopId)} />
                    )}
                  </span>
                </span>
                <Eta sec={d.etaS} trust={trust} />
              </RouteLink>
            </li>
          );
        })}
        {liveShown.length === 0 &&
          probable.map((d) => (
            <li key={d.vehicleId}>
              <RouteLink
                to={{ view: 'vehicle', vehicleId: d.vehicleId }}
                class="row arrival"
                aria-label={`Carro ${d.prefixo}, linha provável ${leg.lineNumber}, em cerca de ${Math.max(1, Math.round(d.approxS / 60))} minutos. Seguir no mapa.`}
              >
                <LineBadge numero={leg.lineNumber} sentido={leg.sentido} probable />
                <span class="row-main">
                  <span class="muted small meta">
                    <Fleet prefixo={d.prefixo} />
                    <span>linha provável</span>
                  </span>
                </span>
                <span class="trip-approx num" aria-hidden="true">
                  {approxMin(d.approxS)}
                </span>
              </RouteLink>
            </li>
          ))}
        {liveShown.length === 0 &&
          plannedShown.map((d) => (
            <li key={d.atMs} class="row">
              <LineBadge numero={leg.lineNumber} sentido={leg.sentido} />
              <span class="row-main">
                <span class="muted small">
                  {d.atFirstStop ? 'programado' : 'programado, estimado pela distância'}
                </span>
              </span>
              <PlannedAt ms={d.atMs} />
            </li>
          ))}
      </ul>
      {k > 0 && liveShown.length === 0 && plannedShown.length > 0 && (
        <p class="small">
          Conexão estimada: confira o horário ao descer.
          {plannedShown[1] &&
            ` Se perder, o próximo é às ${plannedText(plannedShown[1].atMs)} (programado).`}
        </p>
      )}
    </li>
  );
}

/** Passengers of a bus at the boarding stop, from the engine's own arrival there. */
function passengerOf(vehicleId: string, stopId: string): number | null {
  const a = getEngine()
    ?.arrivals(stopId, clock.peek())
    .find((x) => x.vehicleId === vehicleId);
  return a?.passengers ?? null;
}

function RideStep({
  leg,
  cls,
  cur,
  meta,
  paused,
  onFrame,
}: {
  leg: RideLeg;
  cls: string;
  cur: 'step' | undefined;
  meta: string | null;
  paused: boolean;
  onFrame: () => void;
}) {
  const net = network.value!;
  const [open, setOpen] = useState(false);
  const n = leg.stopsCount;
  const ridden = leg.stopIds.slice(1);
  return (
    <li class={`${cls} step-ride ${dirClass(leg.sentido)}`} aria-current={cur}>
      <h3>
        <button type="button" class="step-btn" onClick={onFrame}>
          Siga por {n} {n === 1 ? 'ponto' : 'pontos'}
        </button>
      </h3>
      <p class="muted small meta">
        <span class="num">{rideText(leg.ridingS)}</span>
        {meta && (
          <>
            <span aria-hidden="true">·</span>
            <span>{meta}</span>
          </>
        )}
      </p>
      {leg.passesTerminal && (
        <p class="small">
          Continuação não confirmada: o ônibus chega ao ponto final e deve seguir viagem com você a
          bordo. Confirme com o motorista ao embarcar.
        </p>
      )}
      {leg.suspectTrajeto && (
        <p class="small">
          O trajeto da linha {leg.lineNumber} pode estar errado no cadastro: pontos podem estar fora
          do lugar e os tempos são menos certos. Confirme com o motorista onde descer.
        </p>
      )}
      {paused && (
        <p class="hint">
          Acompanhamento pausado: localização imprecisa. Confira os pontos pelo nome.
        </p>
      )}
      <button type="button" class="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Esconder os pontos' : `Mostrar os ${n} ${n === 1 ? 'ponto' : 'pontos'}`}
      </button>
      {open && (
        <ol class={`ridden${ridden.length > 50 ? ' long-list' : ''}`}>
          {ridden.map((id) => (
            <li key={id} translate={false}>
              {net.stopById.get(id)?.nome ?? id}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

// ---------------------------------------------------------------- following

interface Follow {
  on: boolean;
  denied: boolean;
  paused: boolean;
  state: FollowState | null;
  /** Step key of the current step, '' when off. */
  current: string;
  banner: string | null;
  toggle(): void;
}

function useFollow(it: Itinerary, dest: Point, destName: string): Follow {
  const net = network.value!;
  const [on, setOn] = useState(false);
  const [denied, setDenied] = useState(false);
  const [state, setState] = useState<FollowState | null>(null);
  const prev = useRef<FollowState | null>(null);
  const cued = useRef(new Set<string>());
  const lastScroll = useRef(0);
  const rides: FollowRide[] = ridesOf(it).map((l) => ({
    shape: l.shape,
    stops: l.stopIds.flatMap((id) => {
      const s = net.stopById.get(id);
      return s ? [{ lat: s.lat, lng: s.lng }] : [];
    }),
  }));

  useEffect(() => {
    if (!on) return;
    // The location service picks the best fix (docs/localizacao.md); one hold per toggle.
    const release = watchLocation();
    const onScroll = () => (lastScroll.current = Date.now());
    const sheet = document.getElementById('painel');
    sheet?.addEventListener('scroll', onScroll, { passive: true, capture: true });
    let offTimer: ReturnType<typeof setTimeout> | null = null;
    const stop = effect(() => {
      const st = locStatus.value;
      if (st === 'denied' || st === 'unavailable') {
        setOn(false);
        if (st === 'denied') setDenied(true);
        return;
      }
      const u = userPos.value;
      if (!u) return;
      {
        const next = followState(
          { lat: u.lat, lng: u.lng, accuracyM: u.accuracyM },
          rides,
          dest,
          prev.current,
        );
        if (next.kind !== 'paused') prev.current = next;
        setState(next);
        if (next.kind === 'ride' && next.alightNext && !cued.current.has(`r${next.ride}`)) {
          cued.current.add(`r${next.ride}`);
          const leg = ridesOf(it)[next.ride]!;
          tripAnnounce.value = `Desça no próximo ponto: ${stopRest(net.stopById.get(leg.alightStopId)?.nome ?? '')}`;
          navigator.vibrate?.(200);
          if (notifyPermission.peek() === 'granted')
            void notify('Desça no próximo ponto', net.stopById.get(leg.alightStopId)?.nome ?? '', {
              tag: 'parada-desca',
              url: location.pathname + location.search,
            });
        }
        if (next.kind === 'arrived' && !cued.current.has('arrived')) {
          cued.current.add('arrived');
          tripAnnounce.value = `Você chegou perto de ${destName}.`;
          offTimer = setTimeout(() => setOn(false), ARRIVED_OFF_MS);
        }
        if (next.kind === 'paused' && !cued.current.has('paused')) {
          cued.current.add('paused');
          tripAnnounce.value = 'Acompanhamento pausado: localização imprecisa.';
        } else if (next.kind !== 'paused') cued.current.delete('paused');
      }
    });
    return () => {
      stop();
      release();
      sheet?.removeEventListener('scroll', onScroll, { capture: true });
      if (offTimer) clearTimeout(offTimer);
    };
    // Deps: one watch per toggle
  }, [on]);

  const s = on ? (state?.kind === 'paused' ? prev.current : state) : null;
  const current = !s
    ? ''
    : s.kind === 'arrived'
      ? 'arrive'
      : s.kind === 'ride'
        ? `ride-${s.ride}`
        : s.kind === 'wait'
          ? `wait-${s.ride}`
          : s.kind === 'walk'
            ? s.ride < rides.length
              ? `walk-${s.ride}`
              : 'walk-end'
            : '';
  // Bring the current step into view unless the rider scrolled in the last 10 s.
  useEffect(() => {
    if (!current || Date.now() - lastScroll.current < SCROLL_QUIET_MS) return;
    document
      .querySelector('#painel .step[aria-current="step"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  const banner =
    on && state?.kind === 'ride' && state.alightNext
      ? (net.stopById.get(ridesOf(it)[state.ride]!.alightStopId)?.nome ?? null)
      : null;
  return {
    on,
    denied,
    paused: on && state?.kind === 'paused',
    state: on ? state : null,
    current,
    banner,
    toggle: () => {
      setDenied(false);
      if (on) {
        setOn(false);
        setState(null);
        prev.current = null;
      } else {
        cued.current.clear();
        setOn(true);
      }
    },
  };
}
