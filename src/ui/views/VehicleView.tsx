import '../styles/stop.css';
import { useEffect, useState } from 'preact/hooks';
import type { Network, Trajeto, VehicleView as View } from '../../core/types';
import {
  clock,
  feedStale,
  following,
  getEngine,
  motion,
  network,
  offlineNow,
  liveUnavailable,
  online,
} from '../../state/app';
import { NBSP, ageAgo, formatAge } from '../../state/format';
import {
  CONFIDENCE_SR,
  OLD_FIX_SEC,
  directionCorrected,
  displayStateOf,
  predictionTrust,
  speedText,
  vehicleLine,
  vehicleSentido,
} from '../../state/vehicles';
import { isWide } from '../../state/layout';
import { lineName } from '../../state/lines';
import {
  ConfidenceBars,
  DirTag,
  Empty,
  Eta,
  Fleet,
  LineBadge,
  Loading,
  NoLineBadge,
  Passengers,
  ViewHeader,
  dirClass,
  etaLabel,
  positionNote,
  RouteLink,
} from '../common';
import { MapCard } from '../MapCard';
import { IconLocate } from '../icons';

/** How long to wait for a vehicle from a shared link before saying it is not transmitting. */
const SEARCH_GRACE_MS = 20_000;

/** The last stop the bus was seen past on its trajeto. */
function lastStop(net: Network, t: Trajeto, distM: number) {
  let best: string | null = null;
  for (const s of t.stops) {
    if (s.distM > distM) break;
    const stop = net.stopById.get(s.stopId);
    if (stop) best = stop.nome;
  }
  return best;
}

