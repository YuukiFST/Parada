#!/usr/bin/env node
// gate.mjs — `pnpm check`: the steps of the `check:passos` script in parallel, output in chain order
// (toolkit decision 0042, measured on this project in evals/gate-paralelo/saida.md).
//
// The steps only read the tree and do not depend on each other, so in series the gate costs their
// sum plus one shell per link; in parallel, about the slowest step. What does not change: the list
// and order of steps is the `check:passos` chain in package.json, which still runs on its own in
// series (`pnpm check:passos`). Each step's output is printed whole, in chain order; at the first
// failing step (in chain order) printing stops and the exit code is that step's, as with `&&`.
// Steps still running then finish silently before the gate exits.
//
// Usage: node gate.mjs [script]   (default `check:passos`). GATE_TEMPOS=1 prints each step's time.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts ?? {};

/** The links of an `a && b` chain, with `pnpm run x` / `pnpm x` expanded in place. */
function steps(chain, seen = new Set()) {
  return chain
    .split('&&')
    .map((c) => c.trim())
    .filter(Boolean)
    .flatMap((cmd) => {
      const m = /^pnpm (?:run )?([\w:-]+)$/.exec(cmd);
      if (m && typeof SCRIPTS[m[1]] === 'string' && !seen.has(m[1]))
        return steps(SCRIPTS[m[1]], new Set([...seen, m[1]]));
      return [cmd];
    });
}

const name = process.argv[2] ?? 'check:passos';
if (typeof SCRIPTS[name] !== 'string' || !SCRIPTS[name].trim()) {
  console.error(`✖ gate: package.json has no \`${name}\` script (the gate's chain of steps).`);
  process.exit(2);
}
const list = steps(SCRIPTS[name]);
const timing = process.env.GATE_TEMPOS === '1';
const t0 = performance.now();
const bin = path.join(ROOT, 'node_modules', '.bin');
const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
if (process.stdout.isTTY && !process.env.NO_COLOR) env.FORCE_COLOR ??= '1';

const states = list.map((cmd) => {
  const st = { cmd, out: [], code: null, ms: 0 };
  const child = spawn(cmd, {
    cwd: ROOT,
    env,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', (d) => st.out.push([1, d]));
  child.stderr.on('data', (d) => st.out.push([2, d]));
  child.on('error', (e) => finish(st, 1, `✖ ${cmd} did not start: ${e.message}\n`));
  child.on('close', (code) => finish(st, code ?? 1));
  return st;
});

let next = 0;
let done = false;
function finish(st, code, extra) {
  if (st.code !== null) return;
  if (extra) st.out.push([2, Buffer.from(extra)]);
  st.code = code;
  st.ms = performance.now() - t0;
  flush();
}

function flush() {
  while (!done && next < states.length && states[next].code !== null) {
    const st = states[next++];
    for (const [fd, chunk] of st.out) (fd === 1 ? process.stdout : process.stderr).write(chunk);
    if (timing) process.stderr.write(`⏱ ${st.cmd}: ${Math.round(st.ms)} ms (exit ${st.code})\n`);
    if (st.code !== 0) return end(st.code);
  }
  if (!done && next === states.length) end(0);
}

function end(code) {
  done = true;
  if (timing) process.stderr.write(`⏱ gate: ${Math.round(performance.now() - t0)} ms\n`);
  process.exitCode = code;
}
