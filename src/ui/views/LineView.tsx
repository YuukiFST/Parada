import '../styles/line.css';
import { useEffect } from 'preact/hooks';
import type { Arrival, Network, Trajeto, VehicleView } from '../../core/types';
import {
  offlineNow,
  clock,
  ensureSchedules,
  favorites,
  feedStale,
  fleetLoaded,
  getEngine,
  localNow,
  network,
  schedules,
  toggleFavLine,
} from '../../state/app';
import { formatBusCount, formatTripMin } from '../../state/format';
import { activeTrajetoId, lineName } from '../../state/lines';
import { navigate } from '../../state/router';
import { dayTypeOfYmd, nextPlanned } from '../../state/schedule';
import { addDaysYmd, formatClock } from '../../state/time';
import {
  displayStateOf,
  inOtherDirection,
  isInferred,
  onLine,
  predictionTrust,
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
import { IconBus } from '../icons';

const DIR_WORD = { ida: 'Ida', volta: 'Volta', unico: 'Circular' } as const;

/** Live data is arriving and current: the only state allowed to read as live (the green dot). */
const liveNow = (): boolean => fleetLoaded.value && !offlineNow() && !feedStale.value;

/**
 * "6 ônibus em operação". The count keeps buses with no signal (listed last as "sem sinal"), so it
 * never says "ao vivo"; offline or with a stale feed it says how old the count is.
 */
function liveText(n: number): string {
  if (!fleetLoaded.value) return offlineNow() ? 'sem posições ao vivo' : 'buscando ônibus…';
  if (offlineNow()) return `${formatBusCount(n)} na última atualização`;
  if (feedStale.value) return `${formatBusCount(n)}, posições atrasadas`;
  return n === 0 ? 'nenhum ônibus em operação' : `${formatBusCount(n)} em operação`;
}

/** Tolerance behind a bus within which a stop still counts as "ahead" (matches the engine's). */
const BEHIND_TOL_M = 30;

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });
/** "segunda-feira" for a YYYYMMDD date. */
const weekdayOf = (ymd: string): string =>
  WEEKDAY.format(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));

