/**
 * Which records train a predictor and which score it. The harness owns this, never the predictor.
 *
 * Always walk-forward: a test interval is scored by a predictor that learned only from records
 * older than the interval's start minus a guard. With more than MIN_TRAIN_DAYS recorded service
 * days each later day is one test interval ('dias'). With fewer, the second half of each session is
 * ('blocos'): same day, same traffic, often the same trip, so its verdicts are provisional.
 */
export const SESSION_GAP_MS = 10 * 60_000;
export const MIN_TRAIN_DAYS = 5;
export const MIN_TEST_DAYS = 5;
const DAY_GUARD_MS = 60 * 60_000;
const BLOCK_GUARD_MS = 5 * 60_000;
const MIN_BLOCK_SESSION_MS = 20 * 60_000;
const DAY_MS = 86_400_000;
/** The service day turns at 03:00 in Cuiabá (UTC-4, no daylight saving), so no trip is in two days. */
const SERVICE_DAY_OFFSET_MS = 7 * 3_600_000;

export const serviceDay = (ms: number): number => Math.floor((ms - SERVICE_DAY_OFFSET_MS) / DAY_MS);
export const newSession = (prev: number, t: number): boolean =>
  t - prev > SESSION_GAP_MS || serviceDay(t) !== serviceDay(prev);

export interface Fold {
  /** The predictor learns from records before this instant. */
  trainEnd: number;
  /** Live state (positions, engine) builds up from here, unscored until `from`. */
  warmFrom: number;
  from: number;
  to: number;
}
export interface Split {
  mode: 'dias' | 'blocos';
  days: number;
  folds: Fold[];
}

export async function makeSplit(instants: AsyncIterable<number>): Promise<Split> {
  const sessions: { start: number; end: number }[] = [];
  for await (const t of instants) {
    const s = sessions.at(-1);
    if (s && !newSession(s.end, t)) s.end = t;
    else sessions.push({ start: t, end: t });
  }
  const days = [...new Set(sessions.map((s) => serviceDay(s.start)))];
  if (days.length > MIN_TRAIN_DAYS) {
    const folds = days.slice(MIN_TRAIN_DAYS).map((d): Fold => {
      const from = d * DAY_MS + SERVICE_DAY_OFFSET_MS;
      return { trainEnd: from - DAY_GUARD_MS, warmFrom: from, from, to: from + DAY_MS };
    });
    return { mode: 'dias', days: days.length, folds };
  }
  const folds = sessions
    .filter((s) => s.end - s.start >= MIN_BLOCK_SESSION_MS)
    .map((s): Fold => {
      const from = (s.start + s.end) / 2;
      return { trainEnd: from - BLOCK_GUARD_MS, warmFrom: s.start, from, to: s.end + 1 };
    });
  return { mode: 'blocos', days: days.length, folds };
}
