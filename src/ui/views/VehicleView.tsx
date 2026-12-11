import '../styles/stop.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { haversineM } from '../../core/geo';
import type { Network, Trajeto, VehicleView as View } from '../../core/types';
import { COMPANIES } from '../../realtime/wire';
import {
  clock,
  clockOffsetMs,
  ensureSchedules,
  feedStale,
  following,
  getEngine,
  liveUnavailable,
  localNow,
  motion,
  network,
  offlineNow,
  online,
  passes,
  schedules,
} from '../../state/app';
import { NBSP, ageAgo, formatAge, formatDistance } from '../../state/format';
import { sheetSnap } from '../../state/layout';
import { goBack } from '../../state/router';
import { saverOn } from '../../state/saver';
import { lineName } from '../../state/lines';
import { headwayMin, nextPlanned } from '../../state/schedule';
import { formatClock, localTime } from '../../state/time';
import {
  OLD_FIX_SEC,
  directionCorrected,
  displayStateOf,
  predictionTrust,
  speedText,
  vehicleLine,
  vehicleSentido,
} from '../../state/vehicles';
import {
  ConfidenceBars,
  DirTag,
  Empty,
  Eta,
  Fleet,
  Loading,
  NoLineBadge,
  Passengers,
  Planned,
  ViewHeader,
  dirClass,
  etaLabel,
  positionNote,
  RouteLink,
} from '../common';
import { MapCard } from '../MapCard';
import { IconClose, IconLocate } from '../icons';
import { LineCard } from './shared/LineCard';

/** How long to wait for a vehicle from a shared link before saying it is not transmitting. */
const SEARCH_GRACE_MS = 20_000;

/** The last stop the bus was seen past on its trajeto, with its place along it. */
function lastStop(net: Network, t: Trajeto, distM: number) {
  let best: { nome: string; distM: number } | null = null;
  for (const s of t.stops) {
    if (s.distM > distM) break;
    const stop = net.stopById.get(s.stopId);
    if (stop) best = { nome: stop.nome, distM: s.distM };
  }
  return best;
}

/** The trajeto's stop closest to where the bus reported itself. */
function nearestStop(net: Network, t: Trajeto, lat: number, lng: number) {
  let best: { nome: string; m: number } | null = null;
  for (const s of t.stops) {
    const stop = net.stopById.get(s.stopId);
    if (!stop) continue;
    const m = haversineM(lat, lng, stop.lat, stop.lng);
    if (!best || m < best.m) best = { nome: stop.nome, m };
  }
  return best;
}

/** "14:37" (network time) for a device-clock instant. */
const hhmm = (ms: number): string => {
  const sec = localTime(ms + clockOffsetMs.value).secOfDay;
  return formatClock(sec - (sec % 60));
};

export function VehicleView({ vehicleId }: { vehicleId: string }) {
  const [openedAt] = useState(() => Date.now());
  useEffect(ensureSchedules, []);
  const now = clock.value;
  const eng = getEngine();
  const net = network.value!;
  const v = eng?.view(vehicleId, now) ?? null;

  if (!v) {
    // Worded by the cause: offline is the rider's connection, not the bus. The view re-renders
    // every second off `clock`, so it recovers by itself when the connection returns.
    const offline = offlineNow();
    const waiting = !offline && now - openedAt < SEARCH_GRACE_MS;
    return (
      <>
        <ViewHeader title="Ônibus" />
        {online.value && liveUnavailable.value ? (
          <Empty>
            As posições ao vivo estão indisponíveis agora. A posição deste ônibus volta a aparecer
            quando o serviço responder.
          </Empty>
        ) : offline ? (
          <Empty>Sem conexão: a posição deste ônibus aparece quando a internet voltar.</Empty>
        ) : waiting ? (
          <Loading>Procurando este ônibus…</Loading>
        ) : (
          <Empty>
            Este ônibus não está transmitindo a posição agora. Procure a linha na busca para ver
            outros ônibus.
          </Empty>
        )}
      </>
    );
  }
  return <Found net={net} v={v} now={now} />;
}

