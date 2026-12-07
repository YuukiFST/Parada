/**
 * "Ritmo de agora": per road stretch, how many buses drove it in the last 30 min and their median
 * time. A stretch nobody drove in that time has no entry. Only buses that report a line count:
 * following the others costs more than a whole invocation may use (coletor/README.md).
 */
import type { Roads } from './rede';
import type { Traversal } from './trilhas';

export const WINDOW_S = 30 * 60;

export const inWindow = (list: readonly Traversal[], at: number): Traversal[] =>
  list.filter(([, exit]) => exit > at - WINDOW_S);

// Sort key: stretch, then seconds. Plain numbers sort natively.
const SECONDS = 4096;

/** `[stretch number, traversals, median seconds]` */
function paceRows(traversals: readonly Traversal[]): [number, number, number][] {
  const keys = new Float64Array(traversals.length);
  for (const [k, [stretch, , seconds]] of traversals.entries())
    keys[k] = stretch * SECONDS + Math.min(seconds, SECONDS - 1);
  keys.sort();
  const rows: [number, number, number][] = [];
  for (let start = 0; start < keys.length;) {
    const stretch = Math.floor(keys[start]! / SECONDS);
    let end = start + 1;
    while (end < keys.length && keys[end]! < (stretch + 1) * SECONDS) end++;
    const n = end - start;
    const middle = keys[start + ((n - 1) >> 1)]! + keys[start + (n >> 1)]!;
    rows.push([stretch, n, Math.round(middle / 2 - stretch * SECONDS)]);
    start = end;
  }
  return rows;
}

/** The published text, read by functions/api/ritmo.ts. */
export const paceText = (roads: Roads, at: number, traversals: readonly Traversal[]): string =>
  JSON.stringify({ v: roads.version, ate: at, trechos: paceRows(traversals) });
