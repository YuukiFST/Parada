/**
 * When a bus went past a stop: the engine's matched distance of each of its last fixes, and the
 * time interpolated between the two fixes on either side of the stop. Without both, no time.
 */
import type { MatchedPosition } from '../core/types';

type Match = Pick<MatchedPosition, 'trajetoId' | 'distM'>;

/** Fixes farther apart than this say too little about when the bus was in between. */
const MAX_GAP_MS = 180_000;
const KEEP = 12;

interface Sample {
  trajetoId: string;
  distM: number;
  t: number;
}

export class PassTracker {
  private tracks = new Map<string, Sample[]>();

  note(id: string, m: Match | null, t: number): void {
    if (!m) return;
    const list = this.tracks.get(id) ?? [];
    const last = list[list.length - 1];
    if (last && t <= last.t) return;
    list.push({ trajetoId: m.trajetoId, distM: m.distM, t });
    if (list.length > KEEP) list.shift();
    this.tracks.set(id, list);
  }

  remove(ids: readonly string[]): void {
    for (const id of ids) this.tracks.delete(id);
  }

  /** Device-clock ms at which the bus passed `stopDistM` of the trajeto, or null. */
  passedAt(id: string, trajetoId: string, stopDistM: number): number | null {
    const list = this.tracks.get(id) ?? [];
    for (let i = list.length - 1; i > 0; i--) {
      const a = list[i - 1]!;
      const b = list[i]!;
      if (a.trajetoId !== trajetoId || b.trajetoId !== trajetoId) continue;
      if (a.distM > stopDistM || b.distM < stopDistM || b.distM <= a.distM) continue;
      if (b.t - a.t > MAX_GAP_MS) return null;
      return a.t + ((b.t - a.t) * (stopDistM - a.distM)) / (b.distM - a.distM);
    }
    return null;
  }
}
