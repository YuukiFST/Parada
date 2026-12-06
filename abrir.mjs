// Abre o Parada no navegador com o servidor de desenvolvimento.
// Rodar de novo encerra a instância anterior e sobe uma nova.
// Uso: node abrir.mjs            (abre)
//      node abrir.mjs --parar    (só encerra a instância que estiver rodando)
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = 5180;
const URL_APP = `http://localhost:${PORT}/`;
const CACHE = join(ROOT, '.cache');
const PID_FILE = join(CACHE, 'abrir.pid');
const LOG_FILE = join(CACHE, 'abrir.log');
const WINDOWS = process.platform === 'win32';

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killTree(pid) {
  try {
    if (WINDOWS) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGTERM');
  } catch {
    // já tinha encerrado
  }
}

// PIDs que escutam na porta: pega instâncias órfãs que o arquivo de PID não conhece.
function pidsOnPort() {
  try {
    if (WINDOWS) {
      const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
      const pids = new Set();
      for (const line of out.split(/\r?\n/)) {
        const cols = line.trim().split(/\s+/);
        if (cols[3] === 'LISTENING' && cols[1]?.endsWith(`:${PORT}`)) pids.add(Number(cols[4]));
      }
      return [...pids].filter((p) => p > 0);
    }
    const out = execFileSync('lsof', ['-ti', `tcp:${PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
    return out
      .split('\n')
      .map(Number)
      .filter((p) => p > 0);
  } catch {
    return [];
  }
}

// A porta só é liberada à força quando quem a ocupa é um servidor deste projeto.
function commandLine(pid) {
  try {
    if (WINDOWS) {
      return execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
        ],
        { encoding: 'utf8' },
      );
    }
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
  } catch {
    return '';
  }
}

function stopPrevious() {
  let stopped = false;
  if (existsSync(PID_FILE)) {
    const pid = Number(readFileSync(PID_FILE, 'utf8').trim());
    if (pid > 0 && alive(pid)) {
      killTree(pid);
      stopped = true;
    }
    rmSync(PID_FILE, { force: true });
  }
  for (const pid of pidsOnPort()) {
    const cmd = commandLine(pid);
    if (cmd.includes('vite') && cmd.toLowerCase().includes(ROOT.toLowerCase())) {
      killTree(pid);
      stopped = true;
    } else {
      console.error(
        `A porta ${PORT} está ocupada por outro programa (PID ${pid}). Feche-o ou mude PORT em abrir.mjs.`,
      );
      process.exit(1);
    }
  }
  return stopped;
}

async function waitUntilUp(pid, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (!alive(pid)) return false;
    try {
      const res = await fetch(URL_APP, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return true;
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function openBrowser() {
  if (WINDOWS)
    spawn('cmd', ['/c', 'start', '', URL_APP], { detached: true, stdio: 'ignore' }).unref();
  else
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [URL_APP], {
      detached: true,
      stdio: 'ignore',
    }).unref();
}

mkdirSync(CACHE, { recursive: true });
const stopped = stopPrevious();
if (stopped) console.log('Instância anterior encerrada.');

if (process.argv.includes('--parar')) {
  if (!stopped) console.log('Nada estava rodando.');
  process.exit(0);
}

if (!existsSync(join(ROOT, 'node_modules'))) {
  console.log('Instalando dependências (primeira vez)...');
  execFileSync(WINDOWS ? 'pnpm.cmd' : 'pnpm', ['install'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: WINDOWS,
  });
}

const log = openSync(LOG_FILE, 'w');
const child = spawn(
  process.execPath,
  [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
  {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
    windowsHide: true,
  },
);
child.unref();
writeFileSync(PID_FILE, String(child.pid));

console.log('Subindo o Parada...');
if (await waitUntilUp(child.pid)) {
  openBrowser();
  console.log(`Aberto em ${URL_APP}`);
  console.log('Para encerrar: node abrir.mjs --parar   (ou rode de novo para reiniciar)');
} else {
  killTree(child.pid);
  rmSync(PID_FILE, { force: true });
  console.error(`O servidor não subiu. Veja o log em ${LOG_FILE}`);
  process.exit(1);
}