/** One figure that rises into place when its text changes (reduced motion: it just changes). */
function Swap({ text, children }: { text: string; children?: ComponentChildren }) {
  return (
    <span key={text} class="tick">
      {children ?? text}
    </span>
  );
}

function Found({ net, v, now }: { net: Network; v: View; now: number }) {
  const eng = getEngine();
  const state = displayStateOf(v);
  const t = v.match ? net.trajetoById.get(v.match.trajetoId) : undefined;
  const vl = vehicleLine(net, v);
  const probable = vl.kind === 'inferred';
  const line = vl.lineId ? net.lineById.get(vl.lineId) : undefined;
  // Direction from the engine's trajeto (never the feed's label), and only once it is confirmed:
  // not while uncertain, and not off route (the engine could not check the feed's label there).
  const sentido =
    vl.kind === 'none' || state === 'uncertain' || (state === 'off-route' && !v.inferredTrajetoId)
      ? null
      : vehicleSentido(net, v);
  const corrected = vl.kind === 'reported' && directionCorrected(net, v);
  const note = positionNote(net, v);
  const upcoming =
    t && v.match && eng
      ? t.stops
          .filter((s) => s.distM >= v.match!.distM)
          .slice(0, 8)
          .map((s) => ({
            stop: net.stopById.get(s.stopId),
            distM: s.distM,
            eta: eng.arrivals(s.stopId, now).find((a) => a.vehicleId === v.fix.id),
          }))
      : [];
  // A silent bus is where it was: what it passed or comes to next is unknown.
  const predictable = !!t && state === 'on-route';
  // From the last fix itself: the drawn position is moved forward and may not be there yet.
  const seen = eng?.fixMatch ? eng.fixMatch(v.fix.id) : v.match;
  const next = predictable ? upcoming.find((u) => u.stop) : undefined;
  const nextTrust = next?.eta ? predictionTrust(next.eta.confidence, v) : null;
  const behind = predictable && seen?.trajetoId === t.id ? lastStop(net, t, seen.distM) : null;
  const passed = behind && t ? passes.passedAt(v.fix.id, t.id, behind.distM) : null;
  const headsign = t && sentido ? t.headsign : null;
  // Why what is below is not live, in the sticky header so a scrolled sheet never hides it.
  const warning =
    online.value && liveUnavailable.value
      ? 'posições indisponíveis: posição da última atualização'
      : offlineNow()
        ? 'sem conexão: posição da última atualização'
        : feedStale.value
          ? 'posições atrasadas'
          : v.stale
            ? `sem sinal há${NBSP}${formatAge(v.ageSec)}`
            : v.ageSec > OLD_FIX_SEC
              ? 'posição antiga'
              : null;

  // The rail between the stop it passed and the next one.
  const along =
    behind && next && v.match && next.distM > behind.distM
      ? Math.min(1, Math.max(0, (v.match.distM - behind.distM) / (next.distM - behind.distM)))
      : null;

  const speed = speedText(v.fix.speedKmh, motion.moved(v.fix.id));
  const pct =
    predictable && v.match && t.lengthM > 0
      ? Math.min(100, Math.round((v.match.distM / t.lengthM) * 100))
      : null;
  const sch = schedules.value;
  const today = localNow.value;
  const interval = sch && t && sentido ? headwayMin(sch, t, today.date, today.secOfDay) : null;
  // The timetable's next departure back: never tied to this bus.
  const back =
    t && line && sentido
      ? (line.trajetoIds
          .map((id) => net.trajetoById.get(id))
          .find((x) => x && x.id !== t.id && x.sentido !== t.sentido) ??
        (t.sentido === 'unico' ? t : undefined))
      : undefined;
  const departure =
    sch && back ? nextPlanned(sch, back, 0, today.date, today.secOfDay, 1)[0] : null;
  const backLabel =
    back?.sentido === 'volta'
      ? 'Próxima volta'
      : back?.sentido === 'ida'
        ? 'Próxima ida'
        : 'Próxima saída';
  const near = t ? nearestStop(net, t, v.fix.lat, v.fix.lng) : null;
  const company = COMPANIES.find((c) => c[1] === v.fix.empresa)?.[2];
  const up = sheetSnap.value !== 'peek';

  return (
    <>
      {line ? (
        <LineCard line={line} t={t} probable={probable} heading={false} />
      ) : (
        <MapCard badge={<NoLineBadge big />} title="Sem linha informada" heading={false} />
      )}
      <section class={`veh ${dirClass(sentido)}`} aria-label="Este ônibus" data-two-snaps>
        <div class="veh-head">
          <h2 class="veh-title" tabIndex={-1} data-view-heading>
            <span class="veh-name">
              <Fleet prefixo={v.fix.prefixo} />
            </span>{' '}
            {/* The bus's line in the panel itself, not only in the card over the map. */}
            <span class="veh-sub veh-line">
              {vl.kind !== 'none' && vl.numero ? (
                <span>
                  {probable ? 'Linha provável' : 'Linha'}{' '}
                  <span translate={false}>
                    {vl.numero}
                    {line && ` · ${lineName(line)}`}
                  </span>
                </span>
              ) : (
                <span>Sem linha informada</span>
              )}
            </span>{' '}
            <span class="veh-sub">
              {sentido && <DirTag sentido={sentido} />}{' '}
              {headsign && (
                <span>
                  para <span translate={false}>{headsign}</span>
                </span>
              )}
              {warning && <span class="warn-text">{warning}</span>}
            </span>
          </h2>
          <FollowButton />
          <button
            type="button"
            class="icon-btn edge-end"
            style={{ '--ink': '5px' }}
            onClick={goBack}
            aria-label="Voltar"
          >
            <IconClose />
          </button>
        </div>
        {next?.stop ? (
          <RouteLink
            to={{ view: 'stop', stopId: next.stop.id }}
            class="row veh-next"
            aria-label={`Próximo ponto: ${next.stop.nome}${next.eta && nextTrust ? `, ${etaLabel(next.eta.etaSec, nextTrust)}` : ', sem previsão'}. Abrir ponto.`}
          >
            <span class="row-main">
              <span class="muted small">Próximo ponto</span>
              <span class="veh-stop" translate={false}>
                {next.stop.nome}
              </span>
            </span>
            {next.eta && nextTrust ? (
              <span class="veh-eta">
                <Eta sec={next.eta.etaSec} trust={nextTrust} />
                <ConfidenceBars c={nextTrust.level} />
              </span>
            ) : (
              <span class="muted small">sem previsão</span>
            )}
          </RouteLink>
        ) : (
          <p class={`veh-note${note?.warn ? ' warn-text' : ''}`}>
            {state === 'uncertain'
              ? 'Os próximos pontos aparecem quando o sentido for confirmado.'
              : predictable
                ? 'Chegando ao ponto final.'
                : `Sem previsão: ${note?.short ?? 'posição fora do trajeto cadastrado'}.`}
          </p>
        )}
        {along !== null && (
          <div class="veh-rail" style={{ '--along': along }} aria-hidden="true">
            <b />
            <i />
            <i />
            <s />
          </div>
        )}
        <p class="veh-passed muted small">
          <span class="veh-behind">
            {behind && (
              <>
                {/* A long stop name is shortened; the time never is. */}
                <span class="veh-behind-stop">
                  Passou por <span translate={false}>{behind.nome}</span>
                </span>
                {passed !== null && <span class="veh-behind-at">às {hhmm(passed)}</span>}
              </>
            )}
          </span>
          <span class={`veh-age${warning ? ' warn-text' : ''}`}>
            <span class={warning ? 'veh-dot' : 'live-dot'} aria-hidden="true" />
            <span class="sr-only">posição </span>
            {ageAgo(v.ageSec)}
          </span>
        </p>
        <dl class="veh-stats" data-peek-end>
          <div>
            <dt>Velocidade</dt>
            <dd>
              {/* A silent bus's last speed is not its speed now. */}
              {v.stale ? (
                <span class="veh-unknown">desconhecida</span>
              ) : speed.known ? (
                <Swap text={speed.text} />
              ) : (
                <span class="veh-unknown">
                  {v.fix.speedKmh === null && motion.moved(v.fix.id) === false
                    ? 'parado ou lento'
                    : 'não informada'}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>Percurso</dt>
            <dd>
              {pct !== null && v.match ? (
                <Swap text={`${pct}${NBSP}% · ${formatDistance(v.match.distM)}`} />
              ) : (
                <span class="veh-unknown">sem posição</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Intervalo</dt>
            <dd>
              {interval !== null ? (
                <Swap text={`~${interval}${NBSP}min`} />
              ) : (
                <span class="veh-unknown">sem tabela</span>
              )}
            </dd>
          </div>
        </dl>
        <div class={`veh-extra${up ? ' is-up' : ''}`}>
          <dl class="veh-info">
            {near && (
              <div>
                <dt>Perto de</dt>
                <dd>
                  <span translate={false}>{near.nome}</span>{' '}
                  <span class="muted small">a {formatDistance(near.m)}</span>
                </dd>
              </div>
            )}
            {departure && (
              <div>
                <dt>{backLabel}</dt>
                <dd>
                  <Planned secOfDay={departure.secOfDay} />
                </dd>
              </div>
            )}
            {company && (
              <div>
                <dt>Empresa</dt>
                <dd translate={false}>{company}</dd>
              </div>
            )}
            <div>
              <dt>Última posição</dt>
              <dd>
                {hhmm(v.fix.transmittedAt)}{' '}
                <span class="muted small">
                  {ageAgo(v.ageSec)}
                  {saverOn.value && ' · atualiza a cada 1 min'}
                </span>
              </dd>
            </div>
          </dl>
          <Passengers p={v.fix.passengers} />
          {probable && (
            <p class="hint">
              A MTU não informou a linha deste ônibus. A linha mostrada é estimada pela rota que ele
              faz.
            </p>
          )}
          {corrected && <p class="state-note">Sentido corrigido pelo movimento do ônibus.</p>}
          {note && <p class={`state-note${note.warn ? ' warn-text' : ''}`}>{note.long}</p>}
          {line && (
            <div class="veh-actions">
              <RouteLink
                to={{ view: 'line', lineId: line.id, ...(t ? { trajetoId: t.id } : {}) }}
                class="link-btn"
              >
                Ver linha {line.numero}
                {probable ? ' (provável)' : ''}
              </RouteLink>
            </div>
          )}
          {predictable && upcoming.length > 0 && (
            <section aria-labelledby="h-next">
              <h3 id="h-next" class="section-title">
                Próximos pontos
              </h3>
              <ol class={`list timeline ${dirClass(sentido)}`}>
                {upcoming.map(({ stop, eta }) =>
                  stop ? (
                    <li key={stop.id}>
                      <RouteLink to={{ view: 'stop', stopId: stop.id }} class="row">
                        <span class="tl-dot" aria-hidden="true" />
                        <span class="row-main" translate={false}>
                          {stop.nome}
                        </span>
                        {eta ? (
                          <Eta sec={eta.etaSec} trust={predictionTrust(eta.confidence, v)} />
                        ) : (
                          <span class="muted small">
                            <span aria-hidden="true">—</span>
                            <span class="sr-only">sem previsão</span>
                          </span>
                        )}
                      </RouteLink>
                    </li>
                  ) : null,
                )}
              </ol>
            </section>
          )}
        </div>
      </section>
    </>
  );
}

function FollowButton() {
  const on = following.value;
  // Announce politely when following stops because the user moved the map.
  const [msg, setMsg] = useState('');
  useEffect(() => setMsg(on ? '' : 'O mapa parou de seguir o ônibus.'), [on]);
  return (
    <>
      <button
        type="button"
        class="icon-btn veh-follow"
        aria-label="Seguir no mapa"
        aria-pressed={on}
        onClick={() => (following.value = !on)}
      >
        <IconLocate />
      </button>
      <span class="sr-only" aria-live="polite">
        {msg}
      </span>
    </>
  );
}
