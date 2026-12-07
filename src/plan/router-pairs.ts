/**
 * Joins the labels of router-search.ts cannot answer, from the boardings near the origin:
 * - `linePairs`, two-bus trips: the best way to ride each pair of lines. The labels keep only the
 *   cheapest continuation per stop, which hides every other second line.
 * - `throughRides`, one bus past the end of its trajeto: staying aboard where the line turns around.
 */
import { forEachStopWithin } from './index-build';
import type { RideSpec } from './router-build';
import { straightRadius, walkSeconds } from './router-search';
import { ensureRide, localPos, rideAt, scanLength, waitAt, type QueryCtx } from './router-time';

export interface Boarding {
  k: number;
  stop: number;
  /** Ranking cost of standing aboard at k, minus the ride seconds at k. */
  base: number;
}

interface LinePair {
  cost: number;
  t1: number;
  k1: number;
  j1: number;
  /** Flat stop-position where the second ride boards. */
  g2: number;
}

/** Boardings within walking reach of the origin, per trajeto, in stop order. */
export function boardingsNear(
  ctx: QueryCtx,
  origin: { x: number; y: number },
  maxWalkM: number,
): Map<number, Boarding[]> {
  const ix = ctx.ix;
  const out = new Map<number, Boarding[]>();
  forEachStopWithin(ix, origin.x, origin.y, straightRadius(ctx, maxWalkM), (s, d) => {
    const walkS = walkSeconds(ctx, d);
    for (let q = ix.spStart[s]!; q < ix.spStart[s + 1]!; q++) {
      const g = ix.spPos[q]!;
      const t = ix.posTraj[g]!;
      const k = g - ix.trajStart[t]!;
      const { n } = scanLength(ix, t);
      if (k >= n - 1) continue;
      ensureRide(ctx, t);
      const w = waitAt(ctx, t, k, ctx.depLocalS + walkS);
      if (w === Infinity) continue;
      const b = { k, stop: s, base: walkS * ctx.p.walkReluctance + w - rideAt(ctx, t, n, k) };
      const list = out.get(t);
      if (list) list.push(b);
      else out.set(t, [b]);
    }
  });
  for (const list of out.values()) list.sort((a, b) => a.k - b.k);
  return out;
}

/** The best ride through the turn-around of each line that has one (`SchedView.through`). */
export function throughRides(ctx: QueryCtx, near: ReadonlyMap<number, Boarding[]>): RideSpec[] {
  const ix = ctx.ix;
  const out: RideSpec[] = [];
  for (const [t, boardings] of near) {
    const t2 = ctx.sched?.through[t] ?? -1;
    if (t2 < 0) continue;
    ensureRide(ctx, t2);
    const from = boardings.reduce((m, b) => (b.base < m.base ? b : m));
    const { n } = scanLength(ix, t2);
    let best = { cost: Infinity, j: -1 };
    for (let j = 1; j < n; j++) {
      const y = ix.rideStop[ix.trajStart[t2]! + j]!;
      if (y < 0 || y === from.stop) continue;
      const cost = rideAt(ctx, t2, n, j) + ix.scratch.egress[y]!;
      if (cost < best.cost) best = { cost, j };
    }
    if (best.j > 0)
      out.push({ t, k: from.k, j: scanLength(ix, t).n - 1, then: { t: t2, j: best.j } });
  }
  return out;
}

/** Ride chains, one per pair of lines (`computeLabels` first: it fills `finish`). */
export function linePairs(ctx: QueryCtx, near: ReadonlyMap<number, Boarding[]>): RideSpec[][] {
  const ix = ctx.ix;
  const { finish, finishAlight } = ix.scratch;
  const { trajLine, lineCount } = ix;
  const fixed = ctx.p.minTransferS + ctx.p.transferPenaltyS;
  const walkCostPerM = walkSeconds(ctx, 1) * ctx.p.walkReluctance;
  const best = new Map<number, LinePair>();

  for (const [t1, boardings] of near) {
    const { n } = scanLength(ix, t1);
    const a = ix.trajStart[t1]!;
    const line1 = trajLine[t1]!;
    const join = (z: number, cost: number, k1: number, j1: number) => {
      for (let q = ix.spStart[z]!; q < ix.spStart[z + 1]!; q++) {
        const g2 = ix.spPos[q]!;
        const total = cost + finish[g2]!;
        if (total === Infinity) continue;
        const line2 = trajLine[ix.posTraj[g2]!]!;
        if (line2 === line1) continue;
        const key = line1 * lineCount + line2;
        const cur = best.get(key);
        if (!cur) best.set(key, { cost: total, t1, k1, j1, g2 });
        else if (total < cur.cost) {
          cur.cost = total;
          cur.t1 = t1;
          cur.k1 = k1;
          cur.j1 = j1;
          cur.g2 = g2;
        }
      }
    };
    let next = 0;
    let from: Boarding | null = null;
    const end = ix.circular[t1] ? boardings[boardings.length - 1]!.k + n - 2 : n - 1;
    for (let j = boardings[0]!.k + 1; j <= end; j++) {
      while (next < boardings.length && boardings[next]!.k < j) {
        const b = boardings[next++]!;
        if (!from || b.base < from.base) from = b;
      }
      const y = ix.rideStop[a + localPos(n, j)]!;
      // A loop ride ends before it comes back to where it boarded.
      if (!from || y < 0 || y === from.stop || (j >= n && j > from.k + n - 2)) continue;
      const atY = from.base + rideAt(ctx, t1, n, j) + fixed;
      join(y, atY, from.k, j);
      for (let i = ix.trStart[y]!; i < ix.trStart[y + 1]!; i++)
        join(ix.trStop[i]!, atY + ix.trDistM[i]! * walkCostPerM, from.k, j);
    }
  }

  return [...best.values()].map((p) => {
    const t2 = ix.posTraj[p.g2]!;
    return [
      { t: p.t1, k: p.k1, j: p.j1 },
      { t: t2, k: p.g2 - ix.trajStart[t2]!, j: finishAlight[p.g2]! },
    ];
  });
}
