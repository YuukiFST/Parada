/**
 * Client of `GET /api/ritmo` (functions/api/ritmo.ts): how long the last buses took on each road
 * stretch in the past half hour. The "Me avise" form reads it for each stop's minutes.
 *
 * Mobile data: no request under "Economia de dados", offline, hidden or with no line asked.
 * Otherwise one every 5 min (10 when the server has no pace), sooner for a line not asked yet or
 * after a failed request, and never two within a minute.
 */

/** `[buses that drove the stretch, their median seconds]` */
export type StretchPace = [traversals: number, medianSec: number];

export interface PaceBody {
  /** Static data the stretches belong to (`VITE_DATA_VERSION`). */
  v: string;
  /** Minutes the pace looks back. */
  janelaMin: number;
  /** Stretch id → pace. A stretch nobody drove in the window is absent. */
  trechos: Record<string, StretchPace>;
  /** Line → `"<from stop>><to stop>"` → stretch id, where it is not the pair itself (null: no pace). */
  linhas: Record<string, Record<string, string | null>>;
}

/** `sem-banco`: not set up; `sem-dados`: nothing collected yet; `atrasado`: the collector or the source stopped. */
export type NoPaceReason = 'sem-banco' | 'sem-dados' | 'atrasado' | 'erro';
export type PaceAnswer = { ritmo: PaceBody } | { ritmo: null; motivo: NoPaceReason };

/** The pace moves slowly (30 min window), and the live feed refines it on the device. */
export const PACE_REFRESH_MS = 5 * 60_000;
export const PACE_RETRY_MS = 10 * 60_000;
export const PACE_MIN_INTERVAL_MS = 60_000;
/** Without a newer answer the pace is dropped. */
export const PACE_MAX_AGE_MS = 10 * 60_000;

/** Pace of line `lineId` between two consecutive stops, or null when nobody drove it lately. */
export function paceBetween(
  pace: PaceBody,
  lineId: string,
  fromStop: string,
  toStop: string,
): StretchPace | null {
  const pair = `${fromStop}>${toStop}`;
  const alias = pace.linhas[lineId]?.[pair];
  return alias === null ? null : (pace.trechos[alias ?? pair] ?? null);
}

export interface PaceReaderDeps {
  /** URL of /api/ritmo. */
  url: string;
  /** The app's own `VITE_DATA_VERSION`: a pace for other data is ignored. */
  dataVersion: string;
  fetch: (url: string) => Promise<Response>;
  now: () => number;
  /** "Economia de dados" on, page hidden or offline: no request. */
  paused: () => boolean;
}

/** `read(lineIds)`: call it as often as convenient; it decides when to ask. */
export function createPaceReader(deps: PaceReaderDeps): {
  read(lineIds: readonly string[]): Promise<PaceBody | null>;
} {
  let pace: PaceBody | null = null;
  let receivedAt = -Infinity;
  let askedAt = -Infinity;
  let askedFor = new Set<string>();
  let waitMs = 0;

  const usable = (): PaceBody | null => (deps.now() - receivedAt <= PACE_MAX_AGE_MS ? pace : null);

  return {
    async read(lineIds) {
      if (lineIds.length === 0 || deps.paused()) return usable();
      const age = deps.now() - askedAt;
      const newLine = pace !== null && lineIds.some((id) => !askedFor.has(id));
      if (age < PACE_MIN_INTERVAL_MS || (age < waitMs && !newLine)) return usable();
      askedAt = deps.now();
      askedFor = new Set(lineIds);
      try {
        const res = await deps.fetch(`${deps.url}?linhas=${[...askedFor].sort().join(',')}`);
        // SAFETY: a 200 in JSON from our own endpoint, which builds it as `PaceAnswer`.
        const answer = res.ok ? ((await res.json()) as PaceAnswer) : null;
        pace = answer?.ritmo?.v === deps.dataVersion ? answer.ritmo : null;
        receivedAt = askedAt;
        waitMs = pace ? PACE_REFRESH_MS : PACE_RETRY_MS;
      } catch {
        // No connection: what is left expires by itself.
        waitMs = PACE_MIN_INTERVAL_MS;
      }
      return usable();
    },
  };
}
