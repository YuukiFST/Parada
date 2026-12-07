/**
 * Records the live MTU vehicle feed, continuously, for offline replay (docs/gravacao.md).
 *
 *   node gravar.mjs [minutes] [--parar] [--pasta=DIR] [--minimo-livre-mb=500] [--fonte=URL]
 *
 * One line per source update (a new `updatedAt`), in the files of scripts/gravacoes.ts:
 *   {"fetchedAt": <epoch ms, our clock corrected by the response Date header>, "payload": <body>}
 * The body keeps the source's shape. Left out or rounded (`leanVehicle`): what another field
 * already says, and digits far below GPS precision.
 *
 * Pace: one request per source cycle, aimed at the middle of the cycle, where an update that comes
 * early or late is still caught. Never less than a cycle apart, slower while the source fails. A
 * source that answers but has nothing new keeps the same pace (it freezes for a minute or two and
 * comes back at any moment) and slows down only after 10 min of that.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, renameSync, statSync, statfsSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  cuiabaTime,
  dayBytes,
  HourWriter,
  lastLine,
  recoverPartials,
  SOURCE_PERIOD_MS,
  type Gap,
  type RecordedLine,
} from '../gravacoes.ts';

const MIN_PERIOD_MS = 15_000;
const MAX_PERIOD_MS = 18_000;
const MAX_BACKOFF_MS = 60_000;
/** Repeated answers in a row (about 10 min) before the pace drops to MAX_BACKOFF_MS. */
const FROZEN_AFTER = 38;
/** 403 or 429: the source is asking us to stay away. */
const REFUSED_WAIT_MS = 10 * 60_000;
const MAX_RETRY_AFTER_MS = 3600_000;
const TIMEOUT_MS = 12_000;
const STATUS_EVERY_MS = 60_000;
/** A pause this much longer than planned means the machine (or the process) was suspended. */
const SUSPENDED_MS = 30_000;
/** Shorter silences of the source are recorded and counted, not logged one by one. */
const LOGGED_SILENCE_MS = 5 * 60_000;
const LOG_MAX_BYTES = 5_000_000;

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    parar: { type: 'boolean', default: false },
    pasta: { type: 'string', default: join(import.meta.dirname, '../../gravacoes') },
    'minimo-livre-mb': { type: 'string', default: '500' },
    fonte: { type: 'string', default: 'https://mapamtu.hopto.org/api/vehicles' },
  },
});
const root = resolve(flags.pasta);
const minutes = Number(positionals[0] ?? Infinity);
const minFreeMb = Number(flags['minimo-livre-mb']);
if (!(minutes > 0) || !(minFreeMb >= 0)) {
  console.error('Uso: node gravar.mjs [minutos] [--parar] [--pasta=DIR] [--minimo-livre-mb=500]');
  process.exit(2);
}

