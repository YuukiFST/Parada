/**
 * Linhas tab (track 1D; docs/design/r4/CONTRATOS.md, LACUNAS-PONTOOS.md 3.c): the field on top;
 * with nothing typed, "Favoritas", "Recentes" and every line in natural order; while typing, the
 * matching lines (and buses by fleet number) one tap away.
 *
 * Data: the network (already in), the timetable (`ensureSchedules`, once per content version) and,
 * for favourite lines only, the buses the feed already polls for the map. No request of its own.
 */
import '../styles/lines.css';
import { useEffect } from 'preact/hooks';
import type { Line, Network } from '../../core/types';
import {
  clock,
  ensureSchedules,
  favorites,
  feedStale,
  fleetLoaded,
  getEngine,
  network,
  offlineNow,
  schedules,
  toggleFavLine,
  trackedCount,
} from '../../state/app';
import {
  daySpan,
  directionsOf,
  filterLines,
  fleetDigits,
  fleetHits,
  lineIndex,
  minuteNow,
  today,
  type DaySpan,
} from '../../state/lineList';
import { fleetQueryId } from '../../state/interest';
import { duplicatedNumbers, lineDirections, lineName } from '../../state/lines';
import { clearRecents, recentViews } from '../../state/recents';
import { queryOf } from '../../state/router';
import { holidayOf } from '../../data/holidays';
import { formatClock } from '../../state/time';
import { countByLine } from '../../state/vehicles';
import {
  Empty,
  FavButton,
  Fleet,
  LineBadge,
  Loading,
  RouteLink,
  ViewHeader,
  useResultCount,
} from '../common';
import { IconBus } from '../icons';
import { SearchField } from './shared/Search';

/** "Recentes" shows the last 5 lines opened (the store keeps 8). */
const RECENTS_SHOWN = 5;

export function LinesView() {
  // The timetable gives each row its span; fetched once per content version, then cached.
  useEffect(ensureSchedules, []);
  const q = queryOf('lines').trim();
  return (
    <>
      <ViewHeader title="Linhas" back={false} />
      <SearchField field="lines" label="Buscar linha ou carro" placeholder="Ex.: 604 ou Coxipó…" />
      {!network.value ? (
        <Skeleton />
      ) : (
        <>
          {q && <Results q={q} />}
          {/* Kept mounted while typing: emptying the field shows the full list again without
              rebuilding its rows (the slow part on a slow phone). */}
          <div hidden={!!q}>
            <Browse />
          </div>
        </>
      )}
    </>
  );
}

