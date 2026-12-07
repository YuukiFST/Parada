/**
 * Round-based search backwards from the destination (RAPTOR rounds without full timetables).
 *
 * Round r gives, for every stop, the best ranking cost of reaching the destination when standing
 * at that stop with up to r+1 rides left (`board[r]`), and after alighting there with a transfer
 * then up to r+1 rides (`xfer[r]`). Rides go only forward along a trajeto's stop order; loop
 * trajetos are scanned twice so a ride may pass the terminal. The forward pass from the origin's
 * stops (router.ts, router-stops.ts) reads these labels.
 */
import { forEachStopWithin } from './index-build';
import { ensureRide, localPos, rideAt, scanLength, waitAt, type QueryCtx } from './router-time';

export function walkSeconds(ctx: QueryCtx, straightM: number): number {
  return (straightM * ctx.walk.detourFactor) / ctx.walk.speedMps;
}

/** Straight-line radius whose walking estimate stays within `maxWalkM`. */
export function straightRadius(ctx: QueryCtx, maxWalkM: number): number {
  return maxWalkM / ctx.walk.detourFactor;
}

/** Guess of the local second the rider reaches stop s (only picks the hour of a later leg). */
function reachGuess(ctx: QueryCtx, s: number): number {
  const d = Math.hypot(ctx.ix.sx[s]! - ctx.fromX, ctx.ix.sy[s]! - ctx.fromY);
  return ctx.depLocalS + d / ctx.p.doorToStopMps;
}

/**
 * Fill the scratch labels for a destination at local (x, y). Returns the number of stops within
 * walking reach of the destination.
 */
export function computeLabels(
  ctx: QueryCtx,
  toX: number,
  toY: number,
  maxWalkM: number,
  rides: number,
): number {
  const ix = ctx.ix;
  const sc = ix.scratch;
  sc.egress.fill(Infinity);
  sc.finish.fill(Infinity);
  for (const b of sc.board) b.fill(Infinity);
  for (const x of sc.xfer) x.fill(Infinity);
  let egressCount = 0;
  forEachStopWithin(ix, toX, toY, straightRadius(ctx, maxWalkM), (s, d) => {
    sc.egress[s] = walkSeconds(ctx, d) * ctx.p.walkReluctance;
    egressCount++;
  });
  if (egressCount === 0) return 0;
  for (let r = 0; r < rides; r++) {
    scanRound(ctx, r);
    if (r + 1 < rides) transferRound(ctx, r);
  }
  return egressCount;
}

/** Cost after alighting at s with `r` rides already counted: walk to the destination or transfer. */
export function afterAlight(ctx: QueryCtx, r: number, s: number): number {
  const sc = ctx.ix.scratch;
  const e = sc.egress[s]!;
  return r === 0 ? e : Math.min(e, sc.xfer[r - 1]![s]!);
}

function scanRound(ctx: QueryCtx, r: number): void {
  const ix = ctx.ix;
  const sc = ix.scratch;
  const board = sc.board[r]!;
  const boardPos = sc.boardPos[r]!;
  const boardAlight = sc.boardAlight[r]!;
  for (let t = 0; t < ix.trajetos.length; t++) {
    const a = ix.trajStart[t]!;
    const { n, len } = scanLength(ix, t);
    if (n < 2) continue;
    ensureRide(ctx, t);
    let best = Infinity;
    let bestI = -1;
    let bestStop = -1;
    for (let i = len - 1; i >= 0; i--) {
      const pos = localPos(n, i);
      const s = ix.rideStop[a + pos]!;
      if (s < 0) continue;
      const ride = rideAt(ctx, t, n, i);
      if (best < Infinity && bestStop !== s && pos < n - 1) {
        const w = waitAt(ctx, t, pos, reachGuess(ctx, s));
        const c = best - ride + w;
        if (r === 0 && c < sc.finish[a + pos]!) {
          sc.finish[a + pos] = c;
          sc.finishAlight[a + pos] = bestI - (i - pos);
        }
        if (c < board[s]!) {
          board[s] = c;
          boardPos[s] = a + pos;
          boardAlight[s] = bestI - (i - pos);
        }
      }
      const v = afterAlight(ctx, r, s);
      if (v < Infinity && v + ride < best) {
        best = v + ride;
        bestI = i;
        bestStop = s;
      }
    }
  }
}

function transferRound(ctx: QueryCtx, r: number): void {
  const ix = ctx.ix;
  const sc = ix.scratch;
  const board = sc.board[r]!;
  const xfer = sc.xfer[r]!;
  const xferTo = sc.xferTo[r]!;
  const fixed = ctx.p.minTransferS + ctx.p.transferPenaltyS;
  for (let z = 0; z < board.length; z++) {
    const bz = board[z]!;
    if (bz === Infinity) continue;
    if (bz + fixed < xfer[z]!) {
      xfer[z] = bz + fixed;
      xferTo[z] = z;
    }
    for (let k = ix.trStart[z]!; k < ix.trStart[z + 1]!; k++) {
      const y = ix.trStop[k]!;
      const c = bz + fixed + walkSeconds(ctx, ix.trDistM[k]!) * ctx.p.walkReluctance;
      if (c < xfer[y]!) {
        xfer[y] = c;
        xferTo[y] = z;
      }
    }
  }
}
