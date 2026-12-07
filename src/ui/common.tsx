import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import type { Confidence, Line, Network, Sentido, VehicleView } from '../core/types';
import { holidayOf } from '../data/holidays';
import { localNow, network } from '../state/app';
import {
  CONFIDENCE_LABEL,
  NBSP,
  ageAgo,
  formatAge,
  formatDistance,
  formatEta,
  formatEtaRange,
  formatPassengers,
  type EtaText,
} from '../state/format';
import { etaRange } from '../state/etaRange';
import { CONFIDENCE_SR, displayStateOf, type PredictionTrust } from '../state/vehicles';
import { duplicatedNumbers, lineDirections, lineName } from '../state/lines';
import { formatClock } from '../state/time';
import { listAnnounce } from '../state/trip';
import { goBack, hrefFor, navigate, type Route } from '../state/router';
import { IconArrowRight, IconBack, IconLoop, IconPeople, IconReturn, IconStar } from './icons';

/** Class that sets --dir-c / --dir-c-text / --dir-c-subtle for a direction (tokens.css). */
export const dirClass = (s: Sentido | null | undefined): string =>
  s === 'ida' ? 'dir-ida' : s === 'volta' ? 'dir-volta' : 'dir-unico';

const DIR_LABEL: Record<Sentido, string> = { ida: 'Ida', volta: 'Volta', unico: 'Circular' };

/** Direction in words and an arrow, in the direction's colour: colour is never the only cue. */
export function DirTag({ sentido }: { sentido: Sentido | null | undefined }) {
  if (!sentido) return null;
  const Icon = sentido === 'ida' ? IconArrowRight : sentido === 'volta' ? IconReturn : IconLoop;
  return (
    <span class={`dir-tag ${dirClass(sentido)}`}>
      <Icon size={14} />
      {DIR_LABEL[sentido]}
    </span>
  );
}

export function DirIcon({ sentido, size = 16 }: { sentido: Sentido; size?: number }) {
  const Icon = sentido === 'ida' ? IconArrowRight : sentido === 'volta' ? IconReturn : IconLoop;
  return <Icon size={size} />;
}

/** "Carro 4091": the fleet number in Geist Mono, never wrapped away from its word or translated. */
export function Fleet({ prefixo }: { prefixo: string }) {
  return (
    <span class="fleet">
      Carro{NBSP}
      <span class="id" translate={false}>
        {prefixo}
      </span>
    </span>
  );
}

/**
 * View header. The title is focusable (`tabIndex={-1}`) so route changes can move focus to it
 * (`.view-title`, done by the shell on navigation).
 */
export function ViewHeader({
  title,
  subtitle,
  actions,
  translateTitle = true,
  back = true,
}: {
  title: ComponentChildren;
  subtitle?: ComponentChildren;
  actions?: ComponentChildren;
  /** False for upstream proper names (stops, headsigns), shielded from auto-translate. */
  translateTitle?: boolean;
  /** False on a tab's own view (Favoritos, Perto): the tab bar is the way out, not a chevron. */
  back?: boolean;
}) {
  return (
    <header class="view-head">
      {/* --ink: the chevron's ink starts 8 px into its 24 px box (path x 9, stroke 2). */}
      {back && (
        <button
          type="button"
          class="icon-btn edge-start"
          style={{ '--ink': '8px' }}
          onClick={goBack}
          aria-label="Voltar"
        >
          <IconBack />
        </button>
      )}
      <h2
        class="view-title"
        tabIndex={-1}
        data-view-heading
        translate={translateTitle ? undefined : false}
      >
        {title}
      </h2>
      {subtitle && <p class="view-sub muted small">{subtitle}</p>}
      {actions}
    </header>
  );
}

/** Toggle with a constant name; the state is `aria-pressed`, announced once. */
export function FavButton({
  on,
  onToggle,
  what,
}: {
  on: boolean;
  onToggle: () => void;
  what: string;
}) {
  return (
    <button
      type="button"
      class={`icon-btn edge-end${on ? ' is-on' : ''}`}
      // --ink: the star's ink ends 2 px inside its 24 px box (path x 21, stroke 2).
      style={{ '--ink': '2px' }}
      aria-pressed={on}
      aria-label={`Favoritar ${what}`}
      onClick={onToggle}
    >
      <IconStar filled={on} />
    </button>
  );
}

/**
 * Line number on a dark plate, like the bus's destination sign; a stripe under it carries the
 * direction colour when known. `probable`: inferred by the engine, not reported (dashed outline,
 * "linha provável").
 */
