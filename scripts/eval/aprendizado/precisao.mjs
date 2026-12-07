/**
 * Precision of the line-unknown matching, on two references:
 * by day, buses whose line is known but hidden from the matching; at night, when the feed gives no
 * line at all, the operator's own assignments (fixtures/live/2026-12-05-noite/labels.json).
 *
 *   node scripts/eval/aprendizado/precisao.mjs
 */
import './hooks.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { scoreAgainstLabels, scoreHiddenLine } = await import('./precisao.ts');
const { ROOT, loadNetwork } = await import('./rede.ts');

const LIVE = join(ROOT, 'fixtures/live');
const net = loadNetwork();

function report(title, s) {
  const share = s.checked ? ((100 * s.right) / s.checked).toFixed(1) : '?';
  console.log(
    `${title}: certos ${s.right} de ${s.checked} (${share} %); sem referência ${s.unchecked}`,
  );
  for (const w of s.wrong.slice(0, 5)) console.log(`  errado: ${w}`);
}

for (const file of ['vehicles-2026-12-05.ndjson', 'vehicles-2026-12-05-b.ndjson'])
  report(`${file}, linha escondida`, scoreHiddenLine(net, join(LIVE, file)));

const night = join(LIVE, '2026-12-05-noite');
const labels = JSON.parse(readFileSync(join(night, 'labels.json'), 'utf8'));
report(
  'noite, linha da operadora',
  scoreAgainstLabels(net, join(night, 'upstream.ndjson'), labels),
);
