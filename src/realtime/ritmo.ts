/**
 * The answer of `GET /api/ritmo` (functions/api/ritmo.ts): how long the last buses took on each road
 * stretch in the past half hour. No view reads it today.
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