/** The network is still loading: rows of the final list's shape, and the words. */
function Skeleton() {
  return (
    <div aria-busy="true">
      <Loading>Carregando linhas…</Loading>
      <ul class="list lines-skeleton" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i}>
            <span class="lines-skel-plate" />
            <span class="lines-skel-text">
              <span />
              <span />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- empty field

function Browse() {
  const net = network.value!;
  const idx = lineIndex.value!;
  const favIds = favorites.value.lines;
  const favs = favIds.map((id) => net.lineById.get(id)).filter((l): l is Line => !!l);
  const recents = recentViews.value.linhas
    .filter((id) => !favIds.includes(id))
    .map((id) => net.lineById.get(id))
    .filter((l): l is Line => !!l)
    .slice(0, RECENTS_SHOWN);
  return (
    <>
      {favs.length > 0 && (
        <section aria-labelledby="h-lines-fav">
          <h3 id="h-lines-fav" class="section-title">
            Favoritas
          </h3>
          <ul class="list">
            {favs.map((l) => (
              <LineItem key={l.id} line={l} live />
            ))}
          </ul>
        </section>
      )}
      {recents.length > 0 && (
        <section aria-labelledby="h-lines-recent">
          <div class="lines-head">
            <h3 id="h-lines-recent" class="section-title">
              Recentes
            </h3>
            <button
              type="button"
              class="link-btn"
              aria-label="Limpar linhas recentes"
              onClick={() => clearRecents('linhas')}
            >
              Limpar
            </button>
          </div>
          <ul class="list">
            {recents.map((l) => (
              <LineItem key={l.id} line={l} />
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="h-lines-all">
        <h3 id="h-lines-all" class="section-title">
          Todas as linhas <span class="count">{idx.lines.length}</span>
        </h3>
        <ul class="list lines-all">
          {idx.lines.map((l) => (
            <LineItem key={l.id} line={l} />
          ))}
        </ul>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- typing

function Results({ q }: { q: string }) {
  const idx = lineIndex.value!;
  const hits = filterLines(idx, q);
  // Fleet numbers: a query of 3 or more digits that is no line number asks the feed for that bus
  // by `ids` (src/state/interest.ts), so a bus is found by the number painted on it.
  const digits = fleetDigits(q);
  void trackedCount.value; // re-render as the bus arrives
  const eng = getEngine();
  const cars = digits && eng ? fleetHits(eng.views(clock.peek()), digits) : [];
  const asked = fleetQueryId(network.value, q) !== null;
  const carsPending = asked && !cars.length && !fleetLoaded.value && !offlineNow();
  const favIds = favorites.value.lines;
  useResultCount('lines', hits.length + cars.length, carsPending, 'resultado', 'resultados');
  // A name can also be a stop, a street or a place: one tap to look there.
  const toStops = (
    <RouteLink to={{ view: 'stops', q }} class="link-btn lines-cross">
      Buscar “{q}” em Pontos
    </RouteLink>
  );
  if (!hits.length && !cars.length && !carsPending) {
    return (
      <Empty action={toStops}>
        Nenhuma linha encontrada para “{q}”.{' '}
        {/\d/.test(q)
          ? 'Confira o número da linha ou do carro.'
          : 'Tente parte do nome, como “CPA”, ou o número.'}
      </Empty>
    );
  }
  return (
    <>
      {hits.length > 0 && (
        <ul class="list" aria-label="Resultados da busca">
          {hits.map((h) => (
            <LineItem key={h.line.id} line={h.line} live={favIds.includes(h.line.id)} />
          ))}
        </ul>
      )}
      {(cars.length > 0 || carsPending) && (
        <section aria-labelledby="h-lines-cars">
          <h3 id="h-lines-cars" class="section-title">
            Carros
          </h3>
          {carsPending ? (
            <p class="hint">Buscando carros…</p>
          ) : (
            <ul class="list" aria-label="Carros">
              {cars.slice(0, 8).map((v) => (
                <li key={v.fix.id}>
                  <RouteLink to={{ view: 'vehicle', vehicleId: v.fix.id }} class="row">
                    <span class="row-icon" aria-hidden="true">
                      <IconBus size={20} stroke={1.5} />
                    </span>
                    <span class="row-main">
                      <Fleet prefixo={v.fix.prefixo} />
                    </span>
                  </RouteLink>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {/\p{L}/u.test(q) && toStops}
    </>
  );
}

// ---------------------------------------------------------------- row

/**
 * One line: plate in the slot, name on the text column, then today's span from the timetable and
 * its directions; the star at the trailing edge. `live`: a favourite, whose buses the feed already
 * carries, so the row can say how many run now at no extra data.
 */
function LineItem({ line, live = false }: { line: Line; live?: boolean }) {
  const net = network.value!;
  const fav = favorites.value.lines.includes(line.id);
  // Same number, same name upstream (409, 706, A07): the destinations tell them apart.
  const dup = duplicatedNumbers(net).has(line.numero) ? lineDirections(net, line) : '';
  const what = `a linha ${line.numero}${dup ? ` (${dup})` : ''}`;
  return (
    <li class="lines-row">
      <RouteLink class="row" to={{ view: 'line', lineId: line.id }}>
        <LineBadge numero={line.numero} />
        <span class="row-main">
          <span translate={false}>{lineName(line)}</span>
          {dup && (
            <span class="muted small" translate={false}>
              {dup}
            </span>
          )}
          <span class="muted small lines-meta">
            {live && <LiveFacts net={net} lineId={line.id} />}
            <SpanFact line={line} />
            {/* Most lines run both ways: only the exception is worth a word on every row. */}
            {dirNote(net, line)}
          </span>
        </span>
        <span class="lines-star-space" aria-hidden="true" />
      </RouteLink>
      <FavButton on={fav} what={what} onToggle={() => toggleFavLine(line.id)} />
    </li>
  );
}

/** A visible "·" between facts; a comma for screen readers, so the row's name reads as a list. */
function dirNote(net: Network, line: Line) {
  const d = directionsOf(net, line);
  return d === 'ida e volta' ? null : (
    <>
      {schedules.value && <Sep />}
      {d}
    </>
  );
}

const Sep = () => (
  <>
    <span class="sr-only">, </span>
    <span class="lines-sep" aria-hidden="true">
      ·
    </span>
  </>
);

/** Today's timetable in the `Planned` face (a dashed box means programmed, never live). */
function SpanFact({ line }: { line: Line }) {
  const s = schedules.value;
  if (!s) return null; // loading, or failed offline: the row keeps its directions
  const span: DaySpan = daySpan(s, line, today.value, minuteNow.value);
  if (span.kind === 'none') return <>sem horário cadastrado</>;
  // No holiday timetable exists: the weekday's is only a guide then.
  const about = holidayOf(today.value) ? '~' : '';
  if (span.kind === 'off') return <>{about ? 'sem saída na tabela' : 'sem saída hoje'}</>;
  const first = about + formatClock(span.first);
  const last = about + formatClock(span.last);
  // After the last departure buses still run: "última saída", never "fora do horário".
  return span.done ? (
    <>
      última saída{' '}
      <span class="planned-time">
        <span class="sr-only">programada às </span>
        {last}
      </span>
    </>
  ) : (
    <>
      <span class="planned-time">
        <span class="sr-only">saídas programadas de </span>
        {first}
        <span aria-hidden="true">–</span>
        <span class="sr-only"> a </span>
        {last}
      </span>
    </>
  );
}

/**
 * "2 ao vivo" with the live dot, only while live data is arriving and current; buses on an
 * inferred line counted apart. Reads the 1 Hz clock, so only these few rows re-render each second.
 */
function LiveFacts({ net, lineId }: { net: Network; lineId: string }) {
  const now = clock.value;
  if (!fleetLoaded.value || offlineNow() || feedStale.value) return null;
  const eng = getEngine();
  if (!eng) return null;
  const c = countByLine(net, eng.views(now)).get(lineId);
  if (!c) return null;
  const { live, old, probable } = c;
  return (
    <>
      {live > 0 && (
        <span class="lines-live">
          <span class="live-dot" aria-hidden="true" />
          {live}&nbsp;ao vivo
        </span>
      )}
      {live > 0 && old > 0 && <Sep />}
      {old > 0 && <>{old}&nbsp;com posição antiga</>}
      {live + old > 0 && probable > 0 && <Sep />}
      {probable > 0 && <>{probable}&nbsp;com linha provável</>}
      {schedules.value && <Sep />}
    </>
  );
}
