import { describe, expect, it } from 'vitest';
import type { VehicleFix } from '../core/types';
import { createEngine } from './index';
import { buildSimNetwork, canonicalShapes, simulate } from './sim';

// A wall-clock check: it runs only in the perf ratchet (PARADA_TIMING=1, .perf/measure/engine.mjs),
// on an idle machine, where views_450_ms is also ratcheted. In the parallel unit run the other test
// files share the CPU and views() measured 0.85–0.93 ms against 0.34 ms alone (docs/design/review/
// r3-fechamento.md, step 4), so the 1 ms limit failed on contention, not on the code.
describe.runIf(import.meta.env.PARADA_TIMING === '1')('engine performance (450 vehicles)', () => {
  const network = buildSimNetwork(canonicalShapes());
  const rec = simulate(network, { seed: 3, busesPerTrajeto: 90, durationS: 900 });
  const fixes = [...rec.fixes].sort((a, b) => a.receivedAt - b.receivedAt);
  const ids = new Set(fixes.map((f) => f.id));

  it('views() averages under 1 ms and 450 ingest calls stay cheap', () => {
    expect(ids.size).toBe(450);
    const engine = createEngine(network);
    const half = rec.startMs + 450_000;
    let i = 0;
    for (; i < fixes.length && fixes[i]!.receivedAt <= half; i++) engine.ingest([fixes[i]!]);

    // Next fix of every vehicle, one ingest call each.
    const next = new Map<string, VehicleFix>();
    for (let j = i; j < fixes.length && next.size < ids.size; j++) {
      if (!next.has(fixes[j]!.id)) next.set(fixes[j]!.id, fixes[j]!);
    }
    const batch = [...next.values()];
    const t0 = performance.now();
    for (const f of batch) engine.ingest([f]);
    const ingestMs = performance.now() - t0;

    let now = half + 60_000;
    for (let k = 0; k < 50; k++) engine.views((now += 16)); // warm-up (JIT)
    const runs = 500;
    const t1 = performance.now();
    for (let k = 0; k < runs; k++) engine.views((now += 16));
    const viewsMs = (performance.now() - t1) / runs;
    console.log(
      `\nperf: views() ${viewsMs.toFixed(3)} ms avg for ${engine.views(now).length} vehicles; ` +
        `${batch.length} ingest calls ${ingestMs.toFixed(2)} ms total\n`,
    );
    expect(engine.views(now)).toHaveLength(450);
    expect(viewsMs).toBeLessThan(1);
    expect(ingestMs).toBeLessThan(50);
  });
});
