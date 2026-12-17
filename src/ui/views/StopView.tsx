import '../styles/stop.css';
import { Fragment } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Line, Network, Stop, Trajeto } from '../../core/types';
import {
  offlineNow,
  liveUnavailable,
  online,
  clock,
  ensureSchedules,
  favorites,
  feedStale,
  fleetLoaded,
  localNow,
  network,
  schedules,
  toggleFavStop,
} from '../../state/app';
import { duplicatedNumbers, lineDirections, lineName } from '../../state/lines';
import { holidayOf, holidayText } from '../../data/holidays';
import { offPathStops } from '../../data/offPath';
import { hourAfterLive, plannedAtStop, type Pass, type PlannedTime } from '../../state/schedule';
import { addDaysYmd, formatClock } from '../../state/time';
import { NBSP } from '../../state/format';
import { hrefFor, navigate, route } from '../../state/router';
import { isClock, type Endpoint } from '../../state/url';
import {
  ConfidenceBars,
  DirTag,
  Empty,
  Eta,
  FavButton,
  LineBadge,
  Planned,
  ViewHeader,
  etaLabel,
  RouteLink,
} from '../common';
import { LineChips } from '../LineChips';
import { IconFlag } from '../icons';
import { Trip } from '../TripSlot';
import { AlertForm, AlertRows, IconBell } from './stop/Alert';
import { groupArrivals, type Group } from '../../state/stopArrivals';

/** Groups shown before "Mostrar mais": enough for a glance, short enough for a slow phone. */
const LIVE_CAP = 12;
const PLANNED_CAP = 12;
/** Buses named in a group's row (the soonest and two after it); beyond that, "+N ônibus". */
const PER_GROUP = 3;

/** Upstream gives 102 stops no name beyond "Ponto <id>"; don't repeat the id in the subtitle then. */
const isBareName = (s: Stop) => /^Ponto\s+\S+$/i.test(s.nome.trim());

/** "Ponto 5003 · 2 a caminho · 1 com linha provável · 6 linhas". */
function Summary({ stop, groups, lineCount }: { stop: Stop; groups: Group[]; lineCount: number }) {
  const offline = offlineNow();
  const live = new Set<string>();
  const probable = new Set<string>();
  for (const g of groups)
    for (const b of g.buses) (g.probable ? probable : live).add(b.a.vehicleId);
  for (const id of live) probable.delete(id);
  const parts: string[] = [];
  if (fleetLoaded.value || offline) {
    const n = live.size;
    // "a caminho" counts only buses whose line was reported; an old feed says how old it is.
    if (offline)
      parts.push(
        n
          ? `${n} a caminho na última atualização`
          : online.value && liveUnavailable.value
            ? 'posições indisponíveis'
            : 'sem conexão',
      );
    else if (feedStale.value)
      parts.push(n ? `${n} a caminho, posições atrasadas` : 'posições atrasadas');
    else parts.push(n ? `${n} a caminho` : 'nenhum localizado a caminho');
    if (probable.size) parts.push(`${probable.size} com linha provável`);
  }
  if (lineCount) parts.push(`${lineCount}${NBSP}${lineCount === 1 ? 'linha' : 'linhas'}`);
  // Each fact is one unbreakable span carrying its trailing dot; lines break only between facts.
  const items = [
    isBareName(stop) ? (
      'Ponto sem nome cadastrado'
    ) : (
      <span class="stop-code">
        Ponto{NBSP}
        <span class="id" translate={false}>
          {stop.id}
        </span>
      </span>
    ),
    ...parts,
  ];
  return (
    <span class="stop-summary">
      {items.map((item, i) => (
        <Fragment key={i}>
          <span class="stop-fact">
            {item}
            {i < items.length - 1 && (
              <>
                <span aria-hidden="true">{NBSP}·</span>
                <span class="sr-only">,</span>
              </>
            )}
          </span>
          {i < items.length - 1 && ' '}
        </Fragment>
      ))}
    </span>
  );
}