export function LineBadge({
  numero,
  big,
  probable,
  sentido,
}: {
  numero: string;
  big?: boolean;
  probable?: boolean;
  sentido?: Sentido | null | undefined;
}) {
  const cls = [
    'badge',
    big && 'badge-big',
    probable && 'badge-probable',
    sentido && `has-dir ${dirClass(sentido)}`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <span class={cls} translate={false}>
      {probable && <span class="sr-only">linha provável </span>}
      {numero}
    </span>
  );
}

/** Badge for a bus the feed does not assign to any line. */
export function NoLineBadge({ big }: { big?: boolean }) {
  return (
    <span class={`badge badge-neutral${big ? ' badge-big' : ''}`}>
      <span aria-hidden="true">—</span>
      <span class="sr-only">sem linha informada</span>
    </span>
  );
}

/** The minutes a live prediction shows: one number where that is sound, else its measured range. */
function etaText(sec: number, trust: PredictionTrust): EtaText {
  const r = etaRange(sec, trust);
  return r ? formatEtaRange(r) : formatEta(sec);
}

/** Screen-reader sentence for a live prediction: "em 6 a 9 minutos, previsão aproximada (linha provável)". */
export function etaLabel(sec: number, trust: PredictionTrust): string {
  const why =
    trust.reason === 'old'
      ? ' (posição antiga)'
      : trust.reason === 'inferred'
        ? ' (linha provável)'
        : '';
  return `${etaText(sec, trust).label}, ${CONFIDENCE_SR[trust.level]}${why}`;
}

/**
 * Live prediction with its trust (see `predictionTrust`), as "2 min" or "6 a 9 min" (`etaRange`).
 * Low confidence is muted; low confidence or an inferred line gets the "~" marker. The spoken sentence is text in the tree (a `generic`
 * span cannot carry an `aria-label`); the visual parts are hidden from assistive technology.
 */
export function Eta({ sec, trust }: { sec: number; trust: PredictionTrust }) {
  const t = etaText(sec, trust);
  const size = etaRange(sec, trust) ? ' eta-range' : t.unit ? '' : ' eta-word';
  const low = trust.level === 'baixa';
  const approx = low || trust.reason === 'inferred';
  return (
    <span class={`eta eta-${trust.level}${low ? ' eta-low' : ''}`}>
      <span class="sr-only">{etaLabel(sec, trust)}</span>
      {approx && (
        <span class="eta-approx" aria-hidden="true">
          ~
        </span>
      )}
      <span class={`eta-value${size}`} aria-hidden="true">
        {t.value}
      </span>
      {t.unit && (
        <span class="eta-unit" aria-hidden="true">
          {t.unit}
        </span>
      )}
    </span>
  );
}

/**
 * Timetable time, visually distinct from live predictions (Geist Mono, dashed box, regular
 * weight). The screen-reader text "programado para" is in the tree. `ymd`: the day it belongs to
 * (today by default); on a holiday it gets "~", since no holiday timetable exists.
 */
export function Planned({
  secOfDay,
  compact,
  ymd = localNow.value.date,
}: {
  secOfDay: number;
  compact?: boolean;
  ymd?: string;
}) {
  const hhmm = formatClock(secOfDay);
  const holiday = holidayOf(ymd) !== null;
  return (
    <span class="planned">
      <span class="sr-only">programado para {holiday && 'cerca de '}</span>
      <span class="planned-time">
        {holiday && <span aria-hidden="true">~</span>}
        {hhmm}
      </span>
      {!compact && (
        <span class="planned-tag" aria-hidden="true">
          programado
        </span>
      )}
    </span>
  );
}

export function ConfidenceBars({ c }: { c: Confidence }) {
  const n = c === 'alta' ? 3 : c === 'media' ? 2 : 1;
  return (
    <span class={`conf conf-${c}`} role="img" aria-label={CONFIDENCE_LABEL[c]}>
      {[1, 2, 3].map((i) => (
        <i key={i} class={i <= n ? 'on' : ''} />
      ))}
    </span>
  );
}

export function Passengers({ p }: { p: number | null }) {
  const t = formatPassengers(p);
  if (!t) return null;
  return (
    <span class="pax">
      <IconPeople size={14} />
      {t}
    </span>
  );
}

export function Empty({
  children,
  action,
}: {
  children: ComponentChildren;
  action?: ComponentChildren;
}) {
  return (
    <div class="empty">
      <p>{children}</p>
      {action}
    </div>
  );
}

/**
 * Hands a list's result count to the app's one live region (App.tsx, StatusRegion), once the list
 * has filled in after a wait (places after lines, trip options after "Calculando opções…").
 */
export function useResultCount(
  view: string,
  n: number,
  pending: boolean,
  one: string,
  many: string,
): void {
  const text = pending ? '' : n === 0 ? '' : `${n} ${n === 1 ? one : many}.`;
  useEffect(() => {
    listAnnounce.value = text ? { view, text } : null;
  }, [view, text]);
  useEffect(() => () => void (listAnnounce.value = null), []);
}

