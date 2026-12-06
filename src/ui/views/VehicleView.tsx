import '../styles/stop.css';
import { useEffect, useState } from 'preact/hooks';
import { clock, following, getEngine, motion, network, offlineNow } from '../../state/app';
import { ageAgo, formatAge } from '../../state/format';
import {
  directionCorrected,
  displayStateOf,
  predictionTrust,
  speedText,
  vehicleLine,
  vehicleSentido,
} from '../../state/vehicles';
import { lineName } from '../../state/lines';
import {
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
  positionNote,
  RouteLink,
} from '../common';
import { IconLocate } from '../icons';

/** How long to wait for a vehicle from a shared link before saying it is not transmitting. */
const SEARCH_GRACE_MS = 20_000;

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
        {offline ? (
          <Empty>Sem conexão: a posição deste ônibus aparece quando a internet voltar</Empty>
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
  // The headsign names a direction: shown only when that direction is confirmed.
  const title = t && sentido ? `Para ${t.headsign}` : line ? lineName(line) : 'Sem linha informada';

  return (
    <>
      <ViewHeader
        badge={
          numero ? (
            <LineBadge numero={numero} big probable={probable} sentido={sentido} />
          ) : (
            <NoLineBadge big />
          )
        }
        title={title}
        translateTitle={false}
        subtitle={
          <span class="meta">
            {sentido && <DirTag sentido={sentido} />}
            <Fleet prefixo={v.fix.prefixo} />
            {probable && <span class="tag-probable">linha provável</span>}
          </span>
        }
      />
      {probable && (
        <p class="hint">
          A MTU não informou a linha deste ônibus. A linha mostrada é estimada pela rota que ele
          faz.
        </p>
      )}
      {corrected && <p class="state-note">Sentido corrigido pelo movimento do ônibus.</p>}
      {note && t && <p class={`state-note${note.warn ? ' warn-text' : ''}`}>{note.long}</p>}
      <FollowBar />
      <dl class="facts">
        <div>
          <dt>Posição</dt>
          <dd class={`num${v.stale ? ' warn-text' : ''}`}>
            {v.stale ? `sem sinal há ${formatAge(v.ageSec)}` : ageAgo(v.ageSec)}
          </dd>
        </div>
        <div>
          <dt>Velocidade</dt>
          {/* A silent bus's last speed is not its speed now: say so instead of a number. */}
          {v.stale ? (
            <dd class="muted">desconhecida</dd>
          ) : (
            <dd class={speed.known ? 'num' : 'muted'}>{speed.text}</dd>
          )}
        </div>
        {v.fix.passengers !== null && (
          <div>
            <dt>Lotação</dt>
            <dd>
              <Passengers p={v.fix.passengers} />
            </dd>
          </div>
        )}
      </dl>
      {line && (
        <RouteLink
          to={{ view: 'line', lineId: line.id, ...(t ? { trajetoId: t.id } : {}) }}
          class="link-btn"
        >
          Ver linha {line.numero}
          {probable ? ' (provável)' : ''}
        </RouteLink>
      )}
      <section aria-labelledby="h-next">
        <h3 id="h-next" class="section-title">
          Próximos pontos
        </h3>
        {!t ? (
          <p class="hint">
            {note?.long ??
              'A posição deste ônibus não bate com o trajeto cadastrado, então não há previsão de chegada.'}
          </p>
        ) : state === 'uncertain' ? (
          <p class="hint">Os próximos pontos aparecem quando o sentido for confirmado.</p>
        ) : upcoming.length === 0 ? (
          <p class="hint">Chegando ao ponto final</p>
        ) : (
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
        )}
      </section>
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
        {on ? 'Seguindo no mapa' : 'Seguir no mapa'}
      </button>
      <span class="sr-only" aria-live="polite">
        {msg}
      </span>
    </div>
  );
}