export function VehicleView({ vehicleId }: { vehicleId: string }) {
  const [openedAt] = useState(() => Date.now());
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

function Found({ net, v, now }: { net: Network; v: View; now: number }) {
  const eng = getEngine();
  const state = displayStateOf(v);
  const t = v.match ? net.trajetoById.get(v.match.trajetoId) : undefined;
  const vl = vehicleLine(net, v);
  const probable = vl.kind === 'inferred';
  const line = vl.lineId ? net.lineById.get(vl.lineId) : undefined;
  const numero = vl.numero;
  const speed = speedText(v.fix.speedKmh, motion.moved(v.fix.id));
  // Direction from the engine's trajeto (never the feed's label), and only once it is confirmed:
  // not while uncertain, and not off route (the engine could not check the feed's label there).
  const sentido =
    vl.kind === 'none' || state === 'uncertain' || (state === 'off-route' && !v.inferredTrajetoId)
      ? null
      : vehicleSentido(net, v);
  const corrected = vl.kind === 'reported' && directionCorrected(net, v);
  const note = positionNote(net, v);
  const offline = offlineNow();
  const upcoming =
    t && v.match && eng
      ? t.stops
          .filter((s) => s.distM >= v.match!.distM)
          .slice(0, 8)
          .map((s) => ({
            stop: net.stopById.get(s.stopId),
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
  const headsign = t && sentido ? t.headsign : null;

  // Card row 2: what the line is and how fresh the feed is (the status chip hides under the card).
  const facts = (
    <>
      {online.value && liveUnavailable.value ? (
        <span class="warn-text">
          posições indisponíveis<span class="fact-more">: posição da última atualização</span>
        </span>
      ) : offline ? (
        <span class="warn-text">
          sem conexão<span class="fact-more">: posição da última atualização</span>
        </span>
      ) : feedStale.value ? (
        <span class="warn-text">posições atrasadas</span>
      ) : v.stale ? (
        <span class="warn-text">
          sem sinal há{NBSP}
          {formatAge(v.ageSec)}
        </span>
      ) : v.ageSec > OLD_FIX_SEC ? (
        <span class="warn-text">posição antiga</span>
      ) : (
        <span>
          <span class="live-dot" aria-hidden="true" />
          ao vivo
        </span>
      )}
      {probable && <span class="tag-probable">linha provável</span>}
      {vl.kind === 'none' && (
        <span>
          sem linha<span class="fact-more"> informada</span>
        </span>
      )}
    </>
  );

  return (
    <>
      <MapCard
        badge={
          numero ? (
            <LineBadge numero={numero} big probable={probable} sentido={sentido} />
          ) : (
            <NoLineBadge big />
          )
        }
        title={line ? lineName(line) : `Carro ${v.fix.prefixo}`}
        titleShown={!!line}
        translateTitle={false}
        aside={
          <>
            <Fleet prefixo={v.fix.prefixo} />
            {sentido && <DirTag sentido={sentido} />}
          </>
        }
        destination={
          headsign && (
            <>
              para <span translate={false}>{headsign}</span>
            </>
          )
        }
        facts={facts}
      />
      {/* At rest: the next stop and its prediction; then, where the map still keeps 70 % of the
          screen, the trust in words, the stop it passed and the position's age. */}
      <section class="veh-rest" aria-label="Este ônibus" data-peek-more>
        {/* Phone: the card over the map names the bus; the panel keeps a heading of its own. */}
        {!isWide.value && (
          <h2 class="sr-only">
            <Fleet prefixo={v.fix.prefixo} /> {sentido && <DirTag sentido={sentido} />}{' '}
            {headsign && (
              <>
                para <span translate={false}>{headsign}</span>
              </>
            )}
          </h2>
        )}
        {next?.stop ? (
          <RouteLink
            to={{ view: 'stop', stopId: next.stop.id }}
            class="row veh-next"
            data-peek-end
            aria-label={`Próximo ponto: ${next.stop.nome}${next.eta && nextTrust ? `, ${etaLabel(next.eta.etaSec, nextTrust)}` : ', sem previsão'}. Abrir ponto.`}
          >
            <span class="row-main">
              <span class="muted">Próximo:</span> <span translate={false}>{next.stop.nome}</span>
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
          <p class={`veh-note${note?.warn ? ' warn-text' : ''}`} data-peek-end>
            {state === 'uncertain'
              ? 'Os próximos pontos aparecem quando o sentido for confirmado.'
              : predictable
                ? 'Chegando ao ponto final.'
                : `Sem previsão: ${note?.short ?? 'posição fora do trajeto cadastrado'}.`}
          </p>
        )}
        <p class="veh-facts muted small">
          {nextTrust && <span>{CONFIDENCE_SR[nextTrust.level]}</span>}
          {!v.stale && v.ageSec > OLD_FIX_SEC && <span>posição antiga</span>}
          {behind && (
            <span>
              Passou por <span translate={false}>{behind}</span>
            </span>
          )}
          <span class={v.stale ? 'warn-text' : undefined}>
            {v.stale ? `sem sinal há${NBSP}${formatAge(v.ageSec)}` : `posição ${ageAgo(v.ageSec)}`}
          </span>
        </p>
      </section>
      {/* One pull away: speed and passengers. Always present, so the controls below sit a steady
          distance under the resting block (the half snap needs 40 px past the peek). */}
      <p class="veh-facts veh-more muted small">
        {/* A silent bus's last speed is not its speed now. */}
        <span>
          {v.stale ? 'Velocidade desconhecida' : `Velocidade na última posição: ${speed.text}`}
        </span>
        <Passengers p={v.fix.passengers} />
      </p>
      {probable && (
        <p class="hint">
          A MTU não informou a linha deste ônibus. A linha mostrada é estimada pela rota que ele
          faz.
        </p>
      )}
      {corrected && <p class="state-note">Sentido corrigido pelo movimento do ônibus.</p>}
      {note && <p class={`state-note${note.warn ? ' warn-text' : ''}`}>{note.long}</p>}
      <div class="veh-actions">
        <FollowBar />
        {line && (
          <RouteLink
            to={{ view: 'line', lineId: line.id, ...(t ? { trajetoId: t.id } : {}) }}
            class="link-btn"
          >
            Ver linha {line.numero}
            {probable ? ' (provável)' : ''}
          </RouteLink>
        )}
      </div>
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
    </>
  );
}

function FollowBar() {
  const on = following.value;
  // Announce politely when following stops because the user moved the map.
  const [msg, setMsg] = useState('');
  useEffect(() => setMsg(on ? '' : 'O mapa parou de seguir o ônibus.'), [on]);
  return (
    <div class="follow">
      <button
        type="button"
        class="btn btn-quiet"
        aria-pressed={on}
        onClick={() => (following.value = !on)}
      >
        <IconLocate size={20} />
        Seguir no mapa
      </button>
      <span class="sr-only" aria-live="polite">
        {msg}
      </span>
    </div>
  );
}
