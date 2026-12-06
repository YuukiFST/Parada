#!/usr/bin/env node
// Prova que a suíte E2E reprova defeitos reais: copia o projeto para uma pasta temporária (o src/
// compartilhado não é tocado), planta um defeito visual e um de comportamento, roda `pnpm e2e` na
// cópia e grava o resultado em evals/e2e-defeitos/saida.md. A cópia é apagada no fim.
//
// Uso: node evals/e2e-defeitos/rodar.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'evals', 'e2e-defeitos', 'saida.md');
const COPY = fs.mkdtempSync(path.join(os.tmpdir(), 'parada-defeitos-'));

const DEFECTS = [
  {
    kind: 'visual',
    file: 'src/ui/styles/app.css',
    from: /(\.section-title \{[^}]*?margin: 12px 16px )4px;/,
    to: '$16px;',
    what: '`.section-title` com 2 px a mais de margem inferior',
  },
  {
    kind: 'comportamento',
    file: 'src/state/favorites.ts',
    from: /storage\.setItem\(FAVORITES_KEY, JSON\.stringify\(fav\)\);/,
    to: 'void fav; // PLANTADO: os favoritos nunca são gravados',
    what: '`writeFavorites` deixa de gravar no localStorage',
  },
];

try {
  for (const p of [
    'src',
    'e2e',
    'public',
    'functions',
    'scripts',
    'index.html',
    'package.json',
    'vite.config.ts',
    'tsconfig.json',
    'tsconfig.node.json',
  ]) {
    fs.cpSync(path.join(ROOT, p), path.join(COPY, p), {
      recursive: true,
      filter: (s) => !/[\\/]e2e[\\/]\.(dist|results)(?:[\\/]|$)/.test(s),
    });
  }
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(COPY, 'node_modules'), 'junction');
  for (const d of DEFECTS) {
    const f = path.join(COPY, d.file);
    const src = fs.readFileSync(f, 'utf8');
    if (!d.from.test(src))
      throw new Error(`${d.file}: o trecho do defeito ${d.kind} mudou; atualize este script`);
    fs.writeFileSync(f, src.replace(d.from, d.to));
  }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['e2e/run.mjs', '--reporter=line'], {
    cwd: COPY,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  });
  const s = ((Date.now() - t0) / 1000).toFixed(1);
  const lines = (r.stdout + r.stderr)
    .split(/\r?\n/)
    .filter((l) => !l.includes('[WebServer]'))
    .filter((l) => /^\s+\d+\) |Error:|pixels \(ratio|^\s+> |^\s+\d+ (passed|failed)/.test(l));
  const md = [
    '# Defeitos plantados na suíte E2E',
    '',
    `Rodado em ${new Date().toISOString()} por \`node evals/e2e-defeitos/rodar.mjs\`, numa cópia descartável do projeto.`,
    '',
    ...DEFECTS.map((d) => `- **${d.kind}** em \`${d.file}\`: ${d.what}.`),
    '',
    `Saída do \`pnpm e2e\` na cópia (código ${r.status}, ${s} s):`,
    '',
    '```',
    ...lines,
    '```',
    '',
  ].join('\n');
  fs.writeFileSync(OUT, md);
  console.log(md);
  process.exit(r.status === 0 ? 1 : 0); // a suíte PRECISA reprovar
} finally {
  fs.rmSync(path.join(COPY, 'node_modules'), { force: true });
  fs.rmSync(COPY, { recursive: true, force: true });
}
