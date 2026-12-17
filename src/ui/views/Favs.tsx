/**
 * Favoritos tab (track 1F; docs/design/r4/LACUNAS-PONTOOS.md, #26 and 3.b): favourite lines (with
 * their live count, since they are already polled), "Seu ponto", then the favourite stops. Every
 * row is one tap from its view; removing a favourite here offers undo. What was opened recently
 * lives where it is searched for: "Recentes" in Linhas, "Consultados" in Pontos.
 */
import '../styles/settings.css';
import { useEffect, useState } from 'preact/hooks';
import { holidayOf } from '../../data/holidays';
import type { Line } from '../../core/types';
import {
  clock,
  ensureSchedules,
  favorites,
  feedStale,
  fleetLoaded,
  getEngine,
  network,
  offlineNow,
  online,
  liveUnavailable,
  localNow,
  schedules,
  toggleFavLine,
  toggleFavStop,
  trackedCount,
} from '../../state/app';
import { duplicatedNumbers, lineDirections, lineName } from '../../state/lines';
import { openLine } from '../../state/recents';
import { countLine, countTexts } from '../../state/vehicles';
import { passesFrom } from '../../state/schedule';
import { addDaysYmd, formatClock } from '../../state/time';
import { groupArrivals } from '../../state/stopArrivals';
import { nearestStops, userPos } from '../../state/location';
import type { Network, Stop, Trajeto } from '../../core/types';
import { Eta, FavButton, LineBadge, Loading, Planned, RouteLink, ViewHeader } from '../common';
import { StopRow } from '../StopRow';

/** The line view's count and words for the whole line; never a green dot offline or with a late feed. */
function LiveMeta({ lineId }: { lineId: string }) {
  void trackedCount.value; // re-read every second, and once the fleet arrives
  const net = network.value;
  const eng = getEngine();
  if (online.value && liveUnavailable.value) return <>posições indisponíveis</>;
  if (offlineNow()) return <>sem conexão</>;
  if (!net || !eng || !fleetLoaded.value) return <>buscando ônibus…</>;
  if (feedStale.value) return <>posições atrasadas</>;
  const c = countLine(net, eng.views(clock.peek()), lineId);
  const texts = countTexts(c);
  // Buses also run without reporting their line: none found is not none running.
  if (!texts.length) return <>nenhum ônibus localizado</>;
  return (
    <>
      {texts.map((text, i) => (
        <span key={text}>
          {i === 0 && c.running > 0 && <span class="live-dot" aria-hidden="true" />}
          {text}
        </span>
      ))}
    </>
  );
}

function FavLineRow({ line, onUnstar }: { line: Line; onUnstar: (id: string) => void }) {
  const net = network.value;
  // Same number, same name upstream (409, 706, A07): the directions tell them apart.
  const dirs = net && duplicatedNumbers(net).has(line.numero) ? lineDirections(net, line) : '';
  return (
    <li class="stop-row has-star">
      <RouteLink
        class="row"
        to={{ view: 'line', lineId: line.id }}
        aria-current={openLine.value === line.id ? 'true' : undefined}
      >
        <LineBadge numero={line.numero} />
        <span class="row-main">
          <span translate={false}>{lineName(line)}</span>
          <span class="meta muted small">
            {dirs && <span translate={false}>{dirs}</span>}
            <LiveMeta lineId={line.id} />
          </span>
        </span>
        <span class="row-end stop-row-end">
          <span class="stop-row-star-space" aria-hidden="true" />
        </span>
      </RouteLink>
      <FavButton
        on
        what={`a linha ${line.numero}`}
        onToggle={() => {
          toggleFavLine(line.id);
          onUnstar(line.id);
        }}
      />
    </li>
  );
}

/** Stops from the bus to this stop along the trajeto, this one included: "a 3 pontos". */
function stopsAway(t: Trajeto | undefined, stopId: string, distM: number): number | null {
  const at = t?.stops.find((x) => x.stopId === stopId);
  if (!t || !at) return null;
  const n = t.stops.filter((x) => x.distM > at.distM - distM && x.distM <= at.distM).length;
  return n > 0 ? n : null;
}