export function StopView({ stopId, to }: { stopId: string; to?: Endpoint | undefined }) {
  const net = network.value!;
  const stop = net.stopById.get(stopId);
  const [alertOpen, setAlertOpen] = useState(false);
  const [told, setTold] = useState('');
  useEffect(ensureSchedules, []);
  const now = clock.value;
  // Recomputed once per clock tick.
  const groups = useMemo(() => (stop ? groupArrivals(net, stop, now) : []), [net, stop, now]);
  if (!stop) {
    return (
      <>
        <ViewHeader title="Ponto não encontrado" />
        <Empty>Este ponto não existe mais. Procure pelo nome na busca.</Empty>
      </>
    );
  }
  const r = route.value;
  const aPartir = r.view === 'stop' && r.aPartir && isClock(r.aPartir) ? r.aPartir : undefined;
  const lines = new Map<string, Line>();
  for (const tid of stop.trajetoIds) {
    const t = net.trajetoById.get(tid);
    const l = t && net.lineById.get(t.lineId);
    if (l) lines.set(l.id, l);
  }
  const sorted = [...lines.values()].sort((a, b) =>
    a.numero.localeCompare(b.numero, 'pt-BR', { numeric: true }),
  );
  const isFav = favorites.value.stops.includes(stop.id);
  return (
    <>
      <ViewHeader
        title={stop.nome}
        translateTitle={false}
        subtitle={
          <>
            <Summary stop={stop} groups={groups} lineCount={sorted.length} />
            <span class="stop-head-chips">
              <LineChips trajetoIds={stop.trajetoIds} />
            </span>
          </>
        }
        actions={<FavButton on={isFav} onToggle={() => toggleFavStop(stop.id)} what="este ponto" />}
      />
      {/* The header block ends here: at rest the sheet shows the stop and its summary. */}
      <div class="stop-peek-end" data-peek-end aria-hidden="true" />
      {to ? <Trip>{(m) => <m.StopDest stopId={stop.id} to={to} />}</Trip> : null}
      {/* Arrivals answer the rider's question, so they come before the actions (owner, 2026-12-06). */}
      <Arrivals net={net} stop={stop} groups={groups} aPartir={aPartir} first={!to} />
      <div class="stop-actions">
        {!to && (
          <RouteLink
            class="link-btn stop-action"
            to={{ view: 'trip', to: { kind: 'ponto', id: stop.id } }}
          >
            <IconFlag size={20} />
            Como chegar aqui
          </RouteLink>
        )}
        <button
          type="button"
          class="link-btn stop-action"
          aria-expanded={alertOpen}
          aria-controls="stop-alert-form"
          onClick={() => setAlertOpen(!alertOpen)}
        >
          <IconBell size={20} />
          Me avise
        </button>
      </div>
      <span class="sr-only" aria-live="polite">
        {told}
      </span>
      <AlertRows net={net} stop={stop} groups={groups} />
      {alertOpen && (
        <AlertForm
          net={net}
          stop={stop}
          groups={groups}
          onDone={(msg) => {
            setAlertOpen(false);
            setTold(msg);
          }}
        />
      )}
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

/** One row per live group: the soonest bus as `Eta`, "depois 12 min, 25 min", "+N ônibus". */
function GroupRow({ g, halfEnd, after }: { g: Group; halfEnd: boolean; after?: Pass | undefined }) {
  const first = g.buses[0]!;
  const later = g.buses.slice(1, PER_GROUP);
  const extra = g.buses.length - PER_GROUP;
  const old = first.trust.reason === 'old';
  const afterYmd = after?.tomorrow ? addDaysYmd(localNow.value.date, 1) : localNow.value.date;
  const afterSaid = after
    ? `; depois, programado para ${holidayOf(afterYmd) ? 'cerca de ' : ''}${formatClock(after.secOfDay)}${after.tomorrow ? ' de amanhã' : ''}`
    : '';
  const label =
    `${g.probable ? 'Linha provável' : 'Linha'} ${g.numero} para ${g.headsign}, ${etaLabel(first.a.etaSec, first.trust)}` +
    (later.length ? `; depois ${later.map((b) => etaLabel(b.a.etaSec, b.trust)).join('; ')}` : '') +
    (extra > 0 ? `; e mais ${extra} ônibus` : '') +
    afterSaid +
    '. Seguir no mapa.';
  return (
    <li data-half-end={halfEnd ? '' : undefined}>
      <RouteLink
        to={{ view: 'vehicle', vehicleId: first.a.vehicleId }}
        class="row arrival stop-group"
        aria-label={label}
      >
        <LineBadge numero={g.numero} probable={g.probable} sentido={g.sentido} />
        <span class="row-main">
          <span>
            para <span translate={false}>{g.headsign}</span>
          </span>
          <span class="muted small meta">
            <DirTag sentido={g.sentido} />
            {/* The bars rate the soonest bus's prediction: they wrap with it, never alone. */}
            <span class="meta-group">
              <ConfidenceBars c={first.trust.level} />
            </span>
            {old && <span>posição antiga</span>}
            {g.probable && <span class="tag-probable">linha provável</span>}
            {later.length > 0 && (
              <span class="stop-after">
                depois{' '}
                {later.map((b, i) => (
                  <span key={b.a.vehicleId}>
                    {i > 0 && ', '}
                    <Eta sec={b.a.etaSec} trust={b.trust} />
                  </span>
                ))}
              </span>
            )}
            {extra > 0 && (
              <span>
                +{extra}
                {NBSP}ônibus
              </span>
            )}
            {/* Its own line: the hour and its tag never break apart. */}
            {after && (
              <span class="stop-after-planned">
                {later.length > 0 ? 'e depois' : 'depois'} {after.tomorrow && 'amanhã '}
                <Planned secOfDay={after.secOfDay} ymd={afterYmd} />
              </span>
            )}
          </span>
        </span>
        <Eta sec={first.a.etaSec} trust={first.trust} />
      </RouteLink>
    </li>
  );
}

interface PlannedRow {
  t: Trajeto;
  line: Line;
  next: PlannedTime[];
  /** The times are tomorrow's (today's last pass is gone, or "Mais tarde" crossed midnight). */
  tomorrow: boolean;
  /** "a cada ~40 min pela tabela", from the timetable's own gaps; null with too few passes. */
  everyMin: number | null;
}

const toSec = (hhmm: string) => +hhmm.slice(0, 2) * 3600 + +hhmm.slice(3, 5) * 60;

/** Median gap of the next passes, rounded to 5 min; null below three passes. */
function headway(next: PlannedTime[]): number | null {
  if (next.length < 3) return null;
  const gaps = next
    .slice(1)
    .map((p, i) => p.secOfDay - next[i]!.secOfDay)
    .sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)]!;
  const min = Math.round(mid / 300) * 5;
  return min >= 5 && min <= 120 ? min : null;
}

