#!/usr/bin/env node
// `bun check` × `tsc --noEmit` neste projeto (decisão 0014 do toolkit, refeita em Preact).
//
// Paridade: os erros de tipo (arquivo:linha:código) dos dois nos dois tsconfig do `pnpm typecheck`
// (tsconfig.json com jsxImportSource preact, e tsconfig.node.json), na árvore como está e com os
// defeitos plantados de evals/lib/arvore.mjs. Tempo: 5 rodadas intercaladas na árvore como está.
// Saída em evals/bun-check/saida.md.
//
// Uso: node evals/bun-check/rodar.mjs [rodadas=5]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BUN,
  caught,
  copyTree,
  DEFECTS,
  diffSets,
  plant,
  rel,
  removeTree,
  ROOT,
  run,
} from '../lib/arvore.mjs';
import { fmt, resumo, veredito } from '../lib/medir.mjs';

const ROUNDS = Number(process.argv[2] ?? 5);
const OUT = path.join(ROOT, 'evals', 'bun-check', 'saida.md');
const TSC = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const PROJECTS = ['tsconfig.json', 'tsconfig.node.json'];

// `file(line,col): error TS1234: …` (tsc --pretty false) and `file:line:col - error TS1234: …`.
const ERR = /^(.+?)(?:\((\d+),\d+\)|:(\d+):\d+)(?::| -) error (TS\d+):/;
function parse(out, cwd) {
  const found = [];
  for (const line of out.split(/\r?\n/)) {
    const m = ERR.exec(line.trim());
    if (m) found.push(`${rel(cwd, m[1])}:${m[2] ?? m[3]}:${m[4]}`);
  }
  return [...new Set(found)].sort();
}

const tsc = (cwd) =>
  PROJECTS.map((p) => run(process.execPath, [TSC, '--noEmit', '--pretty', 'false', '-p', p], cwd));
const bunCheck = (cwd) =>
  PROJECTS.map((p) => run(BUN, ['check', '--no-script', '--no-pretty', '--all', '-p', p], cwd));
const findings = (runs, cwd) => [...new Set(runs.flatMap((r) => parse(r.out, cwd)))].sort();
const exitOf = (runs) => runs.map((r) => r.status).join(',');
// The gate reads pass/fail only: tsc exits 2 on type errors, bun check 1.
const passOf = (runs) => runs.map((r) => (r.status === 0 ? 'passa' : 'reprova')).join(',');

const md = ['# `bun check` × `tsc --noEmit`', ''];
const version = run(BUN, ['--revision'], ROOT).out.trim();
const tscVersion = run(process.execPath, [TSC, '--version'], ROOT).out.trim();
md.push(
  `Rodado em ${new Date().toISOString()} por \`node evals/bun-check/rodar.mjs\` (${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos, ${os.platform()}).`,
  `Bun \`${version}\`; ${tscVersion}. Projetos: ${PROJECTS.map((p) => `\`${p}\``).join(' e ')}.`,
  '',
);

let ok = true;
for (const [label, planted] of [
  ['árvore como está', false],
  ['com os defeitos plantados', true],
]) {
  const dir = copyTree('bun-check');
  try {
    if (planted) plant(dir);
    const a = tsc(dir);
    const b = bunCheck(dir);
    const fa = findings(a, dir);
    const fb = findings(b, dir);
    const d = diffSets(fa, fb);
    const parity = d.onlyA.length === 0 && d.onlyB.length === 0 && passOf(a) === passOf(b);
    ok &&= parity;
    md.push(`## ${label}`, '');
    md.push(
      `- tsc: ${fa.length} erros, saída ${exitOf(a)}; bun check: ${fb.length} erros, saída ${exitOf(b)}.`,
    );
    md.push(
      `- iguais ${d.same.length}, só no tsc ${d.onlyA.length}, só no bun check ${d.onlyB.length}: **${parity ? 'paridade' : 'SEM paridade'}**.`,
    );
    if (planted) {
      const want = DEFECTS.filter((x) => x.expect.includes('tipos')).map((x) => x.id);
      md.push(
        `- plantados que são de tipo: ${want.join(', ')}; tsc pegou ${caught(fa).join(', ') || 'nenhum'}; bun check pegou ${caught(fb).join(', ') || 'nenhum'}.`,
      );
    }
    for (const [name, list] of [
      ['só no tsc', d.onlyA],
      ['só no bun check', d.onlyB],
    ]) {
      if (list.length) md.push('', `${name}:`, '', '```', ...list, '```');
    }
    if (fa.length || fb.length)
      md.push(
        '',
        '<details><summary>todos os achados</summary>',
        '',
        '```',
        ...d.same.map((x) => `= ${x}`),
        ...d.onlyA.map((x) => `< ${x}`),
        ...d.onlyB.map((x) => `> ${x}`),
        '```',
        '</details>',
      );
    md.push('');
  } finally {
    removeTree(dir);
  }
}

const dir = copyTree('bun-check-tempo');
try {
  const t = { tsc: [], bun: [] };
  for (let r = 0; r < ROUNDS; r++) {
    const order = r % 2 ? ['bun', 'tsc'] : ['tsc', 'bun'];
    for (const v of order) {
      const runs = v === 'tsc' ? tsc(dir) : bunCheck(dir);
      t[v].push(runs.reduce((s, x) => s + x.ms, 0));
    }
  }
  const a = resumo(t.tsc);
  const b = resumo(t.bun);
  const v = veredito(a, b);
  md.push('## tempo (os dois projetos, em sequência, árvore como está)', '');
  md.push(`- tsc: ${fmt(a)}`, `- bun check: ${fmt(b)}`);
  md.push(
    `- veredito: ${v === 'b' ? `bun check mais rápido, faixas separadas (${(a.median / b.median).toFixed(1)}×)` : v === 'a' ? 'tsc mais rápido, faixas separadas' : 'empate (faixas se sobrepõem)'}`,
    '',
  );
  md.push(
    `**Adotar:** ${ok && v === 'b' ? 'sim — paridade nas duas árvores e mais rápido com faixas separadas' : 'não — ' + (!ok ? 'sem paridade' : 'não é mais rápido com faixas separadas')}.`,
    '',
  );
} finally {
  removeTree(dir);
}
fs.writeFileSync(OUT, md.join('\n'));
console.log(md.join('\n'));
