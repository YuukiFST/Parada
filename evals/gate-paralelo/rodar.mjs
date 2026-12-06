#!/usr/bin/env node
// Gate em série (`pnpm check:passos`, a cadeia `a && b`) × em paralelo (`node gate.mjs`) neste
// projeto (decisão 0042 do toolkit). Paridade: mesma saída (as linhas, sem tempos nem cores) e mesmo
// código de saída, na árvore como está e com os defeitos plantados de evals/lib/arvore.mjs. Tempo:
// 5 rodadas intercaladas na árvore como está. Saída em evals/gate-paralelo/saida.md.
//
// Uso: node evals/gate-paralelo/rodar.mjs [rodadas=5]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyTree, plant, removeTree, ROOT, run } from '../lib/arvore.mjs';
import { fmt, resumo, veredito } from '../lib/medir.mjs';

const ROUNDS = Number(process.argv[2] ?? 5);
const OUT = path.join(ROOT, 'evals', 'gate-paralelo', 'saida.md');
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const chain = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts[
  'check:passos'
];

// The temp copy links node_modules by junction; pnpm's pre-run dependency check would try to
// reinstall there. The real tree has no such step to skip (its node_modules is in sync).
process.env.npm_config_verify_deps_before_run = 'false';
const serial = (cwd) =>
  run(pnpm, ['--config.verify-deps-before-run=false', '-s', 'run', 'check:passos'], cwd);
const parallel = (cwd) => run(process.execPath, ['gate.mjs'], cwd);
// Normalise what legitimately differs between runs: timings, temp paths, pnpm's own lines (the
// `$ cmd` echo of nested scripts and the failure banner) and vitest's per-run worker statistics.
const norm = (out, cwd) =>
  out
    .split(cwd)
    .join('<raiz>')
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/\d+(\.\d+)?\s?(ms|s)\b/g, '<t>')
        .replace(/\b\d{2}:\d{2}:\d{2}\b/g, '<hora>')
        .trimEnd(),
    )
    .filter(
      (l) =>
        l &&
        !/ELIFECYCLE|Command failed with exit code|^\$ |^\s*(Duration|Isolate|Start at)\b|workers across files/.test(
          l,
        ),
    )
    .join('\n');

const md = ['# Gate em série × em paralelo', ''];
md.push(
  `Rodado em ${new Date().toISOString()} por \`node evals/gate-paralelo/rodar.mjs\` (${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos, ${os.platform()}).`,
  `Cadeia \`check:passos\`: \`${chain}\`.`,
  '',
);
let ok = true;
for (const [label, planted] of [
  ['árvore como está', false],
  ['com os defeitos plantados', true],
]) {
  const dir = copyTree('gate');
  try {
    if (planted) plant(dir);
    const a = serial(dir);
    const b = parallel(dir);
    // Each channel on its own: a terminal interleaves them, a capture cannot tell their order.
    const same =
      norm(a.stdout, dir) === norm(b.stdout, dir) &&
      norm(a.stderr, dir) === norm(b.stderr, dir) &&
      a.status === b.status;
    ok &&= same;
    md.push(
      `## ${label}`,
      '',
      `- série: saída ${a.status}; paralelo: saída ${b.status}; texto ${same ? '**igual**' : '**diferente**'}.`,
      '',
    );
    if (!same)
      md.push(
        '```diff',
        ...norm(a.out, dir)
          .split('\n')
          .map((l) => `- ${l}`)
          .slice(0, 80),
        ...norm(b.out, dir)
          .split('\n')
          .map((l) => `+ ${l}`)
          .slice(0, 80),
        '```',
        '',
      );
  } finally {
    removeTree(dir);
  }
}
const dir = copyTree('gate-tempo');
try {
  const t = { serial: [], parallel: [] };
  for (let r = 0; r < ROUNDS; r++) {
    for (const v of r % 2 ? ['parallel', 'serial'] : ['serial', 'parallel'])
      t[v].push((v === 'serial' ? serial(dir) : parallel(dir)).ms);
  }
  const a = resumo(t.serial);
  const b = resumo(t.parallel);
  const v = veredito(a, b);
  md.push('## tempo (árvore como está)', '', `- série: ${fmt(a)}`, `- paralelo: ${fmt(b)}`);
  md.push(
    `- veredito: ${v === 'b' ? `paralelo mais rápido, faixas separadas (${(a.median / b.median).toFixed(1)}×)` : v === 'a' ? 'série mais rápida, faixas separadas' : 'empate'}`,
    '',
  );
  md.push(
    `**Adotar o paralelo:** ${ok && v === 'b' ? 'sim' : `não — ${!ok ? 'saída diferente' : 'sem ganho com faixas separadas'}`}.`,
    '',
  );
} finally {
  removeTree(dir);
}
fs.writeFileSync(OUT, md.join('\n'));
console.log(md.join('\n'));
