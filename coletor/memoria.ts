/**
 * The line memory the collector keeps for /api/memoria: each bus's last reported line, and, for a
 * bus that now comes without one, how far it has gone along that line's trajetos since.
 * Matching is the engine's (`matchCore`, src/engine/params.ts). Reading the metres as a line is the
 * engine's decision, not this module's.
 */
import type { Sentido, Trajeto, VehicleFix } from '../src/core/types';
import { getGeom } from '../src/engine/geometry';
import { matchCore } from '../src/engine/match';
import { MATCH_AHEAD_SLACK_M, MATCH_MAX_SPEED_MPS, MATCH_MIN_AHEAD_M } from '../src/engine/params';
import { movementBearing } from '../src/engine/state';
import { MEMORY_MAX_AGE_MS, type CollectedMemory } from '../src/realtime/memoria';
import { serviceDay } from './banco';
import { oldFix, toFix } from './posicao';
import type { Position } from './minuto';
import type { Roads } from './rede';

/** A bus silent for longer starts over, as its trail does (coletor/trilhas.ts). */
const FORGET_S = 600;
const E6 = 1e6;

/**
 * An unlabelled bus being followed: its last position, and per trajeto of its remembered line (in
 * `trajetoIds` order, so only valid for one network) the furthest metre reached, -1 when off it,
 * and the metres gone forward without leaving it.
 */
export type Follow = [
  id: string,
  line: string,
  lat: number,
  lng: number,
  t: number,
  on: [reachedM: number, followedM: number][],
];

/** `serviceDay` takes minutes; positions are timed in seconds. */
const dayOf = (epochS: number): string => serviceDay(epochS / 60);

function step(
  trajeto: Trajeto,
  [reachedM, followedM]: [number, number],
  fix: VehicleFix,
  dtS: number,
): [number, number] {
  const geom = getGeom(trajeto);
  if (reachedM >= 0) {
    const aheadM = Math.max(MATCH_MIN_AHEAD_M, dtS * MATCH_MAX_SPEED_MPS + MATCH_AHEAD_SLACK_M);
    const m = matchCore(geom, fix, { prevDistM: reachedM, aheadM, expectedDistM: null });
    // Counting from the furthest metre, so GPS jitter of a standing bus never adds up.
    if (m && !m.restart)
      return [Math.max(reachedM, m.distM), followedM + Math.max(0, m.distM - reachedM)];
  }
  // First position, or off the trajeto, behind or past it: count again from here.
  const fresh = matchCore(geom, fix, { prevDistM: null, aheadM: 0, expectedDistM: null });
  return [fresh?.distM ?? -1, 0];
}

/** The most metres followed on one trajeto, and its direction: none when two directions tie. */
function furthest(trajetos: readonly Trajeto[], on: Follow[5]): [number, Sentido | undefined] {
  const metres = Math.max(...on.map(([, m]) => m));
  const ways = new Set(trajetos.filter((_, k) => on[k]?.[1] === metres).map((t) => t.sentido));
  return [Math.round(metres), ways.size === 1 ? [...ways][0] : undefined];
}

/**
 * Learns the lines of this minute's new positions into `memory` and advances the buses that came
 * without one. Writes each followed bus's metres as the entry's 4th field, their direction as the
 * 5th, and returns the follows to keep. Only a line reported on the same service day is followed.
 */
export function remember(
  roads: Roads,
  memory: CollectedMemory,
  stored: readonly Follow[],
  positions: readonly Position[],
  at: number,
): Follow[] {
  const follows = new Map(stored.map((f) => [f[0], f]));
  for (const p of positions) {
    if (p.line !== null) {
      memory.m[p.id] = [p.line, p.headsign, p.t];
      follows.delete(p.id);
      continue;
    }
    const entry = memory.m[p.id];
    const line = entry && roads.network.lineById.get(entry[0]);
    if (!line || dayOf(entry[2]) !== dayOf(p.t)) continue;
    const found = follows.get(p.id);
    const before = found && found[1] === line.id && p.t - found[4] <= FORGET_S ? found : null;
    const prev = before && oldFix(p.id, before[2] / E6, before[3] / E6, before[4]);
    // The movement tells the direction better than the feed's heading, whose convention varies.
    const raw = toFix(p);
    const fix = { ...raw, headingDeg: prev ? movementBearing(prev, raw) : null };
    const dtS = before ? p.t - before[4] : 0;
    follows.set(p.id, [
      p.id,
      line.id,
      Math.round(p.lat * E6),
      Math.round(p.lng * E6),
      p.t,
      line.trajetoIds.map((id, k) =>
        step(roads.network.trajetoById.get(id)!, before?.[5][k] ?? [-1, 0], fix, dtS),
      ),
    ]);
  }
  const kept = [...follows.values()].filter(
    (f) => at - f[4] <= FORGET_S && dayOf(f[4]) === dayOf(at),
  );
  const followed = new Map(
    kept.map((f) => {
      const ids = roads.network.lineById.get(f[1])?.trajetoIds ?? [];
      const trajetos = ids.map((id) => roads.network.trajetoById.get(id)!);
      return [f[0], furthest(trajetos, f[5])];
    }),
  );
  for (const [id, [line, pattern, seen]] of Object.entries(memory.m)) {
    if ((at - seen) * 1000 > MEMORY_MAX_AGE_MS) {
      delete memory.m[id];
      continue;
    }
    const [metres, way] = followed.get(id) ?? [0, undefined];
    // `<= 0` also drops a line with no trajeto, whose Math.max() of nothing is -Infinity.
    memory.m[id] =
      metres <= 0
        ? [line, pattern, seen]
        : way
          ? [line, pattern, seen, metres, way]
          : [line, pattern, seen, metres];
  }
  memory.at = at;
  return kept;
}
