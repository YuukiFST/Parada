/** The scoreboard as pt-BR text, and the numbers the pinned check compares. */
import { decide, type Decision, type Verdict } from './decide.ts';
import { HORIZONS, Row, type Cell } from './metrics.ts';
import type { Score } from './run.ts';
import type { Split } from './split.ts';

const pct = (x: number | null | undefined): string =>
  x === null || x === undefined ? '–' : `${(100 * x).toFixed(1)}%`;
const sec = (x: number | null): string => (x === null ? '–' : x.toFixed(0));

const HEAD =
  '                             n viagens   p50   p90  viés  antes ≥1 min depois ≥2 min  já foi  cobert.';

function line(label: string, cell: Cell, coverage?: { n: number; covered: number }): string {
  const s = cell.summary();
  const cols = [
    label.padEnd(24),
    String(s.n).padStart(6),
    String(s.trips).padStart(7),
    sec(s.p50).padStart(5),
    sec(s.p90).padStart(5),
    sec(s.bias).padStart(5),
    pct(s.early).padStart(6),
    pct(s.missed).padStart(6),
    pct(s.late).padStart(13),
    pct(s.gone).padStart(7),
    pct(coverage?.n ? coverage.covered / coverage.n : null).padStart(8),
  ];
  const r = s.range;
  if (r)
    cols.push(
      ` faixa: promete ${pct(r.claimed)}, contém ${pct(r.inside)}, antes dela ${pct(r.before)}, largura ${sec(r.widthSec)} s`,
    );
  return cols.join(' ');
}

const DETAIL = /^(confiança|posição|tela) /;

export function scoreText(score: Score, byLine: boolean): string {
  const out: string[] = [];
  const gaps = Float64Array.from(score.gapsMs).sort();
  const gap = (p: number): string => sec((gaps[Math.floor(p * gaps.length)] ?? NaN) / 1000);
  out.push(
    `${score.responses} respostas, ${(score.spanMs / 60_000).toFixed(1)} min; ${score.arrivals} chegadas reais` +
      (score.arrivals
        ? ` (posições em volta da chegada a ${gap(0.5)}/${gap(0.9)} s, p50/p90)`
        : ''),
    `${score.predictions} previsões na tela; ${score.noTruth} sem verdade no instante, ${score.cut} cortadas pelo fim da gravação`,
  );
  if (score.arrivals === 0) return out.join('\n');
  score.names.forEach((name, i) => {
    const rows = score.rows[i]!;
    out.push('', `${name}: erro em s; viés + = ônibus veio antes do previsto`, HEAD);
    const table = (key: string): void => {
      const row = rows.get(key) ?? new Row();
      const cov = score.coverage[i]!.get(key);
      out.push(line(key, row.all));
      HORIZONS.forEach((h, k) => {
        const cell = row.byHorizon[k]!;
        if (cell.n || cov?.[k]?.n) out.push(line(`  ${h.label}`, cell, cov?.[k]));
      });
    };
    const keys = [...rows.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    const lines = keys.filter((k) => k.startsWith('linha '));
    table('geral');
    for (const k of keys) if (k !== 'geral' && !lines.includes(k) && !DETAIL.test(k)) table(k);
    if (i === 0) for (const k of keys) if (DETAIL.test(k)) table(k);
    if (byLine) for (const k of lines) table(k);
  });
  out.push('', 'desfecho das previsões, pelo que a tela dizia');
  HORIZONS.forEach((h, k) => {
    const o = score.outcomes[k]!;
    const all = Object.values(o).reduce((a, b) => a + b, 0);
    if (all)
      out.push(
        `  ${h.label.padEnd(10)} chegou ${o.chegou}, não veio ${o.nao_veio} (${pct(o.nao_veio / all)}), sumiu ${o.sumiu}, inconclusiva ${o.inconclusiva}, aberta no fim ${o.aberta}`,
      );
  });
  out.push(`  "não veio" soma ${score.noShowTrips.size} viagens`);
  return out.join('\n');
}

const ORDER: Verdict[] = ['vence', 'perde', 'empata', 'poucos dados'];

export function duelText(score: Score, split: Split): string {
  const out = [
    `desafiante ${score.names[1]} contra ${score.names[0]}: ${split.days} dias gravados, divisão por ${split.mode}, ${split.folds.length} testes`,
  ];
  if (split.mode === 'blocos')
    out.push('PROVISÓRIO: treino e teste no mesmo dia. Nenhum resultado abaixo autoriza a troca.');
  const decided = [...score.duels].map(([unit, d]): [string, Decision] => [
    unit,
    decide(d, split.mode),
  ]);
  for (const verdict of ORDER) {
    const units = decided.filter(([, d]) => d.verdict === verdict);
    out.push('', `${verdict} (${units.length})`);
    for (const [unit, d] of units.sort((a, b) => b[1].trips - a[1].trips))
      out.push(
        `  ${unit}: ${d.trips} viagens, ${d.days} dias, erro médio ${d.gain.mean.toFixed(1)} s (limite de 99%: ${Number.isFinite(d.gain.upper) ? d.gain.upper.toFixed(1) : '–'})${d.reasons.length ? `; ${d.reasons.join('; ')}` : ''}`,
      );
  }
  return out.join('\n');
}

/** Per horizon of today's engine: what the committed pin holds. */
export interface PinRow {
  horizon: string;
  n: number;
  p50: number;
  p90: number;
  bias: number;
  early: number;
  missed: number;
  coverage: number;
  noShow: number;
}
export const pinRows = (score: Score): PinRow[] =>
  HORIZONS.flatMap((h, k) => {
    const s = score.rows[0]!.get('geral')?.byHorizon[k]!.summary();
    const c = score.coverage[0]!.get('geral')?.[k];
    const o = score.outcomes[k]!;
    if (!s?.n || !c) return [];
    const r = (x: number): number => Math.round(x * 1000) / 1000;
    return {
      horizon: h.label,
      n: s.n,
      p50: s.p50!,
      p90: s.p90!,
      bias: s.bias!,
      early: r(s.early!),
      missed: r(s.missed!),
      coverage: r(c.n ? c.covered / c.n : 0),
      noShow: r(o.nao_veio / Object.values(o).reduce((a, b) => a + b, 0)),
    };
  });
