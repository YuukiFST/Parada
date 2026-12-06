import { describe, expect, it } from 'vitest';
import { createEngine } from '../index';
import { buildSimNetwork, canonicalShapes, evaluate, formatReport, simulate } from './index';

describe('precision metrics on the deterministic simulator', () => {
  const network = buildSimNetwork(canonicalShapes());
  const rec = simulate(network, { seed: 7 });
  const report = evaluate(rec, (r) => createEngine(r.network));
  console.log(`\n${formatReport(report)}\n`);

  it('matches >= 99% of fixes to the correct pass, never jumping backwards', () => {
    expect(report.matching.fraction).toBeGreaterThanOrEqual(0.99);
    expect(report.matching.backwardJumps).toBe(0);
  });

  it('beats the last-raw-fix baseline p90 by at least 40%', () => {
    expect(report.position.engine.p90).toBeLessThanOrEqual(0.6 * report.position.baseline.p90);
  });

  it('beats the constant-speed ETA baseline at p90', () => {
    for (const b of report.eta) {
      expect(b.engine.n).toBeGreaterThan(50);
      expect(b.engine.p90).toBeLessThan(b.baseline.p90);
    }
  });
});