function Arrivals({
  net,
  stop,
  groups,
  aPartir,
  first,
}: {
  net: Network;
  stop: Stop;
  groups: Group[];
  aPartir: string | undefined;
  /** The first block under the header: the sheet's half snap then reaches the first live row. */
  first: boolean;
}) {
  const [allLive, setAllLive] = useState(false);
  const favLines = favorites.value.lines;
  // "Suas linhas aqui": groups of favourite lines lead, apart from the rest of the live rows.
  const favGroups = groups.filter((g) => favLines.includes(g.lineId));
  const restGroups = groups.filter((g) => !favLines.includes(g.lineId));
  const [allPlanned, setAllPlanned] = useState(false);
  const list = allLive ? restGroups : restGroups.slice(0, LIVE_CAP);
  const offline = offlineNow();
  // The live endpoint answers 429 or 5xx: the connection is fine, the positions are not coming.
  const unavailable = online.value && liveUnavailable.value;
  const reportedTrajetos = new Set(groups.filter((g) => !g.probable).map((g) => g.trajetoId));

  // Timetable: from now, every trajeto without a reported bus on the way; from "Mais tarde", every
  // trajeto (live buses cannot be projected an hour ahead, so the shifted list is timetable only).
  const sch = schedules.value;
  const today = localNow.value;
  const tomorrowYmd = addDaysYmd(today.date, 1);
  const tomorrowHoliday = holidayOf(tomorrowYmd);
  let fromSec = today.secOfDay;
  let shiftedTomorrow = false;
  if (aPartir) {
    fromSec = toSec(aPartir);
    // "01:00" asked at 23:00 means tomorrow's 01:00.
    if (fromSec < today.secOfDay - 3600) shiftedTomorrow = true;
  }
  const planned: PlannedRow[] = [];
  let firstStopEverywhere = true;
  /** Lines that list this stop away from their path: no time can be estimated for them here. */
  const offPath = new Set<string>();
  if (sch) {
    for (const tid of stop.trajetoIds) {
      if (!aPartir && reportedTrajetos.has(tid)) continue;
      const t = net.trajetoById.get(tid);
      const line = t && net.lineById.get(t.lineId);
      const ts = t?.stops.find((x) => x.stopId === stop.id);
      if (!t || !line || !ts) continue;
      if (ts !== t.stops[0] && offPathStops(net).has(ts)) {
        offPath.add(line.numero);
        continue;
      }
      const day = shiftedTomorrow ? tomorrowYmd : today.date;
      let next = plannedAtStop(net, sch, t, ts, day, fromSec, 4);
      let tomorrow = shiftedTomorrow;
      if (!next.length && !shiftedTomorrow) {
        next = plannedAtStop(net, sch, t, ts, tomorrowYmd, 0, 4);
        tomorrow = next.length > 0;
      }
      if (!next.length) continue;
      if (ts !== t.stops[0]) firstStopEverywhere = false;
      planned.push({ t, line, next, tomorrow, everyMin: headway(next) });
    }
    planned.sort((a, b) => +a.tomorrow - +b.tomorrow || a.next[0]!.secOfDay - b.next[0]!.secOfDay);
  }
  // "depois 16:12 programado" beside the buses on the way, for lines the feed reported.
  const afterLive = new Map<string, Pass>();
  let afterEstimated = false;
  for (const g of sch ? groups : []) {
    if (g.probable) continue;
    const t = net.trajetoById.get(g.trajetoId);
    const ts = t?.stops.find((x) => x.stopId === stop.id);
    if (!t || !ts) continue;
    const etas = g.buses.map((b) => b.a.etaSec);
    const pass = hourAfterLive(net, sch!, t, ts, today.date, today.secOfDay, etas);
    if (!pass) continue;
    afterLive.set(g.key, pass);
    if (ts !== t.stops[0]) afterEstimated = true;
  }
  const estimatedHint = (
    <p class="hint small">
      A tabela dá o horário no primeiro ponto da linha; aqui ele é estimado pela distância.
    </p>
  );
  const shownPlanned = allPlanned ? planned : planned.slice(0, PLANNED_CAP);
  const anyToday = planned.some((p) => !p.tomorrow);
  // Every trajeto here has a reported bus on the way: the timetable is only for later.
  const allLiveAbove = !aPartir && planned.length === 0 && reportedTrajetos.size > 0;

  // The section says "ao vivo" only over live rows from a current feed.
  const liveTag =
    groups.length === 0 ? null : unavailable ? (
      <span class="tag-stale">indisponível</span>
    ) : offline ? (
      <span class="tag-offline">sem conexão</span>
    ) : feedStale.value ? (
      <span class="tag-stale">dados atrasados</span>
    ) : groups.every((g) => g.probable) ? null : (
      <span class="tag-live">ao vivo</span>
    );

  return (
    <>
      {favGroups.length > 0 && (
        <section aria-labelledby="h-fav">
          <h3 id="h-fav" class="section-title">
            Suas linhas aqui {liveTag}
          </h3>
          <ul class="list">
            {favGroups.map((g, i) => (
              <GroupRow key={g.key} g={g} halfEnd={first && i === 0} after={afterLive.get(g.key)} />
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="h-arr" hidden={favGroups.length > 0 && restGroups.length === 0}>
        <h3 id="h-arr" class="section-title">
          {favGroups.length > 0 ? 'Outras linhas' : 'Próximos ônibus'} {liveTag}
        </h3>
        {!fleetLoaded.value || (offline && groups.length === 0) ? (
          <p class="hint">
            {unavailable
              ? `As posições ao vivo estão indisponíveis agora.${planned.length ? ' Os horários programados continuam abaixo.' : ''}`
              : offline
                ? planned.length
                  ? 'Sem conexão: as previsões ao vivo voltam com a internet. Os horários programados continuam abaixo.'
                  : 'Sem conexão: as previsões ao vivo voltam com a internet.'
                : 'Buscando ônibus…'}
          </p>
        ) : groups.length === 0 ? (
          <p class="hint">
            Nenhum ônibus localizado a caminho deste ponto agora.
            {planned.length ? ' Veja os horários programados abaixo.' : ''}
          </p>
        ) : (
          <>
            <ul class="list">
              {list.map((g, i) => (
                <GroupRow
                  key={g.key}
                  g={g}
                  halfEnd={first && favGroups.length === 0 && i === 0}
                  after={afterLive.get(g.key)}
                />
              ))}
            </ul>
            {restGroups.length > list.length && (
              <MoreButton
                hidden={restGroups.length - list.length}
                noun={restGroups.length - list.length === 1 ? 'linha' : 'linhas'}
                onShow={() => setAllLive(true)}
              />
            )}
          </>
        )}
      </section>
      {sch && stop.trajetoIds.length > 0 && (
        <section aria-labelledby="h-plan">
          <h3 id="h-plan" class="section-title">
            {aPartir || allLiveAbove
              ? 'Mais tarde'
              : groups.length && favGroups.length === 0
                ? 'Outras linhas'
                : 'Próximas passagens'}{' '}
            <span class="tag-planned">programadas</span>
          </h3>
          <Later aPartir={aPartir} nowSec={today.secOfDay} stopId={stop.id} />
          {aPartir && (
            <p class="hint">
              Horários programados a partir das <span class="planned-after">{aPartir}</span>
              {shiftedTomorrow ? ' de amanhã' : ''}. As previsões ao vivo acima são de agora.
            </p>
          )}
          {planned.length === 0 ? (
            <p class="hint">
              {aPartir
                ? 'Nenhuma passagem programada a partir desse horário.'
                : allLiveAbove
                  ? 'Todas as linhas deste ponto têm ônibus a caminho acima. Escolha um horário para ver a tabela.'
                  : 'Sem horários programados para este ponto.'}
            </p>
          ) : (
            <>
              {!aPartir && !anyToday && !groups.length && (
                <p class="hint">Fim dos horários programados por hoje. Os primeiros de amanhã:</p>
              )}
              <ul class="list">
                {shownPlanned.map((p) => (
                  <PlannedGroupRow key={p.t.id} p={p} ymd={p.tomorrow ? tomorrowYmd : today.date} />
                ))}
              </ul>
              {planned.length > shownPlanned.length && (
                <MoreButton
                  hidden={planned.length - shownPlanned.length}
                  noun={planned.length - shownPlanned.length === 1 ? 'linha' : 'linhas'}
                  onShow={() => setAllPlanned(true)}
                />
              )}
              {tomorrowHoliday && planned.some((p) => p.tomorrow) && (
                <p class="hint small">{holidayText(tomorrowHoliday, 'amanhã')}</p>
              )}
              {!firstStopEverywhere && !afterEstimated && estimatedHint}
            </>
          )}
          {afterEstimated && estimatedHint}
          {offPath.size > 0 && (
            <p class="hint small">
              Sem horário estimado aqui para {offPath.size === 1 ? 'a linha' : 'as linhas'}{' '}
              {[...offPath].join(', ')}: a MTU cadastrou este ponto fora do trajeto.
            </p>
          )}
        </section>
      )}
      {sch === null && <p class="hint small">Carregando horários…</p>}
    </>
  );
}

function PlannedGroupRow({ p, ymd }: { p: PlannedRow; ymd: string }) {
  const first = `${holidayOf(ymd) ? 'cerca de ' : ''}${formatClock(p.next[0]!.secOfDay)}`;
  const then = p.next[1] ? formatClock(p.next[1].secOfDay) : null;
  return (
    <li>
      <RouteLink
        to={{ view: 'line', lineId: p.line.id, trajetoId: p.t.id }}
        class="row arrival is-planned"
        aria-label={`Linha ${p.line.numero} para ${p.t.headsign}, programado para ${first}${p.tomorrow ? ' de amanhã' : ''}${then ? `, depois ${then}` : ''}${p.everyMin ? `, a cada cerca de ${p.everyMin} minutos pela tabela` : ''}. Abrir linha.`}
      >
        <LineBadge numero={p.line.numero} sentido={p.t.sentido} />
        <span class="row-main">
          <span>
            para <span translate={false}>{p.t.headsign}</span>
          </span>
          <span class="muted small meta">
            <DirTag sentido={p.t.sentido} />
            {p.tomorrow && <span>amanhã</span>}
            {then && (
              <span>
                depois <span class="planned-after">{then}</span>
              </span>
            )}
            {p.everyMin && (
              <span>
                a cada ~{p.everyMin}
                {NBSP}min pela tabela
              </span>
            )}
          </span>
        </span>
        <Planned secOfDay={p.next[0]!.secOfDay} ymd={ymd} compact />
      </RouteLink>
    </li>
  );
}

const LATER_HOURS = [1, 2, 3] as const;
const pad = (n: number) => String(n).padStart(2, '0');
const clockOf = (sec: number) => {
  const m = Math.floor((((sec % 86400) + 86400) % 86400) / 60);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};

/** "Mais tarde": Agora, +1 h, +2 h, +3 h, and a time field; they shift only the planned list. */
function Later({
  aPartir,
  nowSec,
  stopId,
}: {
  aPartir: string | undefined;
  nowSec: number;
  stopId: string;
}) {
  const r = route.value;
  const base = r.view === 'stop' ? r : { view: 'stop' as const, stopId };
  const rest = { ...base };
  delete rest.aPartir;
  const at = (hhmm?: string) => (hhmm ? { ...rest, aPartir: hhmm } : rest);
  // A chip stays marked while the asked time is within 5 min of now + N h.
  const asked = aPartir ? toSec(aPartir) : null;
  const near = (h: number) => {
    if (asked === null) return false;
    const d = Math.abs(((((asked - (nowSec + h * 3600)) % 86400) + 86400 + 43200) % 86400) - 43200);
    return d <= 300;
  };
  const chips: { label: string; sr: string; to: ReturnType<typeof at>; on: boolean }[] = [
    { label: 'Agora', sr: 'Agora', to: at(), on: !aPartir },
    ...LATER_HOURS.map((h) => ({
      label: `+${h}${NBSP}h`,
      sr: `Daqui a ${h} ${h === 1 ? 'hora' : 'horas'}`,
      to: at(clockOf(nowSec + h * 3600)),
      on: near(h),
    })),
  ];
  return (
    <div class="stop-later">
      <nav class="stop-seg" style={{ '--n': chips.length }} aria-label="Mais tarde">
        {chips.map((c) => (
          <a
            key={c.label}
            href={hrefFor(c.to)}
            aria-label={c.sr}
            aria-current={c.on ? 'true' : undefined}
            onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              navigate(c.to, { replace: true });
            }}
          >
            {c.label}
          </a>
        ))}
      </nav>
      <label class="stop-later-pick">
        <span>Escolher hora</span>
        <input
          type="time"
          value={aPartir ?? ''}
          onChange={(e) => {
            const v = (e.currentTarget as HTMLInputElement).value;
            if (isClock(v)) navigate(at(v), { replace: true });
            else if (!v) navigate(at(), { replace: true });
          }}
        />
      </label>
    </div>
  );
}
