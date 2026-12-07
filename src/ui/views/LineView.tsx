import '../styles/line.css';
import { useEffect } from 'preact/hooks';
import type { Arrival, Line, Network, Trajeto, VehicleView } from '../../core/types';
import {
  offlineNow,
  online,
  liveUnavailable,
  clock,
  ensureSchedules,
  favorites,
  feedStale,
  fleetLoaded,
  getEngine,
  localNow,
  network,
  schedules,
  schedulesError,
  toggleFavLine,
} from '../../state/app';
import { formatBusCount, formatDistance, formatTripMin } from '../../state/format';
import { isWide, sheetSnap, type Snap } from '../../state/layout';
import { activeTrajetoId, lineName } from '../../state/lines';
import { goBack, hrefFor, navigate, route, type Route } from '../../state/router';
import { saverOn } from '../../state/saver';
import { holidayOf, holidayText } from '../../data/holidays';
import { offPathStops } from '../../data/offPath';
import { dayTypeOfYmd, nextPlanned, plannedAtStop } from '../../state/schedule';
import { addDaysYmd, formatClock } from '../../state/time';
import type { TimetableDay } from '../../state/url';
import {
  confirmedTrajetoId,
  displayStateOf,
  isInferred,
  onLine,
  predictionTrust,
  signalAge,
  vehicleSentido,
  vehicleTrajetoId,
} from '../../state/vehicles';
import {
  DirIcon,
  DirTag,
  Empty,
  Eta,
  FavButton,
  Fleet,
  LineBadge,
  Passengers,
  Planned,
  ViewHeader,
  dirClass,
  positionShort,
  RouteLink,
} from '../common';
import { IconBus, Svg, type P } from '../icons';
import { MapCard } from '../MapCard';
import { Timetable, todayTimetableDay } from './line/Timetable';

const DIR_WORD = { ida: 'Ida', volta: 'Volta', unico: 'Circular' } as const;

/** Clock glyph for "Horários" (track 1B draws its own, per docs/design/r4/CONTRATOS.md). */
const IconClock = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.5 2" />
  </Svg>
);

/** Live data is arriving and current: the only state allowed to read as live (the green dot). */
const liveNow = (): boolean => fleetLoaded.value && !offlineNow() && !feedStale.value;

/** Buses listed for one direction, each in exactly one group. */
interface Count {
  /** Line reported by the feed, seen running this direction. */
  reported: number;
  /** Line inferred by the engine. */
  probable: number;
  /** Line reported, direction not confirmed yet: it may belong to the other segment. */
  unconfirmed: number;
  /** No position for 180 s or more: not "em operação". */
  silent: number;
}
const countOf = (vs: VehicleView[], t: Trajeto | undefined, only: boolean): Count => {
  const c: Count = { reported: 0, probable: 0, unconfirmed: 0, silent: 0 };
  for (const v of vs) {
    if (signalAge(v) === 'silent') c.silent++;
    else if (isInferred(v)) c.probable++;
    else if (only || confirmedTrajetoId(v) === t?.id) c.reported++;
    else c.unconfirmed++;
  }
  return c;
};

/**
 * Row 2 of the card: "2 ônibus em operação", "1 com linha provável", "1 sem sinal". Offline or with
 * a stale feed it says how old the count is. Every kind of bus is counted apart (`Count`), and none
 * found is "nenhum localizado": buses also run without reporting their line.
 */
function countFacts(c: Count): string[] {
  const unavailable = online.value && liveUnavailable.value;
  if (!fleetLoaded.value)
    return [
      unavailable
        ? 'posições indisponíveis'
        : offlineNow()
          ? 'sem posições ao vivo'
          : 'buscando ônibus…',
    ];
  // Offline every bus turns silent in time: the count is the last update's.
  const known = c.reported + c.unconfirmed + c.silent;
  const probable = c.probable > 0 ? [`${c.probable} com linha provável`] : [];
  if (unavailable)
    return [`${formatBusCount(known)} na última atualização, posições indisponíveis`, ...probable];
  if (offlineNow()) return [`${formatBusCount(known)} na última atualização`, ...probable];
  if (feedStale.value)
    return [
      known ? `${formatBusCount(known)}, posições atrasadas` : 'posições atrasadas',
      ...probable,
    ];
  const groups: [number, string][] = [
    [c.reported, 'em operação'],
    [c.unconfirmed, 'com sentido não confirmado'],
    [c.probable, 'com linha provável'],
    [c.silent, 'sem sinal'],
  ];
  const facts = groups
    .filter(([n]) => n > 0)
    .map(([n, what], i) => `${i === 0 ? formatBusCount(n) : n} ${what}`);
  return facts.length ? facts : ['nenhum ônibus localizado'];
}

