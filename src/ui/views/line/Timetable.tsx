/**
 * Track 1B. The line's full timetable for one day type, over the line view
 * (`?linha=…&sentido=…&horarios=uteis|sabado|domingo`, docs/design/r4/LACUNAS-PONTOOS.md, 3.a).
 *
 * schedules.json carries only departures from the trajeto's first stop, sampled on one weekday,
 * one Saturday and one Sunday; holidays are not in the data, so the day is "Domingo", never
 * "Domingo e feriados", and on a holiday no departure is marked as the next one. Times at the other stops are estimates by distance (src/state/schedule.ts)
 * and are not shown here; the note under the grid says so.
 */
import { useEffect, useState } from 'preact/hooks';
import type { Trajeto } from '../../../core/types';
import type { DayType, Schedules } from '../../../data';
import { ensureSchedules, localNow, schedulesError } from '../../../state/app';
import { navigate } from '../../../state/router';
import { holidayOf } from '../../../data/holidays';
import { dayTypeOfYmd, nextPlanned } from '../../../state/schedule';
import { formatClock } from '../../../state/time';
import type { TimetableDay } from '../../../state/url';

export const DAY_OF: Record<TimetableDay, DayType> = {
  uteis: 'util',
  sabado: 'sabado',
  domingo: 'domingo',
};
const URL_OF: Record<DayType, TimetableDay> = {
  util: 'uteis',
  sabado: 'sabado',
  domingo: 'domingo',
};
const DAY_LABEL: Record<TimetableDay, string> = {
  uteis: 'Dias úteis',
  sabado: 'Sábado',
  domingo: 'Domingo',
};
const DAYS: readonly TimetableDay[] = ['uteis', 'sabado', 'domingo'];

/** Today's day type in the URL's words (weekday only: the data has no holidays). */
export const todayTimetableDay = (ymd: string): TimetableDay => URL_OF[dayTypeOfYmd(ymd)];

/** Departures of trajeto `id` on a day type, ascending. */
function departuresOf(sch: Schedules, id: string, day: TimetableDay): number[] {
  const d = sch.byTrajeto.get(id)?.[DAY_OF[day]];
  return d ? [...d.depSecs].sort((a, b) => a - b) : [];
}

const saidas = (n: number): string => (n === 1 ? '1 saída' : `${n} saídas`);

export function Timetable({
  lineId,
  t,
  day,
  sch,
  firstStop,
}: {
  lineId: string;
  t: Trajeto;
  day: TimetableDay;
  sch: Schedules | null;
  firstStop: string;
}) {
  const now = localNow.value;
  const today = todayTimetableDay(now.date);
  const [showPast, setShowPast] = useState(false);

  const deps = sch ? departuresOf(sch, t.id, day) : [];
  const isToday = day === today && !holidayOf(now.date);
  // After midnight the next departure can still be one of yesterday's table ("00:50").
  const upcoming =
    sch && isToday ? nextPlanned(sch, t, 0, now.date, now.secOfDay, 1)[0] : undefined;
  const fromYesterday =
    upcoming && !deps.includes(upcoming.secOfDay) ? formatClock(upcoming.secOfDay) : null;
  const nextIdx = isToday ? deps.findIndex((s) => s >= now.secOfDay - 30) : -1;
  const nextSec = nextIdx >= 0 ? deps[nextIdx] : undefined;

  // Today the grid starts two departures before the next one, the earlier ones behind a button,
  // so the next departure is on screen without scrolling the title and the day switch away.
  useEffect(() => setShowPast(false), [day, t.id]);
  const from = isToday && nextIdx > 2 && !showPast ? nextIdx - 2 : 0;

  return (
    <>
      <fieldset class="line-days">
        <legend class="sr-only">Dia da semana</legend>
        <div class="seg-switch line-days-switch">
          {DAYS.map((d) => {
            const n = sch ? departuresOf(sch, t.id, d).length : null;
            const empty = n === 0;
            return (
              <label key={d} class={empty ? 'is-empty' : undefined}>
                <input
                  type="radio"
                  name="line-day"
                  class="sr-only"
                  checked={d === day}
                  disabled={empty && d !== day}
                  onChange={() =>
                    navigate(
                      { view: 'line', lineId, trajetoId: t.id, horarios: d },
                      { replace: true },
                    )
                  }
                />
                <span class="line-day-name">{DAY_LABEL[d]}</span>
                <span class="line-day-count num">
                  {n === null ? '…' : empty ? 'sem partidas' : saidas(n)}
                  {d === today && !holidayOf(now.date) && <span class="sr-only">, hoje</span>}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <section aria-labelledby="h-times">
        <h3 id="h-times" class="section-title">
          <span>
            Saídas de <span translate={false}>{firstStop}</span>
          </span>
        </h3>
        {!sch ? (
          schedulesError.value ? (
            <>
              <p class="hint">Não foi possível carregar os horários. Verifique a internet.</p>
              <button type="button" class="btn line-retry" onClick={ensureSchedules}>
                Tentar de novo
              </button>
            </>
          ) : (
            <p class="hint">Carregando horários…</p>
          )
        ) : deps.length === 0 ? (
          <p class="hint">Este sentido não tem partidas programadas neste dia.</p>
        ) : (
          <>
            {fromYesterday && (
              <p class="hint">
                A próxima saída é às <span class="planned-after">{fromYesterday}</span>, ainda da
                tabela de ontem.
              </p>
            )}
            {isToday && nextSec === undefined && !fromYesterday && (
              <p class="hint">Sem mais saídas hoje. Os horários abaixo já passaram.</p>
            )}
            {from > 0 && (
              <button type="button" class="link-btn line-earlier" onClick={() => setShowPast(true)}>
                Mostrar {from === 1 ? '1 saída anterior' : `${from} saídas anteriores`}
              </button>
            )}
            <ol class="line-times" aria-label={`Saídas programadas, ${DAY_LABEL[day]}`}>
              {deps.slice(from).map((s, j) => {
                const i = j + from;
                const past = isToday && (nextIdx < 0 || i < nextIdx);
                const next = i === nextIdx && !fromYesterday;
                return (
                  <li key={`${s}-${i}`} class={next ? 'is-next' : past ? 'is-past' : undefined}>
                    <span class="line-time">{formatClock(s)}</span>
                    {next && <span class="line-next">próxima</span>}
                    {past && <span class="sr-only"> (já saiu)</span>}
                  </li>
                );
              })}
            </ol>
          </>
        )}
        <p class="hint line-note">
          Horários da tabela no primeiro ponto. Nos outros pontos, o horário é estimado pela
          distância.
        </p>
      </section>
    </>
  );
}
