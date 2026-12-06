import '../styles/stop.css';
import { useEffect, useState } from 'preact/hooks';
import type { Line, Network, Stop, Trajeto } from '../../core/types';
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
  toggleFavStop,
} from '../../state/app';
import { duplicatedNumbers, lineDirections, lineName } from '../../state/lines';
import { nextPlanned, type PlannedTime } from '../../state/schedule';
import { addDaysYmd, formatClock } from '../../state/time';
import {
  ConfidenceBars,
  DirTag,
  Empty,
  Eta,
  FavButton,
  Fleet,
  LineBadge,
  Passengers,
  Planned,
  ViewHeader,
  etaLabel,
  RouteLink,
} from '../common';
import { isInferred, predictionTrust } from '../../state/vehicles';
import type { Endpoint } from '../../state/url';
import { Trip } from '../TripSlot';

const collator = new Intl.Collator('pt-BR', { numeric: true });

/** Rows shown before "Mostrar mais": enough for a glance, short enough for a slow phone. */
const LIVE_CAP = 20;
const PLANNED_CAP = 12;

/** Upstream gives 102 stops no name beyond "Ponto <id>"; don't repeat the id in the subtitle then. */
const isBareName = (s: Stop) => /^Ponto\s+\S+$/i.test(s.nome.trim());