export function Loading({ children }: { children: ComponentChildren }) {
  return (
    <div class="empty loading">
      <span class="spinner" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

/**
 * A navigation row or chip as a real link: `href` from the router, so Ctrl/Cmd/Shift or middle
 * click opens it in a new tab and Back restores focus by `href`. A plain click stays in the app.
 */
export function RouteLink({
  to,
  replace,
  children,
  ...rest
}: {
  to: Route;
  replace?: boolean;
  class?: string;
  'aria-label'?: string;
  children: ComponentChildren;
}) {
  return (
    <a
      {...rest}
      href={hrefFor(to)}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to, replace ? { replace: true } : undefined);
      }}
    >
      {children}
    </a>
  );
}

export function LineRow({ line }: { line: Line }) {
  const net = network.value;
  // Same number, same name upstream (409, 706, A07): the directions tell them apart.
  const dirs = net && duplicatedNumbers(net).has(line.numero) ? lineDirections(net, line) : '';
  return (
    <li>
      <RouteLink class="row" to={{ view: 'line', lineId: line.id }}>
        <LineBadge numero={line.numero} />
        <span class="row-main">
          <span translate={false}>{lineName(line)}</span>
          {dirs && (
            <span class="muted small" translate={false}>
              {dirs}
            </span>
          )}
        </span>
      </RouteLink>
    </li>
  );
}

/**
 * What a rider is told about where a bus is drawn, from `displayState` (`src/core/types.ts`).
 * `short` fits a meta line; `long` is a sentence for the vehicle view. null when there is nothing
 * to add to "posição há 35 s" (on its route, fresh).
 */
export interface PositionNote {
  short: string;
  long: string;
  /** The position is not where the bus is now, or not on its trajeto: warning colour. */
  warn: boolean;
}

export function positionNote(
  net: Network,
  v: Pick<
    VehicleView,
    'fix' | 'match' | 'inferredTrajetoId' | 'stale' | 'displayState' | 'offsetM' | 'ageSec'
  >,
): PositionNote | null {
  const unknownTrajeto = !!v.fix.trajetoId && !net.trajetoById.has(v.fix.trajetoId);
  switch (displayStateOf(v)) {
    case 'stale':
      return {
        short: `sem sinal há${NBSP}${formatAge(v.ageSec)}`,
        long: `Sem sinal há${NBSP}${formatAge(v.ageSec)}: o mapa mostra onde este ônibus estava e não o move mais.`,
        warn: true,
      };
    case 'uncertain':
      return {
        short: 'posição em confirmação',
        long: 'Posição em confirmação: o mapa mostra o último ponto informado, sem mover o ônibus, até a próxima posição confirmar o sentido.',
        warn: false,
      };
    case 'off-route': {
      if (unknownTrajeto) {
        return {
          short: 'trajeto não cadastrado',
          long: 'O trajeto deste ônibus não está no cadastro de linhas, então não há previsão de chegada.',
          warn: false,
        };
      }
      const far =
        v.offsetM != null && Number.isFinite(v.offsetM)
          ? `a ${formatDistance(v.offsetM)} do trajeto cadastrado`
          : 'fora do trajeto cadastrado';
      return {
        short: far,
        long: `A posição informada está ${far}, então não há previsão de chegada para este ônibus.`,
        warn: true,
      };
    }
    case 'unassigned':
      return unknownTrajeto
        ? {
            short: 'trajeto não cadastrado',
            long: 'O trajeto deste ônibus não está no cadastro de linhas, então não há previsão de chegada.',
            warn: false,
          }
        : v.fix.lineId
          ? {
              // The feed named the line but not the trajeto.
              short: 'trajeto não informado',
              long: 'A MTU informou a linha deste ônibus, mas não o trajeto, então não há previsão de chegada.',
              warn: false,
            }
          : {
              short: 'sem linha informada',
              long: 'A MTU não informou a linha deste ônibus, então não há previsão de chegada.',
              warn: false,
            };
    case 'on-route':
      return null;
  }
}

/**
 * "posição há 35 s"; after a state's own short note, "a 240 m do trajeto cadastrado ·
 * atualizada há 35 s" (the note already says "posição" where it is about the position).
 */
export function positionShort(net: Network, v: Parameters<typeof positionNote>[1]): string {
  const note = positionNote(net, v);
  if (!note) return `posição ${ageAgo(v.ageSec)}`;
  return displayStateOf(v) === 'stale'
    ? note.short
    : `${note.short} · atualizada ${ageAgo(v.ageSec)}`;
}
