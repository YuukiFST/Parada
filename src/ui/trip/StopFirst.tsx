/** Perto and the stop view with a destination (docs/DESIGN-COMO-CHEGAR.md, section 5). */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Network, Stop } from '../../core/types';
import { planIndexFor, stopsServing, type ServingOption } from '../../plan';
import {
  clock,
  ensureSchedules,
  getEngine,
  localNow,
  network,
  offlineNow,
  schedules,
} from '../../state/app';
import { NBSP } from '../../state/format';
import { etaBounds } from '../../state/etaRange';
import { nearestStops, userPos } from '../../state/location';
import { plannedAtStop } from '../../state/schedule';
import { formatClock } from '../../state/time';
import { tripLines } from '../../state/trip';
import { RAISED_WALK_M, type Endpoint } from '../../state/url';
import { isInferred, predictionTrust } from '../../state/vehicles';
import { holidayOf } from '../../data/holidays';
import { Empty, Eta, LineBadge, Planned, RouteLink, etaLabel } from '../common';
import { DEFAULT_WALK_M, nowMs, paceNow, useEndpoint } from './planner';
import { DestinationBar, metres, nameOf, rideEstimateS, tripTo } from './shared';

/** Stops listed under "Pontos que levam até lá". */
const SERVING_MAX = 8;

interface DirectRow {
  stop: Stop;
  walkM: number;
  options: ServingOption[];
}

/** Direct lines from stops near `near` to `to`, nearest stop first. */
function useServing(
  near: { lat: number; lng: number } | null,
  to: { lat: number; lng: number } | null,
  walkM: number,
  onlyStop?: string,
): DirectRow[] | null {
  const net = network.value;
  const sch = schedules.value;
  const key = near && to ? `${near.lat},${near.lng}|${to.lat},${to.lng}|${walkM}|${!!sch}` : '';
  return useMemo(() => {
    if (!net || !near || !to) return null;
    const at = nowMs();
    const res = stopsServing(planIndexFor(net), {
      near,
      to,
      departAtMs: at,
      maxWalkM: walkM,
      maxTransfers: 0,
      pace: paceNow(net, sch, at),
      schedules: sch,
    });
    const out: DirectRow[] = [];
    for (const s of res.stops) {
      if (onlyStop && s.stopId !== onlyStop) continue;
      const stop = net.stopById.get(s.stopId);
      const options = s.options.filter((o) => !o.needsTransfer);
      if (stop && options.length) out.push({ stop, walkM: s.walkM, options });
    }
    out.sort((a, b) => a.walkM - b.walkM);
    return out.slice(0, SERVING_MAX);
    // Deps: the key says when to recompute
  }, [key, net]);
}

/** Stops from `board` to `alight` along the trajeto (alight included). */
function stopsBetween(net: Network, trajetoId: string, board: string, alight: string): number {
  const t = net.trajetoById.get(trajetoId);
  if (!t) return 0;
  const a = t.stops.findIndex((s) => s.stopId === board);
  const b = t.stops.findIndex((s, i) => i > a && s.stopId === alight);
  return a >= 0 && b > a ? b - a : 0;
}

/** One line row: plate, "para <headsign>", "Desça em <ponto> · n pontos", next departure. */
function LineOption({
  o,
  stop,
  walkS,
  to,
  from,
  withRide,
}: {
  o: ServingOption;
  stop: Stop;
  walkS: number;
  to: Endpoint;
  from: Endpoint | null;
  withRide?: boolean;
}) {
  const net = network.value!;
  const now = clock.value;
  const eng = getEngine();
  const t = net.trajetoById.get(o.trajetoId);
  const alight = net.stopById.get(o.alightStopId);
  const n = stopsBetween(net, o.trajetoId, stop.id, o.alightStopId);
  const ts = t?.stops.find((s) => s.stopId === stop.id);
  const ta = t?.stops.find((s, i) => s.stopId === o.alightStopId && i > 0);
  // Next departure: a live bus the rider can catch (never one whose line was inferred) even if it
  // comes at the early end of its range, else the timetable. No live bus offline.
  const leadS = walkS > 0 ? walkS + 60 : 0;
  const live = offlineNow()
    ? undefined
    : eng?.arrivals(stop.id, now).find((a) => {
        const v = eng.view(a.vehicleId, now);
        if (a.trajetoId !== o.trajetoId || isInferred(v)) return false;
        return etaBounds(a.etaSec, predictionTrust(a.confidence, v).level).loS >= leadS;
      });
  const sch = schedules.value;
  const today = localNow.value;
  const planned =
    !live && sch && t && ts
      ? plannedAtStop(net, sch, t, ts, today.date, today.secOfDay + leadS, 1)[0]
      : undefined;
  const trust = live ? predictionTrust(live.confidence, eng?.view(live.vehicleId, now)) : null;
  const rideS = withRide && t && ts && ta ? rideEstimateS(net, t.id, ts.distM, ta.distM, now) : 0;
  const when =
    live && trust
      ? etaLabel(live.etaSec, trust)
      : planned
        ? `programado para ${holidayOf(today.date) ? 'cerca de ' : ''}${formatClock(planned.secOfDay)}`
        : '';
  const label =
    `Linha ${o.lineNumber} para ${o.headsign}${when ? `, ${when}` : ''}. ` +
    `Desça em ${alight?.nome ?? o.alightStopId}, depois de ${n} ${n === 1 ? 'ponto' : 'pontos'}. Ver o passo a passo.`;
  return (
    <li>
      <RouteLink
        class="row"
        to={tripTo(to, from, undefined, `${o.trajetoId}~${stop.id}~${o.alightStopId}`)}
        aria-label={label}
      >
        <LineBadge numero={o.lineNumber} sentido={o.sentido} />
        <span class="row-main">
          <span>
            para <span translate={false}>{o.headsign}</span>
          </span>
          <span class="muted small">
            Desça em <span translate={false}>{alight?.nome ?? o.alightStopId}</span> · {n}{' '}
            {n === 1 ? 'ponto' : 'pontos'}
            {rideS > 0 && ` · ~${Math.max(1, Math.round(rideS / 60))}${NBSP}min`}
          </span>
        </span>
        <span class="row-end">
          {live && trust ? (
            <Eta sec={live.etaSec} trust={trust} />
          ) : planned ? (
            <Planned secOfDay={planned.secOfDay} compact />
          ) : null}
        </span>
      </RouteLink>
    </li>
  );
}

