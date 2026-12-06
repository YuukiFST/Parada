#!/usr/bin/env node
// fallow neste projeto (decisão 0032 do toolkit, refeita em Preact + Vite + Pages Functions).
//
// 1. Árvore como está, sem config e com a config candidata (evals/fallow/fallowrc.candidata.json):
//    cada achado de `fallow dead-code` e de ciclo; a regra de adoção é zero falso positivo com config.
// 2. Modo de diff: a árvore vira um repositório git temporário (este projeto não é um), um commit de
//    base, um commit com os defeitos de código morto abaixo, e `fallow audit --base <base>` deve
//    acusar os plantados e nada mais.
// 3. Tempo do `fallow audit` de diff, 5 rodadas.
// Saída em evals/fallow/saida.md.
//
// Uso: node evals/fallow/rodar.mjs [rodadas=5]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyTree, removeTree, ROOT, run } from '../lib/arvore.mjs';
import { fmt, resumo } from '../lib/medir.mjs';

const ROUNDS = Number(process.argv[2] ?? 5);
const HERE = path.join(ROOT, 'evals', 'fallow');
const OUT = path.join(HERE, 'saida.md');
const CONFIG = path.join(HERE, 'fallowrc.candidata.json');
const FALLOW = path.join(ROOT, 'node_modules', 'fallow', 'bin', 'fallow');
const ENV_OFF = { FALLOW_UPDATE_CHECK: 'off', FALLOW_TELEMETRY_DISABLED: '1' };
Object.assign(process.env, ENV_OFF);

const fallow = (cwd, ...args) => run(process.execPath, [FALLOW, ...args], cwd);
const git = (cwd, ...args) => {
  const r = run('git', args, cwd);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.out}`);
  return r.out.trim();
};

// Dead-code JSON → one line per finding, `kind file[:name]`.
function findings(out) {
  const start = out.indexOf('{');
  if (start < 0) throw new Error(`no JSON in fallow output:\n${out.slice(0, 1500)}`);
  const data = JSON.parse(out.slice(start, out.lastIndexOf('}') + 1));
  const list = [];
  const visit = (key, v) => {
    if (!Array.isArray(v)) return;
    for (const it of v) {
      if (!it || typeof it !== 'object') continue;
      const file =
        it.path ?? it.file ?? it.filePath ?? (Array.isArray(it.files) ? it.files.join(' → ') : '');
      const name =
        it.export_name ??
        it.exportName ??
        it.name ??
        it.package_name ??
        it.packageName ??
        it.member_name ??
        '';
      if (key === 'introduced' || key === 'summary') continue;
      list.push(
        `${key} ${String(file)
          .split(path.sep)
          .join('/')
          .replace(
            /^.*?parada-fallow-[^/]+\//,
            '',
          )}${name ? `:${name}` : ''}${it.introduced === true ? ' (introduzido)' : it.introduced === false ? ' (herdado)' : ''}`,
      );
    }
  };
  const walk = (o) => {
    for (const [k, v] of Object.entries(o ?? {})) {
      if (Array.isArray(v)) visit(k, v);
      else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v);
    }
  };
  walk(data);
  return [...new Set(list)].sort();
}

const PLANTED = [
  {
    id: 'F1',
    what: 'export sem uso num módulo usado',
    file: 'src/core/plantadoUsado.ts',
    src: 'export const usado = 1;\nexport const naoUsado = 2;\n',
  },
  {
    id: 'F2',
    what: 'arquivo sem uso',
    file: 'src/state/plantadoOrfao.ts',
    src: 'export const orfao = 3;\n',
  },
  {
    id: 'F3',
    what: 'ciclo de import (a ↔ b)',
    file: 'src/core/plantadoCicloA.ts',
    src: "import { b } from './plantadoCicloB';\nexport const a = (): number => b() + 1;\n",
  },
  {
    id: 'F3b',
    what: '(segunda ponta do ciclo)',
    file: 'src/core/plantadoCicloB.ts',
    src: "import { a } from './plantadoCicloA';\nexport const b = (): number => (Math.random() > 2 ? a() : 0);\n",
  },
];

function plantDeadCode(dir) {
  for (const p of PLANTED) fs.writeFileSync(path.join(dir, p.file), p.src);
  // Make F1 and the cycle reachable from the app: one import in a file the entry already reaches.
  fs.writeFileSync(
    path.join(dir, 'src', 'core', 'plantadoUso.ts'),
    "import { usado } from './plantadoUsado';\nimport { a } from './plantadoCicloA';\nexport const soma = usado + a();\n",
  );
  const main = path.join(dir, 'src', 'main.tsx');
  fs.writeFileSync(
    main,
    `import { soma } from './core/plantadoUso';\nconsole.debug(soma);\n${fs.readFileSync(main, 'utf8')}`,
  );
  // F4: a dependency nothing imports.
  const pkgFile = path.join(dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.dependencies['left-pad'] = '^1.3.0';
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2));
}

const md = ['# fallow', ''];
md.push(
  `Rodado em ${new Date().toISOString()} por \`node evals/fallow/rodar.mjs\` (${os.cpus()[0]?.model.trim()}, ${os.cpus().length} núcleos, ${os.platform()}).`,
  `fallow ${fallow(ROOT, '--version').out.trim()}. Config candidata: \`evals/fallow/fallowrc.candidata.json\`.`,
  '',
);