/** Why the positions are not live now, in the card's words; null while they are. */
const liveWarning = (): string | null =>
  online.value && liveUnavailable.value
    ? 'posições indisponíveis'
    : offlineNow()
      ? 'sem posições ao vivo'
      : feedStale.value
        ? 'posições atrasadas'
        : null;

/** Tolerance behind a bus within which a stop still counts as "ahead" (matches the engine's). */
const BEHIND_TOL_M = 30;

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });
/** "segunda-feira" for a YYYYMMDD date. */
const weekdayOf = (ymd: string): string =>
  WEEKDAY.format(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));

/** Snap to return to when the rider closes the timetable with its own back button. */
let snapBeforeTimetable: Snap | null = null;

const firstStopName = (net: Network, t: Trajeto): string =>
  net.stopById.get(t.stops[0]?.stopId ?? '')?.nome ?? 'início da linha';

export function LineView({ lineId, trajetoId }: { lineId: string; trajetoId: string | undefined }) {
  const net = network.value!;
  const line = net.lineById.get(lineId);
  useEffect(ensureSchedules, []);
  const r = route.value;
  const horarios: TimetableDay | undefined =
    r.view === 'line' && r.lineId === lineId ? r.horarios : undefined;
  if (!line) {
    return (
      <>
        <ViewHeader title="Linha não encontrada" />
        <Empty>
          Esta linha não existe ou saiu de operação.{' '}
          <RouteLink to={{ view: 'lines' }}>Procure pelo número em Linhas</RouteLink>.
        </Empty>
      </>
    );
  }
  const tId = activeTrajetoId(net, lineId, trajetoId);
  const trajetos = line.trajetoIds.map((id) => net.trajetoById.get(id)).filter((t) => !!t);
  const t = trajetos.find((x) => x.id === tId);
  const wide = isWide.value;

  // One pass over the fleet per tick, shared by the counts, the vehicle list and the stop list.
  const now = clock.value;
  const eng = getEngine();
  // Display filter only: the engine tracks the whole fleet. Includes buses on an inferred line.
  const views = eng ? eng.views(now).filter((v) => onLine(net, v, lineId)) : [];
  // A direction's buses: those not confirmed on another one (the "Em operação" list's rule).
  const inDir = (x: Trajeto | undefined) =>
    views.filter((v) => {
      const on = confirmedTrajetoId(v) ?? (isInferred(v) ? vehicleTrajetoId(v) : null);
      return on === null || on === x?.id;
    });
  const shown = inDir(t);
  const tripMin = t
    ? net.tripMinByTrajeto?.get(t.id)?.[dayTypeOfYmd(localNow.value.date)]
    : undefined;

  return (
    <>
      <LineCard
        tripMin={tripMin}
        line={line}
        t={t}
        count={countOf(shown, t, trajetos.length === 1)}
        horarios={horarios}
        wide={wide}
      />
      {/* Phone: the title is in the card over the map; the panel keeps a heading for the skip link
          and for screen readers that jump by heading inside it. */}
      {!wide && !horarios && (
        <h2 class="sr-only" translate={false}>
          {lineName(line)}
        </h2>
      )}
      {horarios && t ? (
        <>
          <ViewHeader title="Horários" />
          <Directions
            lineId={lineId}
            trajetos={trajetos}
            tId={tId}
            inDir={inDir}
            horarios={horarios}
          />
          <Timetable
            lineId={lineId}
            t={t}
            day={horarios}
            sch={schedules.value}
            firstStop={firstStopName(net, t)}
          />
        </>
      ) : (
        <>
          <Directions lineId={lineId} trajetos={trajetos} tId={tId} inDir={inDir} />
          <LineVehicles net={net} views={shown} />
          {t ? (
            <StopList net={net} t={t} views={views} now={now} />
          ) : (
            <Empty>Esta linha não tem trajeto cadastrado</Empty>
          )}
        </>
      )}
    </>
  );
}

