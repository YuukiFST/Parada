#!/usr/bin/env node
// `bun fmt --check` × `prettier --check` neste projeto (decisão 0015 do toolkit, refeita em Preact).
//
// Os dois leem o .prettierrc.json e o .prettierignore do projeto. Paridade: a lista de arquivos que
// cada um diz precisar de formatação, na árvore como está e com os defeitos plantados; e, para os
// arquivos que os dois aceitam ou reprovam, se a saída formatada é a mesma byte a byte (cada um
// escreve numa cópia, e as cópias são comparadas). Tempo: 5 rodadas intercaladas do --check na
// árvore como está. Saída em evals/bun-fmt/saida.md.
//
// Uso: node evals/bun-fmt/rodar.mjs [rodadas=5]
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
  removeTree,
  ROOT,
  run,
} from '../lib/arvore.mjs';
import { fmt, resumo, veredito } from '../lib/medir.mjs';

const ROUNDS = Number(process.argv[2] ?? 5);
const OUT = path.join(ROOT, 'evals', 'bun-fmt', 'saida.md');
const PRETTIER = path.join(ROOT, 'node_modules', 'prettier', 'bin', 'prettier.cjs');

const files = (out) =>
  [
    ...new Set(
      out
        .split(/\r?\n/)
        .map((l) => l.replace(/^\[warn\]\s*/, '').trim())
        .filter((l) => /^[\w./-]+\.\w+$/.test(l) && !/^Code style/.test(l))
        .map((l) => l.split(path.sep).join('/')),
    ),
  ].sort();

const prettierCheck = (cwd) => run(process.execPath, [PRETTIER, '--check', '.'], cwd);
const bunCheck = (cwd) => run(BUN, ['fmt', '--no-script', '--check', '.'], cwd);

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

const md = ['# `bun fmt --check` × `prettier --check`', ''];
md.push(
  `Rodado em ${new Date().toISOString()} por \`node evals/bun-fmt/rodar.mjs\` (${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos, ${os.platform()}).`,
  `Bun \`${run(BUN, ['--revision'], ROOT).out.trim()}\`; Prettier ${run(process.execPath, [PRETTIER, '--version'], ROOT).out.trim()}; config \`.prettierrc.json\` ${fs.readFileSync(path.join(ROOT, '.prettierrc.json'), 'utf8').replace(/\s+/g, ' ').trim()}.`,
  '',
);

let ok = true;
for (const [label, planted] of [
  ['árvore como está', false],
  ['com os defeitos plantados', true],
]) {
  const a = copyTree('fmt-a');
  const b = copyTree('fmt-b');
  try {
    if (planted) {
      plant(a);
      plant(b);
    }
    const pa = prettierCheck(a);
    const pb = bunCheck(b);
    const fa = files(pa.out);
    const fb = files(pb.out);
    const d = diffSets(fa, fb);
    // Byte-level: format every file with each tool and compare the results.
    run(process.execPath, [PRETTIER, '--write', '.'], a);
    run(BUN, ['fmt', '--no-script', '.'], b);
    const all = [...new Set([...walk(a), ...walk(b)])].filter((f) =>
      /\.(m?[jt]sx?|css|json|md|html|ya?ml)$/.test(f),
    );
    const differ = all.filter((f) => {
      const x = path.join(a, f);
      const y = path.join(b, f);
      return (
        !fs.existsSync(x) || !fs.existsSync(y) || !fs.readFileSync(x).equals(fs.readFileSync(y))
      );
    });
    const parity =
      d.onlyA.length === 0 && d.onlyB.length === 0 && (pa.status === 0) === (pb.status === 0);
    ok &&= parity && differ.length === 0;
    md.push(`## ${label}`, '');
    md.push(
      `- prettier --check: ${fa.length} arquivos a formatar, saída ${pa.status}; bun fmt --check: ${fb.length}, saída ${pb.status}.`,
    );
    md.push(
      `- iguais ${d.same.length}, só no Prettier ${d.onlyA.length}, só no bun fmt ${d.onlyB.length}: **${parity ? 'mesma lista' : 'listas diferentes'}**.`,
    );
    md.push(
      `- depois de formatar com cada um: ${all.length - differ.length} de ${all.length} arquivos idênticos byte a byte, ${differ.length} diferentes.`,
    );
    if (planted) {
      md.push(
        `- plantado de formatação: ${DEFECTS.filter((x) => x.expect.includes('fmt'))
          .map((x) => x.id)
          .join(', ')}; Prettier acusou ${
          caught(fa.map((f) => `${f}:1:`))
            .filter((id) => id === 'D12')
            .join(', ') || 'nada'
        }; bun fmt acusou ${
          caught(fb.map((f) => `${f}:1:`))
            .filter((id) => id === 'D12')
            .join(', ') || 'nada'
        }.`,
      );
    }
    for (const [name, list] of [
      ['só no Prettier', d.onlyA],
      ['só no bun fmt', d.onlyB],
      ['saída formatada diferente', differ],
    ]) {
      if (list.length)
        md.push(
          '',
          `${name}:`,
          '',
          '```',
          ...list.slice(0, 60),
          list.length > 60 ? `… e mais ${list.length - 60}` : '',
          '```',
        );
    }
    md.push('');
  } finally {
    removeTree(a);
    removeTree(b);
  }
}

const dir = copyTree('fmt-tempo');
try {
  const t = { prettier: [], bun: [] };
  for (let r = 0; r < ROUNDS; r++) {
    for (const v of r % 2 ? ['bun', 'prettier'] : ['prettier', 'bun'])
      t[v].push((v === 'prettier' ? prettierCheck(dir) : bunCheck(dir)).ms);
  }
  const a = resumo(t.prettier);
  const b = resumo(t.bun);
  const v = veredito(a, b);
  md.push(
    '## tempo do --check (árvore como está)',
    '',
    `- prettier: ${fmt(a)}`,
    `- bun fmt: ${fmt(b)}`,
  );
  md.push(
    `- veredito: ${v === 'b' ? `bun fmt mais rápido, faixas separadas (${(a.median / b.median).toFixed(1)}×)` : v === 'a' ? 'Prettier mais rápido, faixas separadas' : 'empate'}`,
    '',
  );
  md.push(
    `**Adotar:** ${ok && v === 'b' ? 'sim' : `não — ${!ok ? 'sem paridade' : 'sem ganho com faixas separadas'}`}.`,
    '',
  );
} finally {
  removeTree(dir);
}
fs.writeFileSync(OUT, md.join('\n'));
console.log(md.join('\n'));
