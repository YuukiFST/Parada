/**
 * Derives the committed line labels of the night recording from the local, git-ignored
 * competitor recording (operator trip assignments), keeping bus fleet numbers, timestamps and
 * line labels only:
 *
 *   node scripts/eval/labels.ts            reads  fixtures/live/2026-12-05-noite/competitor.ndjson
 *                                          writes fixtures/live/2026-12-05-noite/labels.json
 *
 * labels.json:
 *   snaps  server instants (ms, competitor `geradoEm`) of the joined snapshots
 *   buses  fleet number → runs [lineNumber, 'i' | 'v', tripStartMs, snapshot indices]
 *   flapping  the same, for buses left out of the score (label switches line 4+ times)
 *
 * Only fixes younger than 180 s at the snapshot are kept (a bus silent longer is not "running"
 * for the comparison). tripStartMs = fix time − the trip's elapsed time (`tempoViagem`), rounded
 * to the second: the instant the operator's system opened the trip.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '../../fixtures/live/2026-12-05-noite');
const FRESH_MS = 180_000;

/** The fields read from one competitor vehicle record (Cittati "sinótico" shape). */
interface CompVehicle {
  prefixoVeiculo: string | number;
  dataTransmissao: string;
  sinotico?: { numeroLinha?: string; sentidoTrajeto?: string; tempoViagem?: string };
}

const rows = readFileSync(join(dir, 'competitor.ndjson'), 'utf8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as { payload?: { geradoEm?: string; data?: CompVehicle[] } })
  .filter((r) => r.payload?.data && r.payload.geradoEm)
  .map((r) => ({ T: Date.parse(r.payload!.geradoEm!), data: r.payload!.data! }))
  .sort((a, b) => a.T - b.T);

const hms = (s: string): number => {
  const [h, m, x] = s.split(':').map(Number);
  return ((h ?? 0) * 3600 + (m ?? 0) * 60 + (x ?? 0)) * 1000;
};

type Run = [string, 'i' | 'v', number, number[]];
const buses: Record<string, Run[]> = {};
rows.forEach(({ T, data }, i) => {
  for (const v of data) {
    const s = v.sinotico;
    if (!s?.numeroLinha) continue;
    const tx = Date.parse(v.dataTransmissao);
    if (!(T - tx <= FRESH_MS)) continue;
    const sentido = s.sentidoTrajeto === 'ida' ? 'i' : 'v';
    const start = Math.round((tx - hms(String(s.tempoViagem ?? '0:0:0'))) / 1000) * 1000;
    const runs = (buses[String(v.prefixoVeiculo)] ??= []);
    const last = runs.at(-1);
    // Same trip when line and direction match and the start moved less than 2 min (jitter of
    // the operator's elapsed-time clock); otherwise a new trip.
    if (
      last &&
      last[0] === s.numeroLinha &&
      last[1] === sentido &&
      Math.abs(last[2] - start) < 120_000
    )
      last[3].push(i);
    else runs.push([s.numeroLinha, sentido, start, [i]]);
  }
});

// Label QA: a bus whose operator line switches 4 or more times in 15 min (4102 flips between
// 605 and 609 every few snapshots, with overlapping trip starts) is two records merged upstream,
// not ground truth for either line: it is kept out of `buses` and listed in `flapping`.
const FLAP_SWITCHES = 4;
const flapping: Record<string, Run[]> = {};
for (const [pref, runs] of Object.entries(buses)) {
  const seq = runs
    .flatMap((r) => r[3].map((i) => [i, r[0]] as const))
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
  let switches = 0;
  for (let k = 1; k < seq.length; k++) if (seq[k] !== seq[k - 1]) switches++;
  if (switches >= FLAP_SWITCHES) {
    flapping[pref] = runs;
    delete buses[pref];
  }
}

const out = {
  about:
    'Operator trip assignments seen on the night of 2026-12-05 (23:12-23:28 Cuiabá), derived by scripts/eval/labels.ts; fleet numbers, instants and line labels only.',
  snaps: rows.map((r) => r.T),
  buses,
  flapping,
};
writeFileSync(join(dir, 'labels.json'), `${JSON.stringify(out)}\n`);
const n = Object.values(buses).reduce((a, r) => a + r.reduce((b, x) => b + x[3].length, 0), 0);
console.log(
  `labels.json: ${rows.length} snapshots, ${Object.keys(buses).length} buses, ${n} bus-snapshots; flapping (left out): ${Object.keys(flapping).join(', ') || 'none'}`,
);