/** The card over the map (phone) or at the top of the side panel (desktop). */
function LineCard({
  tripMin,
  line,
  t,
  count,
  horarios,
  wide,
}: {
  tripMin: number | undefined;
  line: Line;
  t: Trajeto | undefined;
  count: Count;
  horarios: TimetableDay | undefined;
  wide: boolean;
}) {
  const isFav = favorites.value.lines.includes(line.id);
  const facts = [
    ...countFacts(count),
    tripMin ? formatTripMin(tripMin) : null,
    t && t.lengthM > 0 ? formatDistance(t.lengthM) : null,
    saverOn.value && fleetLoaded.value && !offlineNow() ? 'atualiza a cada 1 min' : null,
  ].filter((x) => x !== null);
  const warning = liveWarning();
  const timetable: Route = {
    view: 'line',
    lineId: line.id,
    ...(t ? { trajetoId: t.id } : {}),
    horarios: todayTimetableDay(localNow.value.date),
  };
  return (
    <MapCard
      back={wide}
      badge={<LineBadge numero={line.numero} big />}
      warning={warning}
      title={lineName(line)}
      translateTitle={false}
      destination={
        t && (
          <>
            para <span translate={false}>{t.headsign}</span>
          </>
        )
      }
      facts={
        <span class="facts-line num">
          {liveNow() && count.reported > 0 && <span class="live-dot" aria-hidden="true" />}
          {facts.map((f, i) => (
            <span key={i} class={warning && i === 0 ? 'warn-text' : undefined}>
              {i > 0 && (
                <span class="fact-sep" aria-hidden="true">
                  ·
                </span>
              )}
              {f}
            </span>
          ))}
        </span>
      }
      actions={
        <>
          <a
            class={`icon-btn line-hours${horarios ? ' is-on' : ''}`}
            href={hrefFor(timetable)}
            aria-label={`Quadro de horários da linha ${line.numero}`}
            aria-current={horarios ? 'page' : undefined}
            onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              if (horarios) return closeTimetable();
              snapBeforeTimetable = sheetSnap.peek();
              navigate(timetable);
              // A grid of times needs the room; the rider asked for it with this tap.
              sheetSnap.value = 'full';
            }}
          >
            <IconClock />
          </a>
          <FavButton
            on={isFav}
            onToggle={() => toggleFavLine(line.id)}
            what={`a linha ${line.numero}`}
          />
        </>
      }
    />
  );
}

function closeTimetable(): void {
  goBack();
  if (snapBeforeTimetable) sheetSnap.value = snapBeforeTimetable;
  snapBeforeTimetable = null;
}

/**
 * The direction selector: the whole sheet at peek (`data-peek-end`). Two segments, each with its
 * direction word and icon in its colour and its bus count; "para <destino>" is in each segment's
 * accessible name, and the card shows the selected one. A circular or single-direction line shows
 * one segment that is not a control.
 */
