/**
 * Favoritos tab (track 1F; docs/design/r4/LACUNAS-PONTOOS.md, #26 and 3.b): favourite lines (with
 * their live count, since they are already polled), favourite stops, then the lines and stops
 * opened recently. Every row is one tap from its view; removing a favourite here offers undo.
 */
import '../styles/settings.css';
import { useEffect, useState } from 'preact/hooks';
import type { Line } from '../../core/types';
import {
  clock,
  favorites,
  feedStale,
  fleetLoaded,
  getEngine,
  network,
  offlineNow,
  online,
  liveUnavailable,
  toggleFavLine,
  toggleFavStop,
  trackedCount,
} from '../../state/app';
import { NBSP } from '../../state/format';
import { duplicatedNumbers, lineDirections, lineName } from '../../state/lines';
import { clearRecents, recentViews } from '../../state/recents';
import { vehicleLine } from '../../state/vehicles';
import { FavButton, LineBadge, Loading, RouteLink, ViewHeader } from '../common';
import { StopRow } from '../StopRow';

interface Count {
  live: number;
  probable: number;
}

/** Buses per line right now: reported lines apart from engine-inferred ones; silent buses left out. */
function useLineCounts(): Map<string, Count> | null {
  void trackedCount.value; // re-read every second, and once the fleet arrives
  const net = network.value;
  const eng = getEngine();
  if (!net || !eng || !fleetLoaded.value) return null;
  const out = new Map<string, Count>();
  for (const v of eng.views(clock.peek())) {
    if (v.stale) continue;
    const l = vehicleLine(net, v);
    if (!l.lineId) continue;
    const c = out.get(l.lineId) ?? { live: 0, probable: 0 };
    if (l.kind === 'reported') c.live++;
    else c.probable++;
    out.set(l.lineId, c);
  }
  return out;
}

/** "2 ao vivo · 1 com linha provável"; never "ao vivo" offline or with a late feed. */
function LiveMeta({ c }: { c: Count | undefined | null }) {
  if (online.value && liveUnavailable.value) return <>posições indisponíveis</>;
  if (offlineNow()) return <>sem conexão</>;
  if (!fleetLoaded.value) return <>buscando ônibus…</>;
  if (feedStale.value) return <>posições atrasadas</>;
  const live = c?.live ?? 0;
  const probable = c?.probable ?? 0;
  if (!live && !probable) return <>nenhum ônibus agora</>;
  return (
    <>
      {live > 0 && (
        <span>
          <span class="live-dot" aria-hidden="true" />
          {live}
          {NBSP}ao vivo
        </span>
      )}
      {probable > 0 && (
        <span>
          ~{probable}
          {NBSP}com linha provável
        </span>
      )}
    </>
  );
}

function FavLineRow({
  line,
  count,
  live,
  onUnstar,
}: {
  line: Line;
  count?: Count | null | undefined;
  live: boolean;
  onUnstar?: (id: string) => void;
}) {
  const net = network.value;
  const fav = favorites.value.lines.includes(line.id);
  // Same number, same name upstream (409, 706, A07): the directions tell them apart.
  const dirs = net && duplicatedNumbers(net).has(line.numero) ? lineDirections(net, line) : '';
  return (
    <li class="stop-row has-star">
      <RouteLink class="row" to={{ view: 'line', lineId: line.id }}>
        <LineBadge numero={line.numero} />
        <span class="row-main">
          <span translate={false}>{lineName(line)}</span>
          {(dirs || live) && (
            <span class="meta muted small">
              {dirs && <span translate={false}>{dirs}</span>}
              {live && <LiveMeta c={count} />}
            </span>
          )}
        </span>
        <span class="row-end stop-row-end">
          <span class="stop-row-star-space" aria-hidden="true" />
        </span>
      </RouteLink>
      <FavButton
        on={fav}
        what={`a linha ${line.numero}`}
        onToggle={() => {
          toggleFavLine(line.id);
          if (fav) onUnstar?.(line.id);
        }}
      />
    </li>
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
  const rec = recentViews.value;
  const counts = useLineCounts();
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
  const recLines = rec.linhas
    .filter((id) => !fav.lines.includes(id))
    .map((id) => net.lineById.get(id))
    .filter((l) => !!l)
    .slice(0, 5);
  const recStops = rec.pontos
    .filter((id) => !fav.stops.includes(id))
    .map((id) => net.stopById.get(id))
    .filter((s) => !!s)
    .slice(0, 5);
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
              <FavLineRow
                key={l.id}
                line={l}
                count={counts?.get(l.id)}
                live
                onUnstar={unstarLine}
              />
            ))}
          </ul>
        </section>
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
      {(recLines.length > 0 || recStops.length > 0) && (
        <section aria-labelledby="favs-recentes">
          <div class="settings-head">
            <h3 class="section-title" id="favs-recentes">
              Vistos por último
            </h3>
            <button
              type="button"
              class="link-btn settings-clear"
              aria-label="Limpar vistos por último"
              onClick={() => {
                clearRecents('linhas');
                clearRecents('pontos');
              }}
            >
              Limpar
            </button>
          </div>
          <ul class="list" aria-label="Vistos por último">
            {recLines.map((l) => (
              <FavLineRow key={`l${l.id}`} line={l} live={false} />
            ))}
            {recStops.map((s) => (
              <StopRow key={`s${s.id}`} stop={s} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