/** Perto with a destination. `all` is today's list of nearby stops, shown on request. */
export function NearDest({ to, all }: { to: Endpoint; all: ComponentChildren }) {
  useEffect(ensureSchedules, []);
  const net = network.value!;
  const pos = userPos.value;
  const res = useEndpoint(to);
  const dest = res?.state === 'ok' ? res.at : null;
  const [walkM, setWalkM] = useState(DEFAULT_WALK_M);
  const [showAll, setShowAll] = useState(false);
  const rows = useServing(pos, dest, walkM);
  const linesKey = rows
    ? [...new Set(rows.flatMap((r) => r.options.map((o) => o.lineId)))].slice(0, 8).join(',')
    : '';
  useEffect(() => {
    tripLines.value = linesKey ? linesKey.split(',') : [];
    return () => (tripLines.value = []);
  }, [linesKey]);
  if (!pos) return <DestinationBar to={to} />;
  const near = nearestStops(net.stops, pos.lat, pos.lng);
  const others = rows ? near.filter((n) => !rows.some((r) => r.stop.id === n.stop.id)).length : 0;
  return (
    <>
      <DestinationBar to={to} />
      {!rows ? null : rows.length === 0 ? (
        <Empty
          action={
            <div class="actions">
              <RouteLink class="btn btn-quiet" to={tripTo(to)}>
                Ver opções com baldeação
              </RouteLink>
              {walkM < RAISED_WALK_M && (
                <button type="button" class="btn btn-quiet" onClick={() => setWalkM(RAISED_WALK_M)}>
                  Aceitar caminhar até 1,5{NBSP}km
                </button>
              )}
            </div>
          }
        >
          Nenhum ponto perto de você tem linha direta até lá.
        </Empty>
      ) : (
        <section aria-labelledby="h-serving">
          <h3 id="h-serving" class="section-title">
            Pontos que levam até lá
          </h3>
          {rows.map((r) => (
            <div key={r.stop.id} class="stop-group">
              <h3 class="stop-group-head">
                <RouteLink to={{ view: 'stop', stopId: r.stop.id, to }}>
                  {/* One text run: the link is inline-flex, which trims the space before "·". */}
                  <span>
                    <span translate={false}>{r.stop.nome}</span> · {metres(r.walkM)}
                  </span>
                </RouteLink>
              </h3>
              <ul class="list">
                {r.options.map((o) => (
                  <LineOption
                    key={o.trajetoId}
                    o={o}
                    stop={r.stop}
                    walkS={r.walkM / 1.2}
                    to={to}
                    from={null}
                  />
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
      {rows && others > 0 && !showAll && (
        <p class="hint">
          Outros {others} pontos perto de você não levam até lá direto.{' '}
          <button type="button" class="link-btn" onClick={() => setShowAll(true)}>
            Mostrar todos os pontos
          </button>
        </p>
      )}
      {showAll && all}
    </>
  );
}

/** The stop view's first section with a destination: does this stop take me there? */
export function StopDest({ stopId, to }: { stopId: string; to: Endpoint }) {
  useEffect(ensureSchedules, []);
  const net = network.value!;
  const stop = net.stopById.get(stopId)!;
  const res = useEndpoint(to);
  const dest = res?.state === 'ok' ? res.at : null;
  const rows = useServing(stop, dest, DEFAULT_WALK_M, stopId);
  const here: Endpoint = { kind: 'ponto', id: stopId };
  return (
    <>
      <DestinationBar to={to} />
      {rows &&
        (rows[0] ? (
          <section aria-labelledby="h-dest">
            <h3 id="h-dest" class="section-title">
              Para <span translate={false}>{nameOf(res)}</span>
            </h3>
            <ul class="list">
              {rows[0].options.map((o) => (
                <LineOption
                  key={o.trajetoId}
                  o={o}
                  stop={stop}
                  walkS={0}
                  to={to}
                  from={here}
                  withRide
                />
              ))}
            </ul>
          </section>
        ) : (
          <Empty
            action={
              <div class="actions">
                <RouteLink class="btn btn-quiet" to={tripTo(to, here)}>
                  Como chegar daqui
                </RouteLink>
                <RouteLink class="btn btn-quiet" to={tripTo(to)}>
                  Como chegar de onde estou
                </RouteLink>
              </div>
            }
          >
            Nenhuma linha deste ponto vai até lá sem baldeação.
          </Empty>
        ))}
    </>
  );
}
