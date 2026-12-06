/**
 * Track 1A (shared). The lines serving a stop as small dark plates on a stop row's meta line:
 * sorted by number, at most 5 (4 below 360 px wide), then "+N"; one accessible sentence
 * ("Linhas 024, 107, 213, 301, 308 e mais 8"). From data already on the phone, no request.
 * docs/design/r4/LACUNAS-PONTOOS.md, 3.d.
 */
import type { Network } from '../core/types';
import { network } from '../state/app';

/** Natural order of public line numbers: 004 before 040, 9xx before A02. */
export const byLineNumber = (a: string, b: string): number =>
  a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });

/** Line numbers serving these trajetos, deduplicated and in natural order. */
export function lineNumbersOf(net: Network, trajetoIds: readonly string[]): string[] {
  const out = new Set<string>();
  for (const t of trajetoIds) {
    const lineId = net.trajetoById.get(t)?.lineId;
    const numero = lineId ? net.lineById.get(lineId)?.numero : undefined;
    if (numero) out.add(numero);
  }
  return [...out].sort(byLineNumber);
}

/** "024, 107 e 213"; "024, 107, 213, 301, 308 e mais 8" past `shown`. */
export function linesSentence(nums: readonly string[], shown: number): string {
  if (nums.length === 1) return `Linha ${nums[0]}`;
  const head = nums.slice(0, shown);
  const rest = nums.length - head.length;
  if (rest > 0) return `Linhas ${head.join(', ')} e mais ${rest}`;
  return `Linhas ${head.slice(0, -1).join(', ')} e ${head[head.length - 1]}`;
}

export function LineChips({
  trajetoIds,
  max,
}: {
  /** `stop.trajetoIds`. */
  trajetoIds: readonly string[];
  /** Plates before "+N"; default 5, or 4 on screens narrower than 360 px. */
  max?: number;
}) {
  const net = network.value;
  if (!net) return null;
  const nums = lineNumbersOf(net, trajetoIds);
  if (!nums.length) return null;
  const limit = max ?? (typeof innerWidth === 'number' && innerWidth < 360 ? 4 : 5);
  const shown = nums.slice(0, limit);
  const rest = nums.length - shown.length;
  return (
    <span class="line-chips">
      <span class="sr-only">{linesSentence(nums, limit)}</span>
      <span class="line-chips-row" aria-hidden="true" translate={false}>
        {shown.map((n) => (
          <span key={n} class="line-chip num">
            {n}
          </span>
        ))}
        {rest > 0 && <span class="line-chips-more num">+{rest}</span>}
      </span>
    </span>
  );
}