/** The favourite stop nearest to the rider (the first one without a position). */
function yourStop(net: Network, ids: string[]): Stop | undefined {
  const stops = ids.map((id) => net.stopById.get(id)).filter((s) => !!s);
  const pos = userPos.value;
  if (!pos || stops.length < 2) return stops[0];
  return nearestStops(stops, pos.lat, pos.lng, 1, Infinity)[0]?.stop ?? stops[0];
}

/**
 * "Seu ponto": the nearest favourite stop with the favourite lines coming to it, the soonest on
 * top. Live buses keep `Eta`; an inferred line says "linha provável" (stopArrivals groups). A
 * favourite line with no reported bus on the way shows its next two timetable passes.
 */
function SeuPonto({ net, stop, favLines }: { net: Network; stop: Stop; favLines: string[] }) {
  void trackedCount.value;
  const groups = groupArrivals(net, stop, clock.value).filter((g) => favLines.includes(g.lineId));
  const quiet = stop.trajetoIds.flatMap((tid) => {
    const t = net.trajetoById.get(tid);
    const ts = t?.stops.find((x) => x.stopId === stop.id);
    const line = t && net.lineById.get(t.lineId);
    if (!t || !ts || !line || !favLines.includes(line.id)) return [];
    return groups.some((g) => !g.probable && g.trajetoId === tid) ? [] : [{ t, ts, line }];
  });
  const wanted = quiet.length > 0;
  useEffect(() => {
    if (wanted) ensureSchedules();
  }, [wanted]);
  const sch = schedules.value;
  const today = localNow.value;
  const planned = quiet
    .flatMap((q) => {
      if (!sch) return [];
      const [next, then] = passesFrom(net, sch, q.t, q.ts, today.date, today.secOfDay);
      return next ? [{ ...q, next, then }] : [];
    })
    .sort((a, b) => a.next.secOfDay - b.next.secOfDay);
  // Only a current feed can say there is no bus.
  const known = fleetLoaded.value && !offlineNow() && !feedStale.value;
  return (
    <section aria-labelledby="favs-seu-ponto">
      <h3 class="section-title" id="favs-seu-ponto">
        Seu ponto
      </h3>
      <ul class="list" aria-label="Seu ponto">
        <li>
          <RouteLink class="row" to={{ view: 'stop', stopId: stop.id }}>
            <span class="row-main">
              <span translate={false}>{stop.nome}</span>
              <span class="meta muted small">
                {groups.length ? 'suas linhas a caminho' : 'nenhuma linha favorita a caminho'}
              </span>
            </span>
          </RouteLink>
        </li>
        {groups.map((g) => {
          const b = g.buses[0]!;
          const away = stopsAway(net.trajetoById.get(g.trajetoId), stop.id, b.a.distM);
          return (
            <li key={g.key}>
              <RouteLink class="row arrival" to={{ view: 'vehicle', vehicleId: b.a.vehicleId }}>
                <LineBadge numero={g.numero} probable={g.probable} sentido={g.sentido} />
                <span class="row-main">
                  <span>
                    para <span translate={false}>{g.headsign}</span>
                  </span>
                  <span class="muted small meta">
                    {g.probable && <span class="tag-probable">linha provável</span>}
                    {away !== null && (
                      <span>
                        a {away} {away === 1 ? 'ponto' : 'pontos'}
                      </span>
                    )}
                  </span>
                </span>
                <Eta sec={b.a.etaSec} trust={b.trust} />
              </RouteLink>
            </li>
          );
        })}
        {planned.map(({ t, line, next, then }) => (
          <li key={t.id}>
            <RouteLink
              class="row arrival is-planned"
              to={{ view: 'line', lineId: line.id, trajetoId: t.id }}
            >
              <LineBadge numero={line.numero} sentido={t.sentido} />
              <span class="row-main">
                <span>
                  para <span translate={false}>{t.headsign}</span>
                </span>
                <span class="muted small meta">
                  {known && <span>sem ônibus ao vivo</span>}
                  {next.tomorrow && <span>amanhã</span>}
                  {then && (
                    <span>
                      depois {then.tomorrow && !next.tomorrow && 'amanhã '}
                      <span class="planned-after">
                        {holidayOf(then.tomorrow ? addDaysYmd(today.date, 1) : today.date) && '~'}
                        {formatClock(then.secOfDay)}
                      </span>
                    </span>
                  )}
                </span>
              </span>
              <Planned
                secOfDay={next.secOfDay}
                ymd={next.tomorrow ? addDaysYmd(today.date, 1) : today.date}
              />
            </RouteLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Removed = { kind: 'line' | 'stop'; id: string; name: string };

/** "Linha 604 removida dos favoritos. Desfazer": until the next removal or 10 s. */
function useUndo() {
  const [removed, setRemoved] = useState<Removed | null>(null);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 10_000);
    return () => clearTimeout(t);
  }, [removed]);
  return [removed, setRemoved] as const;
}

/** No favourite yet: how to add one, and the two fastest ways to a line or a stop. */
function EmptyFavs() {
  return (
    <div class="settings-empty">
      <p>Com uma linha favorita, o Parada já abre mostrando os ônibus dela no mapa.</p>
      <div class="settings-actions">
        <RouteLink class="btn btn-quiet settings-btn" to={{ view: 'lines' }}>
          Buscar uma linha
        </RouteLink>
        <RouteLink class="btn btn-quiet settings-btn" to={{ view: 'near' }}>
          Pontos perto de mim
        </RouteLink>
      </div>
    </div>
  );
}

export function FavsView() {
  const net = network.value;
  const fav = favorites.value;
  const [removed, setRemoved] = useUndo();
  if (!net)
    return (
      <>
        <ViewHeader title="Favoritos" back={false} />
        <Loading>Carregando favoritos…</Loading>
      </>
    );
  const lines = fav.lines.map((id) => net.lineById.get(id)).filter((l) => !!l);
  const stops = fav.stops.map((id) => net.stopById.get(id)).filter((s) => !!s);
  const none = !lines.length && !stops.length;
  const unstarLine = (id: string) =>
    setRemoved({ kind: 'line', id, name: `Linha ${net.lineById.get(id)?.numero ?? ''}` });
  const unstarStop = (id: string) =>
    setRemoved({ kind: 'stop', id, name: net.stopById.get(id)?.nome ?? 'Ponto' });
  return (
    <>
      <ViewHeader title="Favoritos" back={false} />
      {/* At rest the sheet shows the whole list when it is short, else ends here (src/ui/Panel.tsx). */}
      <p class="hint" data-peek-end data-peek-all>
        {lines.length
          ? 'No mapa: os ônibus das suas linhas favoritas.'
          : none
            ? 'Toque na estrela de uma linha ou de um ponto para guardá‑lo aqui.'
            : 'O mapa mostra os ônibus de uma linha ou ponto que você abrir.'}
      </p>
      <div role="status" class="settings-undo-slot">
        {removed && (
          <p class="notice settings-undo">
            <span translate={removed.kind === 'stop' ? false : undefined}>{removed.name}</span>
            <span>{removed.kind === 'line' ? ' removida' : ' removido'} dos favoritos.</span>
            <button
              type="button"
              class="link-btn settings-undo-btn"
              onClick={() => {
                if (removed.kind === 'line') toggleFavLine(removed.id);
                else toggleFavStop(removed.id);
                setRemoved(null);
              }}
            >
              Desfazer
            </button>
          </p>
        )}
      </div>
      {none && <EmptyFavs />}
      {lines.length > 0 && (
        <section aria-labelledby="favs-linhas">
          <h3 class="section-title" id="favs-linhas">
            Linhas <span class="count">{lines.length}</span>
          </h3>
          <ul class="list" aria-label="Linhas favoritas">
            {lines.map((l) => (
              <FavLineRow key={l.id} line={l} onUnstar={unstarLine} />
            ))}
          </ul>
        </section>
      )}
      {stops.length > 0 && (
        <SeuPonto net={net} stop={yourStop(net, fav.stops)!} favLines={fav.lines} />
      )}
      {stops.length > 0 && (
        <section aria-labelledby="favs-pontos">
          <h3 class="section-title" id="favs-pontos">
            Pontos <span class="count">{stops.length}</span>
          </h3>
          <ul class="list" aria-label="Pontos favoritos">
            {stops.map((s) => (
              <StopRow key={s.id} stop={s} onUnstar={unstarStop} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