function Directions({
  lineId,
  trajetos,
  tId,
  inDir,
  horarios,
}: {
  lineId: string;
  trajetos: Trajeto[];
  tId: string | null;
  inDir: (x: Trajeto) => VehicleView[];
  horarios?: TimetableDay;
}) {
  if (trajetos.length === 0) return null;
  const segment = (x: Trajeto) => {
    const c = countOf(inDir(x), x, trajetos.length === 1);
    const found: string[] = [];
    if (c.reported > 0) found.push(`${formatBusCount(c.reported)} em operação`);
    if (c.probable > 0)
      found.push(`${found.length ? c.probable : formatBusCount(c.probable)} com linha provável`);
    const said =
      `${DIR_WORD[x.sentido]}, ` +
      (fleetLoaded.value && found.length
        ? found.join(' e ') + (trajetos.length > 1 ? ' neste sentido, ' : ', ')
        : '') +
      `para ${x.headsign}`;
    const body = (
      <>
        <span class="line-dir-top">
          <span class="seg-kicker">
            <DirIcon sentido={x.sentido} size={16} />
            {DIR_WORD[x.sentido]}
          </span>
          {/* No "0": buses also run without reporting their line. */}
          {fleetLoaded.value && found.length > 0 && (
            <span class="seg-count num" aria-hidden="true">
              <IconBus size={14} />
              {c.reported > 0 && c.reported}
              {c.probable > 0 && <span class="line-dir-probable">~{c.probable}</span>}
            </span>
          )}
        </span>
      </>
    );
    return { said, body };
  };
  if (trajetos.length === 1) {
    const x = trajetos[0]!;
    const { said, body } = segment(x);
    return (
      <div class="segmented line-dirs is-single" data-peek-end>
        <div class={`line-dir ${dirClass(x.sentido)}`} role="group" aria-label={said}>
          {body}
        </div>
      </div>
    );
  }
  return (
    <div class="segmented line-dirs" role="group" aria-label="Sentido" data-peek-end>
      {trajetos.map((x) => {
        const { said, body } = segment(x);
        return (
          <button
            key={x.id}
            type="button"
            class={`line-dir ${dirClass(x.sentido)}`}
            aria-pressed={x.id === tId}
            aria-label={said}
            onClick={() =>
              navigate(
                { view: 'line', lineId, trajetoId: x.id, ...(horarios ? { horarios } : {}) },
                { replace: true },
              )
            }
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}

function LineVehicles({ net, views }: { net: Network; views: VehicleView[] }) {
  const sorted = [...views].sort((a, b) => a.fix.prefixo.localeCompare(b.fix.prefixo));
  const list = sorted.filter((v) => signalAge(v) !== 'silent');
  const silent = sorted.filter((v) => signalAge(v) === 'silent');
  return (
    <>
      <section aria-labelledby="h-veh">
        <h3 id="h-veh" class="section-title">
          Em operação
        </h3>
        {!fleetLoaded.value ? (
          <p class="hint">
            {online.value && liveUnavailable.value
              ? 'As posições ao vivo estão indisponíveis agora'
              : offlineNow()
                ? 'Sem conexão: as posições ao vivo voltam com a internet'
                : 'Buscando ônibus…'}
          </p>
        ) : list.length === 0 ? (
          <p class="hint">Nenhum ônibus desta linha localizado agora</p>
        ) : (
          <VehicleRows net={net} list={list} />
        )}
      </section>
      {silent.length > 0 && (
        <section aria-labelledby="h-silent">
          <h3 id="h-silent" class="section-title">
            Sem sinal
          </h3>
          <VehicleRows net={net} list={silent} />
        </section>
      )}
    </>
  );
}

function VehicleRows({ net, list }: { net: Network; list: VehicleView[] }) {
  return (
    <ul class="list">
      {list.map((v) => {
        const probable = isInferred(v);
        const state = displayStateOf(v);
        // A direction is claimed only where the engine places the bus on its trajeto.
        const sentido = state === 'on-route' || state === 'stale' ? vehicleSentido(net, v) : null;
        return (
          <li key={v.fix.id}>
            <RouteLink
              to={{ view: 'vehicle', vehicleId: v.fix.id }}
              class={`row${v.stale ? ' is-stale' : ''}`}
            >
              <span class="row-main">
                <span>
                  <Fleet prefixo={v.fix.prefixo} />
                  {probable && (
                    <>
                      {' '}
                      <span class="tag-probable">linha provável</span>
                    </>
                  )}
                </span>
                <span class="muted small meta-prose">
                  {sentido && <DirTag sentido={sentido} />}
                  <span class="num">{positionShort(net, v)}</span>
                </span>
              </span>
              <Passengers p={v.fix.passengers} />
            </RouteLink>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Next live arrival per stop of trajeto `t`. Only stops at or beyond the rearmost bus on this
 * trajeto can have one, so the engine is asked about those only (none when no bus is on it).
 */
export function trajetoArrivals(
  eng: { arrivals(stopId: string, nowMs: number): Arrival[] },
  t: Trajeto,
  views: VehicleView[],
  now: number,
): Map<string, Arrival> {
  const out = new Map<string, Arrival>();
  let rear = Infinity;
  for (const v of views)
    if (v.match?.trajetoId === t.id && v.match.distM < rear) rear = v.match.distM;
  if (rear === Infinity) return out;
  for (const ts of t.stops) {
    if (ts.distM + BEHIND_TOL_M < rear || out.has(ts.stopId)) continue;
    const list = eng.arrivals(ts.stopId, now);
    for (const a of list) {
      if (a.trajetoId === t.id) {
        out.set(ts.stopId, a);
        break;
      }
    }
  }
  return out;
}

function StopList({
  net,
  t,
  views,
  now,
}: {
  net: Network;
  t: Trajeto;
  views: VehicleView[];
  now: number;
}) {
  const eng = getEngine();
  if (import.meta.env.DEV) performance.mark('parada:line-arrivals:start');
  const next = eng ? trajetoArrivals(eng, t, views, now) : new Map<string, Arrival>();
  if (import.meta.env.DEV)
    performance.measure('parada:line-arrivals', 'parada:line-arrivals:start');
  const viewById = new Map(views.map((v) => [v.fix.id, v]));
  const busOf = (a: Arrival) => viewById.get(a.vehicleId) ?? eng?.view(a.vehicleId, now);
  const sch = schedules.value;
  const today = localNow.value;
  const noLive = next.size === 0;
  const departures = noLive && sch ? nextPlanned(sch, t, 0, today.date, today.secOfDay, 4) : [];
  // After the day's last departure: the first one of the next day that has any (a line may not
  // run on Sundays), within a week.
  let later: { days: number; date: string; secOfDay: number } | undefined;
  for (let d = 1; noLive && sch && departures.length === 0 && !later && d <= 7; d++) {
    const date = addDaysYmd(today.date, d);
    const first = nextPlanned(sch, t, 0, date, 0, 1)[0];
    if (first) later = { days: d, date, secOfDay: first.secOfDay };
  }
  const laterHoliday = later ? holidayOf(later.date) : null;
  const firstStop = firstStopName(net, t);
  const offPath = offPathStops(net);
  const anyOff = t.stops.some((x, i) => i > 0 && offPath.has(x));

  return (
    <>
      {noLive && fleetLoaded.value && (
        <section aria-labelledby="h-plan">
          <h3 id="h-plan" class="section-title">
            Próximas partidas <span class="tag-planned">programadas</span>
          </h3>
          {!sch ? (
            <p class="hint">
              {schedulesError.value
                ? 'Não foi possível carregar os horários. Verifique a internet.'
                : 'Carregando horários…'}
            </p>
          ) : departures.length === 0 ? (
            <p class="hint">
              {later?.days === 1 ? (
                <>
                  Sem mais partidas hoje. A primeira de amanhã sai de{' '}
                  <span translate={false}>{firstStop}</span> às{' '}
                  <span class="planned-after">{formatClock(later.secOfDay)}</span>.
                  {laterHoliday && ` ${holidayText(laterHoliday, 'amanhã')}`}
                </>
              ) : later ? (
                <>
                  Sem partidas hoje nem amanhã. A próxima sai de{' '}
                  <span translate={false}>{firstStop}</span> {weekdayOf(later.date)} às{' '}
                  <span class="planned-after">{formatClock(later.secOfDay)}</span>.
                  {laterHoliday && ` ${holidayText(laterHoliday, 'nesse dia')}`}
                </>
              ) : (
                'Sem partidas programadas nos próximos 7 dias'
              )}
            </p>
          ) : (
            <>
              <p class="hint">
                Nenhum ônibus localizado a caminho agora. Horários da tabela, saindo de{' '}
                <span translate={false}>{firstStop}</span>:
              </p>
              <ul class="planned-list">
                {departures.map((d) => (
                  <li key={d.secOfDay}>
                    <Planned secOfDay={d.secOfDay} compact />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <section aria-labelledby="h-stops">
        <h3 id="h-stops" class="section-title">
          Pontos <span class="count">{t.stops.length}</span>
        </h3>
        {t.stops.length > 0 && sch && (
          <p class="hint small">
            Horários com hora marcada são da tabela: exatos só no primeiro ponto, estimados pela
            distância nos outros.
            {anyOff && ' Sem horário onde a MTU cadastrou o ponto fora do trajeto.'}
          </p>
        )}
        {t.stops.length === 0 ? (
          <p class="hint">Este trajeto não tem pontos cadastrados</p>
        ) : (
          <ol class={`list timeline ${dirClass(t.sentido)}`}>
            {t.stops.map((ts, i) => {
              const s = net.stopById.get(ts.stopId);
              if (!s) return null;
              const a = next.get(s.id);
              const plan =
                !a && sch
                  ? plannedAtStop(net, sch, t, ts, today.date, today.secOfDay, 1)[0]
                  : undefined;
              return (
                <li key={`${ts.stopId}-${i}`}>
                  <RouteLink to={{ view: 'stop', stopId: s.id }} class="row">
                    <span class="tl-dot" aria-hidden="true" />
                    <span class="row-main">
                      <span translate={false}>{s.nome}</span>
                      {a && isInferred(busOf(a)) && (
                        <span class="muted small">
                          <span class="tag-probable">linha provável</span>
                        </span>
                      )}
                    </span>
                    {a ? (
                      <Eta sec={a.etaSec} trust={predictionTrust(a.confidence, busOf(a))} />
                    ) : plan ? (
                      <Planned secOfDay={plan.secOfDay} compact />
                    ) : (
                      <span class="muted small">
                        <span aria-hidden="true">—</span>
                        <span class="sr-only">sem horário</span>
                      </span>
                    )}
                  </RouteLink>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </>
  );
}
