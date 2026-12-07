/**
 * What a rider sees right after opening the app, against the engine that has followed the fleet:
 * the same arrivals for every column, by real lead (the windows of replay.ts).
 */
import {
  createEngine,
  createFeedSteps,
  dayTypeAt,
  pacePriorFor,
  parsePayload,
  world,
} from './app.ts';
import { MISS_SEC } from './metrics.ts';
import { pairsOf, quantile, share } from './pares.ts';
import { opened, today } from './predictors.ts';
import { listRecordings, records } from './stream.ts';

const { net } = world;
export const OPEN_SECONDS = [0, 16, 32, 60] as const;
const LEADS = [
  { label: '2min', lo: 90, hi: 150 },
  { label: '5min', lo: 240, hi: 360 },
  { label: '10min', lo: 540, hi: 660 },
  { label: '10a20min', lo: 600, hi: 1200 },
] as const;

/** The model a phone keeps after following the whole of these recordings. */
async function savedModel(paths: readonly string[]): Promise<string> {
  const nextStep = createFeedSteps(parsePayload);
  const engine = createEngine(net);
  for await (const line of records(await listRecordings(paths))) {
    const step = nextStep(line);
    if (!step) continue;
    engine.setPacePrior(pacePriorFor(net, net.tripMinByTrajeto, dayTypeAt(step.T)));
    if (step.snapshot) engine.ingestSnapshot(step.snapshot);
    else {
      engine.remove(step.removals);
      engine.ingest(step.upserts);
    }
  }
  return engine.exportModel();
}

export interface OpenRow {
  predictor: string;
  lead: string;
  n: number;
  trips: number;
  p50: number;
  p90: number;
  /** Shares of buses that came before the predicted time, and a minute or more before. */
  early: number;
  missed: number;
}

/** `groups` are scored apart and summed: each is one timeline. */
export async function openRows(
  groups: readonly (readonly string[])[],
  saved?: string,
): Promise<{ rows: OpenRow[]; modelBytes: number }> {
  const model = saved === undefined ? undefined : await savedModel([saved]);
  const predictors = [
    today,
    ...OPEN_SECONDS.map((s) => opened(s)),
    ...(model ? OPEN_SECONDS.map((s) => opened(s, model)) : []),
  ];
  const pairs = [];
  for (const g of groups) pairs.push(...(await pairsOf(g, predictors)));
  const paired = pairs.filter((p) => p.said.every((s) => s !== null));
  const rows = LEADS.flatMap(({ label, lo, hi }) => {
    const list = paired.filter((p) => p.real >= lo && p.real <= hi);
    return predictors.map(({ name }, i): OpenRow => {
      const err = list.map((p) => p.said[i]! - p.real);
      return {
        predictor: name,
        lead: label,
        n: list.length,
        trips: new Set(list.map((p) => p.trip)).size,
        p50: Math.round(quantile(err.map(Math.abs), 0.5)),
        p90: Math.round(quantile(err.map(Math.abs), 0.9)),
        early: share(err, (e) => e > 0),
        missed: share(err, (e) => e >= MISS_SEC),
      };
    });
  });
  return { rows, modelBytes: model?.length ?? 0 };
}

const pct = (x: number): string => `${(100 * x).toFixed(1)}%`.padStart(7);

export function openText(rows: readonly OpenRow[]): string {
  const out = ['mesmas chegadas em todas as linhas, pela antecedência real; erro em s'];
  for (const { label } of LEADS) {
    const list = rows.filter((r) => r.lead === label);
    out.push(
      `\n${label}: ${list[0]!.n} previsões, ${list[0]!.trips} viagens`,
      '                            p50   p90   antes  ≥1 min',
      ...list.map(
        (r) =>
          `  ${r.predictor.padEnd(24)}${String(r.p50).padStart(5)} ${String(r.p90).padStart(5)} ${pct(r.early)} ${pct(r.missed)}`,
      ),
    );
  }
  return out.join('\n');
}

/** What the ratchet reads (`pnpm eval:previsoes --abertura --json`). */
export function openMetrics(rows: readonly OpenRow[]): Record<string, number> {
  const open = rows.filter((r) => r.predictor === opened(0).name);
  return Object.fromEntries(
    open
      .filter((r) => r.lead !== '10a20min')
      .flatMap((r) => [
        [`eta_open_${r.lead}_p90_s`, r.p90],
        [`eta_open_${r.lead}_missed_pct`, Math.round(1000 * r.missed) / 10],
      ]),
  );
}