let falsePositives;
const dir = copyTree('fallow');
try {
  fs.rmSync(path.join(dir, '.fallowrc.json'), { force: true });
  const raw = findings(fallow(dir, 'dead-code', '--format', 'json').out);
  md.push(
    '## 1. Árvore como está',
    '',
    `### sem config: ${raw.length} achados`,
    '',
    '```',
    ...raw,
    '```',
    '',
  );
  fs.copyFileSync(CONFIG, path.join(dir, '.fallowrc.json'));
  const configured = findings(fallow(dir, 'dead-code', '--format', 'json').out);
  const cycles = fallow(dir, 'architecture', '--format', 'json');
  const cyc = findings(cycles.out);
  falsePositives = configured.length + cyc.length;
  md.push(
    `### com a config candidata: ${configured.length} achados de código morto, ${cyc.length} de arquitetura (ciclo, fronteira)`,
    '',
    '```',
    ...configured,
    ...cyc,
    '```',
    '',
  );

  // 2. diff mode
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, '-c', 'user.name=eval', '-c', 'user.email=eval@localhost', 'add', '-A');
  git(dir, '-c', 'user.name=eval', '-c', 'user.email=eval@localhost', 'commit', '-q', '-m', 'base');
  const base = git(dir, 'rev-parse', 'HEAD');
  plantDeadCode(dir);
  git(dir, 'add', '-A');
  git(
    dir,
    '-c',
    'user.name=eval',
    '-c',
    'user.email=eval@localhost',
    'commit',
    '-q',
    '-m',
    'plantados',
  );
  const audit = fallow(dir, 'audit', '--base', base, '--format', 'json');
  const af = findings(audit.out);
  const introduced = af.filter((f) => f.includes('(introduzido)'));
  md.push('## 2. Modo de diff (`fallow audit --base <base>`)', '');
  md.push(
    ...PLANTED.map((p) => `- ${p.id} ${p.what}: \`${p.file}\``),
    '- F4 dependência sem uso: `left-pad` no package.json',
    '',
  );
  md.push(
    `Saída ${audit.status}; ${introduced.length} achados introduzidos, ${af.length - introduced.length} herdados:`,
    '',
    '```',
    ...af,
    '```',
    '',
  );
  const hit = (s) => introduced.some((f) => f.includes(s));
  const got = {
    F1: hit('plantadoUsado.ts:naoUsado'),
    F2: hit('plantadoOrfao'),
    F3: introduced.some((f) => f.includes('plantadoCiclo')),
    F4: hit('left-pad'),
  };
  md.push(
    `Plantados acusados: ${
      Object.entries(got)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join(', ') || 'nenhum'
    } de F1, F2, F3, F4.`,
    '',
  );

  // 3. time
  const t = [];
  for (let r = 0; r < ROUNDS; r++) t.push(fallow(dir, 'audit', '--base', base, '--quiet').ms);
  md.push('## 3. Tempo do `fallow audit` de diff', '', `- ${fmt(resumo(t))}`, '');
} finally {
  removeTree(dir);
}
md.push(
  `**Adotar:** ${falsePositives === 0 ? 'a config candidata zera os achados na árvore como está' : `não — ${falsePositives} achados na árvore como está com a config candidata (ver a classificação em docs/EVIDENCIAS.md)`}. Este projeto não é um repositório git: o modo de diff não tem base para rodar no \`pnpm check\` hoje.`,
  '',
);
fs.writeFileSync(OUT, md.join('\n'));
console.log(md.join('\n'));