// One recorder per folder. The system frees this name when the process dies, however it dies, so
// nothing stale is left behind as a PID file would be.
const lockId = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16);
const lockPath =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\parada-gravar-${lockId}`
    : `\0parada-gravar-${lockId}`;

const stopping = new AbortController();
const stop = () => stopping.abort();

const mb = (bytes: number): string => (bytes / 1e6).toFixed(1).replace('.', ',');

function log(text: string): void {
  const line = `${cuiabaTime(trueNow()).replace('T', ' ')} ${text}`;
  console.log(line);
  const file = join(root, 'gravador.log');
  try {
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > LOG_MAX_BYTES)
      renameSync(file, `${file}.1`);
    appendFileSync(file, line + '\n');
  } catch {
    /* the recording matters more than its log */
  }
}

// --- Clock: ours may be minutes off, or jump when Windows syncs it. ---

const offsets: number[] = []; // server − local, latest good samples
function clockOffset(): number {
  const s = [...offsets].sort((a, b) => a - b);
  return s[s.length >> 1] ?? 0;
}
const trueNow = (): number => Date.now() + clockOffset();

function learnOffset(dateHeader: string | null, sentAt: number, answeredAt: number): void {
  const date = Date.parse(dateHeader ?? '');
  if (!Number.isFinite(date)) return;
  // Date has 1 s resolution: it truncates, so add 500 ms to centre it.
  const sample = date + 500 - (sentAt + answeredAt) / 2;
  const error = Math.abs(answeredAt - sentAt) / 2 + 500;
  if (Math.abs(sample - clockOffset()) > error + 1000) offsets.length = 0;
  else if (offsets.length > 0 && error > 1500) return;
  offsets.push(sample);
  if (offsets.length > 9) offsets.shift();
}

// --- Source ---

class SourceError extends Error {
  readonly waitMs: number;
  constructor(message: string, waitMs = 0) {
    super(message);
    this.waitMs = waitMs;
  }
}

interface SourceVehicle extends Record<string, unknown> {
  id: string;
  routeId: string | null;
}
interface SourceBody extends Record<string, unknown> {
  updatedAt: string;
  vehicles: SourceVehicle[];
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function isSourceBody(x: unknown): x is SourceBody {
  return (
    isObject(x) &&
    typeof x.updatedAt === 'string' &&
    Number.isFinite(Date.parse(x.updatedAt)) &&
    Array.isArray(x.vehicles) &&
    x.vehicles.every((v) => isObject(v) && typeof v.id === 'string')
  );
}

const round = (x: unknown, decimals: number): unknown =>
  typeof x === 'number' ? Number(x.toFixed(decimals)) : x;

/** Every field the source may add later is kept; only these are dropped or shortened. */
function leanVehicle(vehicle: SourceVehicle): SourceVehicle {
  const v = { ...vehicle };
  delete v.age; // response time − ts
  v.lat = round(v.lat, 6); // 0.1 m, the precision the app uses
  v.lon = round(v.lon, 6);
  v.bearing = round(v.bearing, 1);
  if (isObject(v.empresa)) v.empresa = { id: v.empresa.id };
  if (isObject(v.route)) v.route = { id: v.route.id, short: v.route.short };
  return v;
}

function refusalWait(res: Response): number {
  const seconds = Number(res.headers.get('retry-after'));
  if (seconds > 0) return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  return res.status === 403 || res.status === 429 ? REFUSED_WAIT_MS : 0;
}

async function fetchFleet(): Promise<{ body: SourceBody; fetchedAt: number }> {
  const sentAt = Date.now();
  let res: Response;
  let text: string;
  try {
    res = await fetch(flags.fonte, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    learnOffset(res.headers.get('date'), sentAt, Date.now());
    text = await res.text();
  } catch (e) {
    const { name, message, cause } = e as Error;
    if (name === 'TimeoutError') throw new SourceError(`sem resposta em ${TIMEOUT_MS / 1000} s`);
    const code = (cause as NodeJS.ErrnoException | undefined)?.code;
    throw new SourceError(`sem conexão com a fonte (${code ?? message})`);
  }
  const fetchedAt = Math.round(trueNow());
  if (!res.ok) throw new SourceError(`fonte respondeu HTTP ${res.status}`, refusalWait(res));
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!isSourceBody(body)) throw new SourceError('resposta malformada');
  return { body, fetchedAt };
}

// --- Recording ---

const writer = new HourWriter(root);
const seen = new Set<string>();
let saved = 0;
let missedTotal = 0;
let gapCount = 0;
let silenceCount = 0;
let busesNow = 0;

let lastUpdate: string | null = null;
/** True time of the last answer that told us what the source had published. */
let lastCheck = 0;
let period = SOURCE_PERIOD_MS;
const periods: number[] = [];

/** Why we may have missed updates since `lastCheck`; null while all is well. */
let trouble: string | null = null;

/** Everything published up to here is recorded (half a cycle: where in the cycle we ask). */
const recordedUpTo = (): number =>
  Math.max(lastUpdate === null ? 0 : Date.parse(lastUpdate), lastCheck - period / 2);

async function saveGap(gap: Gap, fetchedAt: number): Promise<void> {
  await writer.append({ fetchedAt, payload: {}, gap });
  const seconds = Math.round((gap.to - gap.from) / 1000);
  if (gap.ours) {
    gapCount++;
    missedTotal += gap.missed;
    log(`lacuna de ${seconds} s, ~${gap.missed} atualizações perdidas: ${gap.reason}`);
    return;
  }
  silenceCount++;
  if (gap.to - gap.from >= LOGGED_SILENCE_MS)
    log(`a fonte ficou ${seconds} s sem publicar nada novo`);
}

function findGap(updatedAt: number): Gap | null {
  if (lastUpdate === null) return null;
  const from = recordedUpTo();
  const missed = Math.round((updatedAt - from) / period) - 1;
  if (missed > 0)
    return { from, to: updatedAt, missed, ours: true, reason: trouble ?? 'atualização perdida' };
  const previous = Date.parse(lastUpdate);
  if (updatedAt - previous > 1.5 * period)
    return {
      from: previous,
      to: updatedAt,
      missed: 0,
      ours: false,
      reason: 'a fonte não atualizou',
    };
  return null;
}

/** Follows small drifts only: a longer cycle would look the same as updates we are missing. */
function learnPeriod(interval: number): void {
  if (interval < MIN_PERIOD_MS || interval > MAX_PERIOD_MS) return;
  periods.push(interval);
  if (periods.length > 21) periods.shift();
  period = [...periods].sort((a, b) => a - b)[periods.length >> 1] ?? SOURCE_PERIOD_MS;
}

/** Saves the source's answer when it is a new update; returns whether it was. */
async function record(): Promise<boolean> {
  const { body, fetchedAt } = await fetchFleet();
  const isNew = body.updatedAt !== lastUpdate;
  if (isNew) {
    const updatedAt = Date.parse(body.updatedAt);
    const gap = findGap(updatedAt);
    if (gap) {
      await saveGap(gap, fetchedAt);
      lastCheck = gap.to; // the gap is on disk: a failed write below must not count it twice
    }
    const line: RecordedLine = {
      fetchedAt,
      payload: { ...body, vehicles: body.vehicles.map(leanVehicle) },
    };
    await writer.append(line);
    if (lastUpdate !== null) learnPeriod(updatedAt - Date.parse(lastUpdate));
    lastUpdate = body.updatedAt;
    saved++;
    busesNow = body.vehicles.length;
    for (const v of body.vehicles) seen.add(v.id);
  }
  lastCheck = fetchedAt;
  trouble = null;
  return isNew;
}

function hasDiskSpace(): boolean {
  const { bavail, bsize } = statfsSync(root);
  const free = bavail * bsize;
  if (free >= minFreeMb * 1e6) return true;
  log(
    `DISCO QUASE CHEIO: ${mb(free)} MB livres, o mínimo é ${minFreeMb} MB. ` +
      'O gravador parou; o que já foi gravado está inteiro. Libere espaço e rode de novo.',
  );
  return false;
}

function status(): void {
  const today = cuiabaTime(trueNow()).slice(0, 10);
  const age = lastUpdate === null ? 0 : Math.round((trueNow() - Date.parse(lastUpdate)) / 1000);
  log(
    `${saved} atualizações salvas, última de ${age} s atrás | ônibus: ${busesNow} agora, ${seen.size} vistos | ` +
      `lacunas: ${gapCount} (~${missedTotal} perdidas), silêncios da fonte: ${silenceCount} | ${mb(dayBytes(root, today))} MB hoje` +
      (trouble === null ? '' : ` | AGORA SEM GRAVAR: ${trouble}`),
  );
}

async function resume(): Promise<void> {
  for (const p of await recoverPartials(root)) log(`não consegui fechar ${p}`);
  const last = await lastLine(root);
  if (!last) return;
  lastCheck = last.gap ? last.gap.to + period / 2 : last.fetchedAt;
  lastUpdate = last.payload.updatedAt ?? new Date(last.gap?.to ?? last.fetchedAt).toISOString();
  trouble = 'gravador parado';
}

/** Delay until the next request, counted from the start of the last one. */
function nextInterval(
  startedAt: number,
  failures: number,
  repeats: number,
  askedWait: number,
): number {
  if (failures > 0) {
    const backoff = Math.min(MAX_BACKOFF_MS, period * 2 ** Math.max(0, failures - 2));
    return Math.max(backoff, askedWait);
  }
  if (repeats > 0) return repeats > FROZEN_AFTER ? MAX_BACKOFF_MS : period;
  if (lastUpdate === null) return period;
  const target = Date.parse(lastUpdate) + 1.5 * period - clockOffset() - startedAt;
  return Math.min(Math.max(target, period), 2 * period);
}

async function run(): Promise<number> {
  await resume();
  log(`gravando em ${root} (Ctrl+C ou "node gravar.mjs --parar" encerra)`);
  const startedRun = performance.now();
  let statusAt = Date.now() + STATUS_EVERY_MS;
  let failures = 0; // in a row
  let repeats = 0; // answers in a row without a new update
  let exitCode = 0;

  while (!stopping.signal.aborted && performance.now() - startedRun < minutes * 60_000) {
    if (!hasDiskSpace()) {
      exitCode = 3;
      break;
    }
    const startedAt = Date.now();
    let askedWait = 0;
    try {
      repeats = (await record()) ? 0 : repeats + 1;
      failures = 0;
    } catch (e) {
      if (stopping.signal.aborted) break;
      failures++;
      const message = (e as Error).message;
      if (trouble !== message) log(`falha, sigo tentando: ${message}`);
      trouble = message;
      if (e instanceof SourceError) askedWait = e.waitMs;
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') {
        log('DISCO CHEIO. O gravador parou; o que já foi gravado está inteiro.');
        exitCode = 3;
        break;
      }
    }
    if (Date.now() >= statusAt || Date.now() < statusAt - STATUS_EVERY_MS) {
      status();
      statusAt = Date.now() + STATUS_EVERY_MS;
    }
    const wakeAt = startedAt + nextInterval(startedAt, failures, repeats, askedWait);
    await sleep(Math.max(0, wakeAt - Date.now()), undefined, { signal: stopping.signal }).catch(
      () => undefined,
    );
    if (Date.now() - wakeAt > SUSPENDED_MS) trouble = 'máquina suspensa';
  }

  // An outage still open: its cause would be lost, and the next start would only see "parado".
  const now = Math.round(trueNow());
  const missed = Math.floor((now - recordedUpTo()) / period);
  if (trouble !== null && lastUpdate !== null && missed > 0 && exitCode === 0)
    await saveGap({ from: recordedUpTo(), to: now, missed, ours: true, reason: trouble }, now);
  writer.close();
  status();
  log('gravador encerrado');
  return exitCode;
}

function askToStop(): void {
  connect(lockPath)
    .on('connect', () => console.log('Encerrando o gravador...'))
    .on('error', (e: NodeJS.ErrnoException) => {
      const idle = e.code === 'ENOENT' || e.code === 'ECONNREFUSED';
      console.log(idle ? 'Nenhum gravador rodando nesta pasta.' : `Não consegui: ${e.message}`);
      process.exitCode = idle ? 0 : 1;
    })
    .on('close', (failed) => {
      if (!failed) console.log('Gravador encerrado.');
    })
    .resume();
}

function start(): void {
  mkdirSync(root, { recursive: true });
  // Any connection is a request to stop; it stays open until this process has ended.
  const lock = createServer((socket) => {
    socket.on('error', () => undefined);
    stop();
  });
  lock.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log('Já há um gravador rodando nesta pasta. Para encerrar: node gravar.mjs --parar');
  });
  lock.listen(lockPath, () => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const)
      process.on(signal, stop);
    void run().then((code) => process.exit(code));
  });
}

if (flags.parar) askToStop();
else start();
