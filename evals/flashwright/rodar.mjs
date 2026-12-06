#!/usr/bin/env node
// Flashwright × Playwright na suíte E2E deste projeto (decisão 0018 do toolkit, refeita em Preact).
// Copia a árvore duas vezes para pastas temporárias (a mesma foto do src/ para os dois lados),
// instala em cada uma um executor (`@playwright/test` = flashwright-test fixado, ou o Playwright
// 1.64.1 de que ele é fork), roda `pnpm e2e` 5 vezes por variante, intercalado, e grava resultado,
// tempo e veredito em evals/flashwright/saida.md.
//
// Uso: node evals/flashwright/rodar.mjs [rodadas=5]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmt, resumo, veredito } from '../lib/medir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'evals', 'flashwright', 'saida.md');
const ROUNDS = Number(process.argv[2] ?? 5);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VARIANTS = [
  { name: 'flashwright', spec: pkg.devDependencies['@playwright/test'] },
  { name: 'playwright', spec: '1.64.1' },
];
const FILES = [
  'src',
  'e2e',
  'public',
  'functions',
  'scripts',
  'index.html',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.node.json',
  'vite.config.ts',
];
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

const dirs = {};
try {
  for (const v of VARIANTS) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `parada-${v.name}-`));
    for (const f of FILES) {
      fs.cpSync(path.join(ROOT, f), path.join(dir, f), {
        recursive: true,
        filter: (s) => !/[\\/]e2e[\\/]\.(dist|results)/.test(s),
      });
    }
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    p.devDependencies['@playwright/test'] = v.spec;
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(p, null, 2));
    const i = spawnSync(pnpm, ['install', '--no-frozen-lockfile', '--prefer-offline'], {
      cwd: dir,
      encoding: 'utf8',
      shell: true,
    });
    if (i.status !== 0) throw new Error(`pnpm install (${v.name}): ${i.stderr || i.stdout}`);
    const ver = JSON.parse(
      fs.readFileSync(
        path.join(dir, 'node_modules', '@playwright', 'test', 'package.json'),
        'utf8',
      ),
    );
    v.installed = `${ver.name}@${ver.version}`;
    dirs[v.name] = dir;
  }

  const rows = [];
  const times = Object.fromEntries(VARIANTS.map((v) => [v.name, []]));
  for (let r = 0; r < ROUNDS; r++) {
    const order = r % 2 ? [...VARIANTS].reverse() : VARIANTS;
    for (const v of order) {
      const t0 = performance.now();
      const res = spawnSync(process.execPath, ['e2e/run.mjs', '--reporter=line'], {
        cwd: dirs[v.name],
        encoding: 'utf8',
        maxBuffer: 64 << 20,
      });
      const ms = performance.now() - t0;
      const out = res.stdout + res.stderr;
      const passed = Number(/(\d+) passed/.exec(out)?.[1] ?? 0);
      const failed = Number(/(\d+) failed/.exec(out)?.[1] ?? 0);
      times[v.name].push(ms);
      rows.push(
        `| ${r + 1} | ${v.name} | ${res.status} | ${passed} | ${failed} | ${(ms / 1000).toFixed(1)} |`,
      );
      console.error(rows.at(-1));
    }
  }
  const a = resumo(times.flashwright);
  const b = resumo(times.playwright);
  const v = veredito(a, b);
  const md = [
    '# Flashwright × Playwright na suíte E2E do Parada',
    '',
    `Rodado em ${new Date().toISOString()} por \`node evals/flashwright/rodar.mjs\` (${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos, ${os.platform()}).`,
    `Variantes: ${VARIANTS.map((x) => `\`${x.installed}\``).join(' e ')}; tempo de parede do \`pnpm e2e\` inteiro (build de produção e os dois servidores incluídos), ${ROUNDS} rodadas intercaladas.`,
    '',
    '| rodada | executor | saída | passaram | falharam | s |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    `- flashwright: ${fmt({ ...a, median: a.median / 1000, min: a.min / 1000, max: a.max / 1000 }, 's', 1)}`,
    `- playwright: ${fmt({ ...b, median: b.median / 1000, min: b.min / 1000, max: b.max / 1000 }, 's', 1)}`,
    `- veredito: ${v === 'a' ? 'Flashwright mais rápido, faixas separadas' : v === 'b' ? 'Playwright mais rápido, faixas separadas' : 'empate (faixas se sobrepõem)'}`,
    '',
  ].join('\n');
  fs.writeFileSync(OUT, md);
  console.log(md);
} finally {
  for (const d of Object.values(dirs)) fs.rmSync(d, { recursive: true, force: true });
}
