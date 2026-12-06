// Árvore de teste dos evals do gate: copia o projeto para uma pasta temporária (o src/ compartilhado
// nunca é tocado), liga o node_modules por junção e, se pedido, planta os defeitos abaixo, cada um
// num arquivo novo para não depender do que os outros estão editando.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BUN = path.join(ROOT, 'node_modules', 'bun', 'bin', 'bun.exe');

// fixtures/ is copied: tests import recordings from it (`?raw`), and without it the copy would show
// type and import errors the real tree does not have.
const SKIP = /^(node_modules|dist|dev-dist|\.cache|\.git)$|[\\/](\.dist|\.results|runs)$/;

export function copyTree(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `parada-${label}-`));
  for (const name of fs.readdirSync(ROOT)) {
    if (SKIP.test(name)) continue;
    fs.cpSync(path.join(ROOT, name), path.join(dir, name), {
      recursive: true,
      filter: (s) => !SKIP.test(s),
    });
  }
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  return dir;
}

export function removeTree(dir) {
  fs.rmSync(path.join(dir, 'node_modules'), { force: true });
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * Os defeitos plantados. `line` é a linha do defeito no arquivo; `expect` diz quem deve acusá-lo:
 * tipos (tsc), lint (ESLint com a config do projeto), lintTipado (as 2 regras de promessa com
 * tipos), fmt (Prettier).
 */
export const DEFECTS = [
  {
    id: 'D1',
    what: 'erro de tipo em JSX do Preact: número numa prop string de componente',
    file: 'src/ui/plantado/JsxProp.tsx',
    line: 4,
    expect: ['tipos'],
    src: "import { LineBadge } from '../common';\n\nexport function A() {\n  return <LineBadge numero={101} />;\n}\n",
  },
  {
    id: 'D2',
    what: 'erro de tipo em JSX do Preact: string num handler de elemento nativo',
    file: 'src/ui/plantado/JsxNativo.tsx',
    line: 2,
    expect: ['tipos'],
    src: 'export function B() {\n  return <button onClick="sair()">ok</button>;\n}\n',
  },
  {
    id: 'D3',
    what: 'erro de tipo num hook do Preact: useState<number> com string',
    file: 'src/ui/plantado/JsxHook.tsx',
    line: 4,
    expect: ['tipos'],
    src: "import { useState } from 'preact/hooks';\n\nexport function C() {\n  const [v] = useState<number>('a');\n  return <span>{v}</span>;\n}\n",
  },
  {
    id: 'D4',
    what: 'variável sem uso',
    file: 'src/state/plantado/semUso.ts',
    line: 2,
    expect: ['tipos', 'lint', 'lintTipado'],
    src: 'export function f(): number {\n  const sobra = 1;\n  return 2;\n}\n',
  },
  {
    id: 'D5',
    what: 'import sem uso',
    file: 'src/state/plantado/importSemUso.ts',
    line: 1,
    expect: ['tipos', 'lint', 'lintTipado'],
    src: "import { haversineM } from '../../core/geo';\n\nexport const k = 1;\n",
  },
  {
    id: 'D6',
    what: 'promessa solta (floating promise)',
    file: 'src/state/plantado/promessaSolta.ts',
    line: 4,
    expect: ['lintTipado'],
    src: 'export async function carregar(): Promise<void> {}\n\nexport function iniciar(): void {\n  carregar();\n}\n',
  },
  {
    id: 'D7',
    what: 'promessa mal usada: handler async onde se espera retorno void',
    file: 'src/state/plantado/promessaMalUsada.ts',
    line: 2,
    expect: ['lintTipado'],
    src: "export function ligar(el: HTMLElement): void {\n  el.addEventListener('click', async () => {\n    await Promise.resolve();\n  });\n}\n",
  },
  {
    id: 'D8',
    what: 'promessa mal usada: promessa como condição',
    file: 'src/state/plantado/promessaCondicao.ts',
    line: 2,
    // tsc acusa também (TS2801: a condição é sempre verdadeira porque a promessa sempre existe).
    expect: ['tipos', 'lintTipado'],
    src: 'export function talvez(el: HTMLElement, p: Promise<boolean>): void {\n  if (p) el.remove();\n}\n',
  },
  {
    id: 'D9',
    what: 'import errado: export que não existe',
    file: 'src/state/plantado/importErrado.ts',
    line: 1,
    expect: ['tipos'],
    src: "import { naoExiste } from '../../core/geo';\n\nexport const y = naoExiste;\n",
  },
  {
    id: 'D10',
    what: 'import errado: módulo que não existe',
    file: 'src/state/plantado/moduloErrado.ts',
    line: 1,
    expect: ['tipos'],
    src: "import { z } from './modulo-que-nao-existe';\n\nexport const w = z;\n",
  },
  {
    id: 'D11',
    what: 'erro de tipo em .ts',
    file: 'src/state/plantado/tipoErrado.ts',
    line: 1,
    expect: ['tipos'],
    src: "export const n: number = 'x';\n",
  },
  {
    id: 'D12',
    what: 'diferença de formatação: aspas duplas, sem ponto e vírgula nem vírgula final',
    file: 'src/state/plantado/formato.ts',
    line: 1,
    expect: ['fmt'],
    src: 'export const cores = {\n  claro: "#fff",\n  escuro: "#000"\n}\n',
  },
];

export function plant(dir) {
  for (const d of DEFECTS) {
    const f = path.join(dir, d.file);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, d.src);
  }
}

/** Runs a command, returns { ms, status, out }. `.cmd` shims (pnpm on Windows) need the shell. */
export function run(cmd, args, cwd) {
  const t0 = performance.now();
  const r = spawnSync(cmd, args, {
    cwd,
    shell: /\.cmd$/i.test(cmd),
    encoding: 'utf8',
    maxBuffer: 256 << 20,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  const ms = performance.now() - t0;
  if (r.error) throw r.error;
  return {
    ms,
    status: r.status,
    out: `${r.stdout}${r.stderr}`,
    stdout: r.stdout,
    stderr: r.stderr,
  };
}

/** The repo-relative path with forward slashes. */
export const rel = (dir, file) =>
  path.relative(dir, path.resolve(dir, file)).split(path.sep).join('/');

/** Set comparison report: same, only in A, only in B. */
export function diffSets(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  return {
    same: [...A].filter((x) => B.has(x)),
    onlyA: [...A].filter((x) => !B.has(x)),
    onlyB: [...B].filter((x) => !A.has(x)),
  };
}

/** Which planted defects a finding list (`file:line:…`) covers. */
export function caught(findings) {
  return DEFECTS.filter((d) => findings.some((f) => f.startsWith(`${d.file}:${d.line}:`))).map(
    (d) => d.id,
  );
}
