/**
 * The line card over the map, one row: plate, the whole line name, timetable and favourite. The
 * line view and the bus view show the same one.
 */
import type { Line, Trajeto } from '../../../core/types';
import {
  favorites,
  feedStale,
  liveUnavailable,
  localNow,
  offlineNow,
  online,
  toggleFavLine,
} from '../../../state/app';
import { isWide, sheetSnap, type Snap } from '../../../state/layout';
import { lineName } from '../../../state/lines';
import { goBack, hrefFor, navigate, type Route } from '../../../state/router';
import type { TimetableDay } from '../../../state/url';
import { FavButton, LineBadge } from '../../common';
import { Svg, type P } from '../../icons';
import { MapCard } from '../../MapCard';
import { todayTimetableDay } from '../line/Timetable';

/** Why the positions are not live now, in a rider's words; null while they are. */
export const liveWarning = (): string | null =>
  online.value && liveUnavailable.value
    ? 'posições indisponíveis'
    : offlineNow()
      ? 'sem posições ao vivo'
      : feedStale.value
        ? 'posições atrasadas'
        : null;

const IconClock = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.5 2" />
  </Svg>
);

/** Snap to return to when the rider closes the timetable with its own back button. */
let snapBeforeTimetable: Snap | null = null;

function closeTimetable(): void {
  goBack();
  if (snapBeforeTimetable) sheetSnap.value = snapBeforeTimetable;
  snapBeforeTimetable = null;
}

export function LineCard({
  line,
  t,
  horarios,
  probable = false,
  /** False where the sheet carries the view's heading (the bus view). */
  heading = true,
}: {
  line: Line;
  t: Trajeto | undefined;
  horarios?: TimetableDay | undefined;
  probable?: boolean;
  heading?: boolean;
}) {
  const isFav = favorites.value.lines.includes(line.id);
  const timetable: Route = {
    view: 'line',
    lineId: line.id,
    ...(t ? { trajetoId: t.id } : {}),
    horarios: todayTimetableDay(localNow.value.date),
  };
  return (
    <MapCard
      back={isWide.value && heading}
      heading={heading}
      badge={<LineBadge numero={line.numero} big probable={probable} />}
      title={lineName(line)}
      translateTitle={false}
      actions={
        <>
          <a
            class={`icon-btn line-hours${horarios ? ' is-on' : ''}`}
            href={hrefFor(timetable)}
            aria-label={`Quadro de horários da linha ${line.numero}`}
            aria-current={horarios ? 'page' : undefined}
            onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              if (horarios) return closeTimetable();
              snapBeforeTimetable = sheetSnap.peek();
              navigate(timetable);
              // A grid of times needs the room; the rider asked for it with this tap.
              sheetSnap.value = 'full';
            }}
          >
            <IconClock />
          </a>
          <FavButton
            on={isFav}
            onToggle={() => toggleFavLine(line.id)}
            what={`a linha ${line.numero}`}
          />
        </>
      }
    />
  );
}