export function LineView({ lineId, trajetoId }: { lineId: string; trajetoId: string | undefined }) {
  const net = network.value!;
  const line = net.lineById.get(lineId);
  useEffect(ensureSchedules, []);
  if (!line) {
    return (
      <>
        <ViewHeader title="Linha não encontrada" />
        <Empty>Esta linha não existe ou saiu de operação. Procure pelo número na busca.</Empty>
      </>
    );
  }
  const tId = activeTrajetoId(net, lineId, trajetoId);
  const trajetos = line.trajetoIds.map((id) => net.trajetoById.get(id)).filter((t) => !!t);
  const t = trajetos.find((x) => x.id === tId);
  const isFav = favorites.value.lines.includes(line.id);

  // One pass over the fleet per tick, shared by the vehicle list and the stop list.
  const now = clock.value;
  const eng = getEngine();
  // Display filter only: the engine tracks the whole fleet. Includes buses on an inferred line.
  const views = eng ? eng.views(now).filter((v) => onLine(net, v, lineId)) : [];
  // Direction from the engine's trajeto, never the feed's label (see vehicleTrajetoId).
  const onTrajeto = (id: string) => views.filter((v) => vehicleTrajetoId(v) === id).length;
  const tripMin = t
    ? net.tripMinByTrajeto?.get(t.id)?.[dayTypeOfYmd(localNow.value.date)]
    : undefined;
  const facts = [
    liveText(views.length),
    tripMin ? formatTripMin(tripMin) : null,
    trajetos.length === 1 && t ? `para ${t.headsign}` : null,
  ].filter((x) => x !== null);

  return (
    <>
      <ViewHeader
        badge={<LineBadge numero={line.numero} big sentido={t?.sentido} />}
        title={lineName(line)}
        translateTitle={false}
        subtitle={
          <span class="facts-line num">
            {liveNow() && views.length > 0 && <span class="live-dot" aria-hidden="true" />}
            {facts.map((f, i) => (
              <span key={i}>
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
          <FavButton
            on={isFav}
            onToggle={() => toggleFavLine(line.id)}
            what={`a linha ${line.numero}`}
          />
        }
      />
      {trajetos.length > 1 && (
        <div class="segmented" role="group" aria-label="Sentido">
          {trajetos.map((x) => {
            const n = onTrajeto(x.id);
            return (
              <button
                key={x.id}
                type="button"
                class={`dir-opt ${dirClass(x.sentido)}`}
                aria-pressed={x.id === tId}
                onClick={() =>
                  navigate({ view: 'line', lineId, trajetoId: x.id }, { replace: true })
                }
              >
                <span class="seg-top">
                  <span class="seg-kicker">
                    <DirIcon sentido={x.sentido} size={16} />
                    {DIR_WORD[x.sentido]}
                  </span>
                  {fleetLoaded.value && (
                    <span class="seg-count num">
                      <IconBus size={14} />
                      {n}
                      <span class="sr-only"> ônibus em operação neste sentido</span>
                    </span>
                  )}
                </span>
                <span class="seg-main">
                  para <span translate={false}>{x.headsign}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      <LineVehicles net={net} views={views.filter((v) => !inOtherDirection(net, v, t?.sentido))} />
      {t ? (
        <StopList net={net} t={t} views={views} now={now} />
      ) : (
        <Empty>Esta linha não tem trajeto cadastrado</Empty>
      )}
    </>
  );
}

function LineVehicles({ net, views }: { net: Network; views: VehicleView[] }) {
  const list = [...views].sort(
    (a, b) => Number(a.stale) - Number(b.stale) || a.fix.prefixo.localeCompare(b.fix.prefixo),
  );
  return (
    <section aria-labelledby="h-veh">
      <h3 id="h-veh" class="section-title">
        Em operação
      </h3>
      {!fleetLoaded.value ? (
        <p class="hint">
          {offlineNow()
            ? 'Sem conexão: as posições ao vivo voltam com a internet'
            : 'Buscando ônibus…'}
        </p>
      ) : list.length === 0 ? (
        <p class="hint">Nenhum ônibus desta linha transmitindo agora</p>
      ) : (
        <ul class="list">
          {list.map((v) => {
            const probable = isInferred(v);
            const state = displayStateOf(v);
            // A direction is claimed only where the engine places the bus on its trajeto.
            const sentido =
              state === 'on-route' || state === 'stale' ? vehicleSentido(net, v) : null;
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
      )}
    </section>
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
  const firstStop = net.stopById.get(t.stops[0]?.stopId ?? '')?.nome ?? 'início da linha';

  return (
    <>
      {noLive && fleetLoaded.value && (
        <section aria-labelledby="h-plan">
          <h3 id="h-plan" class="section-title">
            Próximas partidas <span class="tag-planned">programadas</span>
          </h3>
          {!sch ? (
            <p class="hint">Carregando horários…</p>
          ) : departures.length === 0 ? (
            <p class="hint">
              {later?.days === 1 ? (
                <>
                  Sem mais partidas hoje. A primeira de amanhã sai de{' '}
                  <span translate={false}>{firstStop}</span> às{' '}
                  <span class="planned-after">{formatClock(later.secOfDay)}</span>.
                </>
              ) : later ? (
                <>
                  Sem partidas hoje nem amanhã. A próxima sai de{' '}
                  <span translate={false}>{firstStop}</span> {weekdayOf(later.date)} às{' '}
                  <span class="planned-after">{formatClock(later.secOfDay)}</span>.
                </>
              ) : (
                'Sem partidas programadas nos próximos 7 dias'
              )}
            </p>
          ) : (
            <>
              <p class="hint">
                Nenhum ônibus a caminho agora. Horários da tabela, saindo de{' '}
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
                  ? nextPlanned(sch, t, ts.distM, today.date, today.secOfDay, 1)[0]
                  : undefined;
              return (
                <li key={`${ts.stopId}-${i}`}>
                  <RouteLink to={{ view: 'stop', stopId: s.id }} class="row">
                    <span class="tl-dot" aria-hidden="true" />
                    <span class="row-main" translate={false}>
                      {s.nome}
                    </span>
                    {a ? (
                      <Eta
                        sec={a.etaSec}
                        trust={predictionTrust(
                          a.confidence,
                          viewById.get(a.vehicleId) ?? eng?.view(a.vehicleId, now),
                        )}
                      />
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