export function StopView({ stopId, to }: { stopId: string; to?: Endpoint | undefined }) {
  const net = network.value!;
  const stop = net.stopById.get(stopId);
  useEffect(ensureSchedules, []);
  if (!stop) {
    return (
      <>
        <ViewHeader title="Ponto não encontrado" />
        <Empty>Este ponto não existe mais. Procure pelo nome na busca.</Empty>
      </>
    );
  }
  const lines = new Map<string, Line>();
  for (const tid of stop.trajetoIds) {
    const t = net.trajetoById.get(tid);
    const l = t && net.lineById.get(t.lineId);
    if (l) lines.set(l.id, l);
  }
  const sorted = [...lines.values()].sort((a, b) => collator.compare(a.numero, b.numero));
  const isFav = favorites.value.stops.includes(stop.id);
  return (
    <>
      <ViewHeader
        title={stop.nome}
        translateTitle={false}
        subtitle={
          isBareName(stop) ? (
            'Ponto sem nome cadastrado'
          ) : (
            <>
              Ponto{' '}
              <span class="id" translate={false}>
                {stop.id}
              </span>
            </>
          )
        }
        actions={<FavButton on={isFav} onToggle={() => toggleFavStop(stop.id)} what="este ponto" />}
      />
      {to ? (
        <Trip>{(m) => <m.StopDest stopId={stop.id} to={to} />}</Trip>
      ) : (
        <RouteLink class="btn btn-quiet" to={{ view: 'trip', to: { kind: 'ponto', id: stop.id } }}>
          Como chegar aqui
        </RouteLink>
      )}
      <Arrivals net={net} stop={stop} />
      {sorted.length > 0 && (
        <section aria-labelledby="h-lines">
          <h3 id="h-lines" class="section-title">
            Linhas que passam aqui
          </h3>
          <div class="chips">
            {sorted.map((l) => {
              // Same number, same name upstream (409, 706, A07): the plate keeps the number and a
              // second line names the first destination, so the plate never outgrows the row.
              const dup = duplicatedNumbers(net).has(l.numero);
              const dest = dup ? (lineDirections(net, l).split(' ⇄ ')[0] ?? '') : '';
              return (
                <RouteLink to={{ view: 'line', lineId: l.id }} key={l.id} class="chip">
                  <LineBadge numero={l.numero} />
                  {dest && (
                    <span class="chip-sub" translate={false}>
                      {dest}
                    </span>
                  )}
                  <span class="sr-only">
                    , {lineName(l)}
                    {dup ? ` (${lineDirections(net, l)})` : ''}
                  </span>
                </RouteLink>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

interface PlannedRow {
  t: Trajeto;
  line: Line;
  next: PlannedTime[];
}

/** "Mostrar mais 8 linhas": the cut is stated and the rest is one tap away. */
function MoreButton({
  hidden,
  noun,
  onShow,
}: {
  hidden: number;
  noun: string;
  onShow: () => void;
}) {
  return (
    <button type="button" class="link-btn more-btn" onClick={onShow}>
      Mostrar mais {hidden} {noun}
    </button>
  );
}

function Arrivals({ net, stop }: { net: Network; stop: Stop }) {
  const [allLive, setAllLive] = useState(false);
  const [allPlanned, setAllPlanned] = useState(false);
  const now = clock.value;
  const eng = getEngine();
  // Only buses on a known line of the network, reported or inferred by the engine (buses with
  // neither have no trajeto to predict on).
  const all = eng ? eng.arrivals(stop.id, now).filter((a) => net.lineById.has(a.lineId)) : [];
  const list = allLive ? all : all.slice(0, LIVE_CAP);
  const offline = offlineNow();
  const liveTrajetos = new Set(all.map((a) => a.trajetoId));

  // Timetable for every trajeto serving this stop without a live bus approaching.
  const sch = schedules.value;
  const today = localNow.value;
  const planned: PlannedRow[] = [];
  let tomorrow: { secOfDay: number; line: Line } | null = null;
  if (sch) {
    for (const tid of stop.trajetoIds) {
      if (liveTrajetos.has(tid)) continue;
      const t = net.trajetoById.get(tid);
      const line = t && net.lineById.get(t.lineId);
      const ts = t?.stops.find((x) => x.stopId === stop.id);
      if (!t || !line || !ts) continue;
      const next = nextPlanned(sch, t, ts.distM, today.date, today.secOfDay, 2);
      if (next.length) planned.push({ t, line, next });
    }
    planned.sort((a, b) => a.next[0]!.secOfDay - b.next[0]!.secOfDay);
    // After the day's last departure: the first planned pass of the next day.
    if (!planned.length && !all.length) {
      for (const tid of stop.trajetoIds) {
        const t = net.trajetoById.get(tid);
        const line = t && net.lineById.get(t.lineId);
        const ts = t?.stops.find((x) => x.stopId === stop.id);
        if (!t || !line || !ts) continue;
        const first = nextPlanned(sch, t, ts.distM, addDaysYmd(today.date, 1), 0, 1)[0];
        if (first && (!tomorrow || first.secOfDay < tomorrow.secOfDay))
          tomorrow = { secOfDay: first.secOfDay, line };
      }
    }
  }
  const shownPlanned = allPlanned ? planned : planned.slice(0, PLANNED_CAP);

  // The section says "ao vivo" only over live rows from a current feed.
  const liveTag =
    all.length === 0 ? null : offline ? (
      <span class="tag-offline">sem conexão</span>
    ) : feedStale.value ? (
      <span class="tag-stale">dados atrasados</span>
    ) : (
      <span class="tag-live">ao vivo</span>
    );

  return (
    <>
      <section aria-labelledby="h-arr">
        <h3 id="h-arr" class="section-title">
          Próximos ônibus {liveTag}
        </h3>
        {!fleetLoaded.value || (offline && all.length === 0) ? (
          <p class="hint">
            {offline
              ? planned.length
                ? 'Sem conexão: as previsões ao vivo voltam com a internet. Os horários programados continuam abaixo.'
                : 'Sem conexão: as previsões ao vivo voltam com a internet'
              : 'Buscando ônibus…'}
          </p>
        ) : all.length === 0 ? (
          <p class="hint">Nenhum ônibus a caminho deste ponto agora</p>
        ) : (
          <>
            <ul class="list">
              {list.map((a) => {
                const view = eng?.view(a.vehicleId, now);
                const trust = predictionTrust(a.confidence, view);
                const probable = isInferred(view);
                const sentido = net.trajetoById.get(a.trajetoId)?.sentido;
                return (
                  <li key={`${a.vehicleId}-${a.trajetoId}`}>
                    <RouteLink
                      to={{ view: 'vehicle', vehicleId: a.vehicleId }}
                      class="row arrival"
                      aria-label={`${probable ? 'Linha provável' : 'Linha'} ${a.lineNumber} para ${a.headsign}, carro ${a.prefixo}, ${etaLabel(a.etaSec, trust)}. Seguir no mapa.`}
                    >
                      <LineBadge numero={a.lineNumber} probable={probable} sentido={sentido} />
                      <span class="row-main">
                        <span translate={false}>{a.headsign}</span>
                        <span class="muted small meta">
                          <DirTag sentido={sentido} />
                          {/* The bars rate this bus's prediction: they wrap with it, never alone. */}
                          <span class="meta-group">
                            <Fleet prefixo={a.prefixo} />
                            <ConfidenceBars c={trust.level} />
                          </span>
                          {trust.reason === 'old' && <span>posição antiga</span>}
                          {probable && <span class="tag-probable">linha provável</span>}
                          <Passengers p={a.passengers} />
                        </span>
                      </span>
                      <Eta sec={a.etaSec} trust={trust} />
                    </RouteLink>
                  </li>
                );
              })}
            </ul>
            {all.length > list.length && (
              <MoreButton
                hidden={all.length - list.length}
                noun="ônibus"
                onShow={() => setAllLive(true)}
              />
            )}
          </>
        )}
      </section>
      {planned.length > 0 && (
        <section aria-labelledby="h-plan">
          <h3 id="h-plan" class="section-title">
            {all.length ? 'Outras linhas' : 'Próximas passagens'}{' '}
            <span class="tag-planned">programadas</span>
          </h3>
          <ul class="list">
            {shownPlanned.map((p) => {
              const first = formatClock(p.next[0]!.secOfDay);
              const then = p.next[1] ? formatClock(p.next[1].secOfDay) : null;
              return (
                <li key={p.t.id}>
                  <RouteLink
                    to={{ view: 'line', lineId: p.line.id, trajetoId: p.t.id }}
                    class="row arrival is-planned"
                    aria-label={`Linha ${p.line.numero} para ${p.t.headsign}, programado para ${first}${then ? `, depois ${then}` : ''}. Abrir linha.`}
                  >
                    <LineBadge numero={p.line.numero} sentido={p.t.sentido} />
                    <span class="row-main">
                      <span translate={false}>{p.t.headsign}</span>
                      <span class="muted small meta">
                        <DirTag sentido={p.t.sentido} />
                        {then && (
                          <span>
                            depois <span class="planned-after">{then}</span>
                          </span>
                        )}
                      </span>
                    </span>
                    <Planned secOfDay={p.next[0]!.secOfDay} compact />
                  </RouteLink>
                </li>
              );
            })}
          </ul>
          {planned.length > shownPlanned.length && (
            <MoreButton
              hidden={planned.length - shownPlanned.length}
              noun={planned.length - shownPlanned.length === 1 ? 'linha' : 'linhas'}
              onShow={() => setAllPlanned(true)}
            />
          )}
        </section>
      )}
      {sch && fleetLoaded.value && !all.length && !planned.length && (
        <p class="hint">
          {tomorrow ? (
            <>
              Fim dos horários programados por hoje. O primeiro de amanhã é da linha{' '}
              <span translate={false}>{tomorrow.line.numero}</span>, às{' '}
              <span class="planned-after">{formatClock(tomorrow.secOfDay)}</span> (estimado pela
              tabela).
            </>
          ) : (
            'Sem horários programados para este ponto hoje'
          )}
        </p>
      )}
      {sch === null && fleetLoaded.value && all.length === 0 && (
        <p class="hint small">Carregando horários…</p>
      )}
    </>
  );
}
