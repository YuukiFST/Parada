#!/usr/bin/env node
// `bun lint --type-aware` × ESLint neste projeto (decisões 0007 e 0031 do toolkit, refeitas em Preact).
//
// Duas configs, as duas lidas pelos dois linters:
//   atual   o eslint.config.js do projeto (sem regra com tipos)
//   tipada  a atual + no-floating-promises e no-misused-promises com tipos em src/ e functions/
// Paridade: achados (arquivo:linha:regra, sem o prefixo do plugin) na árvore como está e com os
// defeitos plantados de evals/lib/arvore.mjs. Tempo: 5 rodadas intercaladas por config, árvore como
// está. Saída em evals/bun-lint/saida.md.
//
// Uso: node evals/bun-lint/rodar.mjs [rodadas=5]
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
const OUT = path.join(ROOT, 'evals', 'bun-lint', 'saida.md');
const ESLINT = path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js');
const TYPED_CONFIG = 'eslint.tipado.config.js';
const TYPED_SRC = `import tseslint from 'typescript-eslint';
import base from './eslint.config.js';

export default tseslint.config(...base, {
  files: ['src/**/*.{ts,tsx}', 'functions/**/*.ts'],
  languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  rules: {
    '@typescript-eslint/no-floating-promises': 'error',
    '@typescript-eslint/no-misused-promises': 'error',
  },
});
`;
const CONFIGS = { atual: 'eslint.config.js', tipada: TYPED_CONFIG };

const rule = (id) => String(id ?? 'parse').replace(/^(@typescript-eslint|typescript|eslint)\//, '');
// JSON reporter output is the stdout line that starts with '['; anything else (warnings) is stderr or
// a separate line.
function parseJson(stdout, cwd) {
  const line = stdout.split(/\r?\n/).find((l) => l.startsWith('['));
  if (!line) throw new Error('no JSON line on stdout');
  const data = JSON.parse(line);
  const found = [];
  for (const f of data)
    for (const m of f.messages ?? [])
      found.push(`${rel(cwd, f.filePath)}:${m.line ?? 0}:${rule(m.ruleId)}`);
  return [...new Set(found)].sort();
}

const eslint = (cwd, cfg) => run(process.execPath, [ESLINT, '-c', cfg, '-f', 'json', '.'], cwd);
const bunLint = (cwd, cfg) =>
  run(BUN, ['lint', '--no-script', '--type-aware', '--all', '-c', cfg, '-f', 'json', '.'], cwd);

const md = ['# `bun lint --type-aware` × ESLint', ''];
md.push(
  `Rodado em ${new Date().toISOString()} por \`node evals/bun-lint/rodar.mjs\` (${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos, ${os.platform()}).`,
  `Bun \`${run(BUN, ['--revision'], ROOT).out.trim()}\`; ESLint ${run(process.execPath, [ESLINT, '--version'], ROOT).out.trim()}.`,
  '',
  'Config `tipada`:',
  '',
  '```js',
  TYPED_SRC.trim(),
  '```',
  '',
);

const parityByConfig = {};
for (const [cfgName, cfg] of Object.entries(CONFIGS)) {
  parityByConfig[cfgName] = true;
  for (const [label, planted] of [
    ['árvore como está', false],
    ['com os defeitos plantados', true],
  ]) {
    const dir = copyTree('bun-lint');
    try {
      fs.writeFileSync(path.join(dir, TYPED_CONFIG), TYPED_SRC);
      if (planted) plant(dir);
      const a = eslint(dir, cfg);
      const b = bunLint(dir, cfg);
      let fa, fb;
      try {
        fa = parseJson(a.stdout, dir);
        fb = parseJson(b.stdout, dir);
      } catch (e) {
        md.push(
          `## config ${cfgName}, ${label}`,
          '',
          `Saída ilegível: ${e.message}`,
          '',
          '```',
          a.stderr.slice(0, 600),
          '---',
          b.stderr.slice(0, 600),
          '```',
          '',
        );
        parityByConfig[cfgName] = false;
        continue;
      }
      const d = diffSets(fa, fb);
      const parity =
        d.onlyA.length === 0 && d.onlyB.length === 0 && (a.status === 0) === (b.status === 0);
      parityByConfig[cfgName] &&= parity;
      md.push(`## config ${cfgName}, ${label}`, '');
      md.push(
        `- ESLint: ${fa.length} achados, saída ${a.status}; bun lint: ${fb.length} achados, saída ${b.status}.`,
      );
      md.push(
        `- iguais ${d.same.length}, só no ESLint ${d.onlyA.length}, só no bun lint ${d.onlyB.length}: **${parity ? 'paridade' : 'SEM paridade'}**.`,
      );
      if (planted) {
        const key = cfgName === 'tipada' ? 'lintTipado' : 'lint';
        const want = DEFECTS.filter((x) => x.expect.includes(key)).map((x) => x.id);
        md.push(
          `- plantados esperados nesta config: ${want.join(', ')}; ESLint pegou ${caught(fa).join(', ') || 'nenhum'}; bun lint pegou ${caught(fb).join(', ') || 'nenhum'}.`,
        );
      }
      for (const [name, list] of [
        ['só no ESLint', d.onlyA],
        ['só no bun lint', d.onlyB],
      ]) {
        if (list.length) md.push('', `${name}:`, '', '```', ...list, '```');
      }
      md.push('');
    } finally {
      removeTree(dir);
    }
  }
}

const dir = copyTree('bun-lint-tempo');
fs.writeFileSync(path.join(dir, TYPED_CONFIG), TYPED_SRC);
let faster = {};
try {
  md.push('## tempo (árvore como está)', '');
  for (const [cfgName, cfg] of Object.entries(CONFIGS)) {
    const t = { eslint: [], bun: [] };
    for (let r = 0; r < ROUNDS; r++) {
      for (const v of r % 2 ? ['bun', 'eslint'] : ['eslint', 'bun'])
        t[v].push((v === 'eslint' ? eslint(dir, cfg) : bunLint(dir, cfg)).ms);
    }
    const a = resumo(t.eslint);
    const b = resumo(t.bun);
    const v = veredito(a, b);
    faster[cfgName] = v === 'b';
    md.push(
      `- config ${cfgName}: ESLint ${fmt(a)}; bun lint ${fmt(b)}; ${v === 'b' ? `bun lint mais rápido, faixas separadas (${(a.median / b.median).toFixed(1)}×)` : v === 'a' ? 'ESLint mais rápido, faixas separadas' : 'empate'}.`,
    );
  }
  md.push('');
  for (const c of Object.keys(CONFIGS)) {
    md.push(
      `**config ${c}:** ${parityByConfig[c] && faster[c] ? 'paridade e mais rápido — adotável' : `não adotável (${!parityByConfig[c] ? 'sem paridade' : 'sem ganho separado'})`}.`,
    );
  }
  md.push('');
} finally {
  removeTree(dir);
}
fs.writeFileSync(OUT, md.join('\n'));
console.log(md.join('\n'));
