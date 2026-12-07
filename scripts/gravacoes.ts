/**
 * Files of the continuous recording (docs/gravacao.md), shared by the recorder and its report.
 *
 *   gravacoes/AAAA-MM-DD/HH.ndjson.gz          closed hour, always a whole gzip
 *   gravacoes/AAAA-MM-DD/HH.ndjson.gz.parcial  hour being written, one gzip member per line
 *
 * Day and hour are those of Cuiabá whatever the machine's time zone. Only the last member of a
 * `.parcial` can be cut by a crash; `recoverPartials` keeps the whole lines and closes the hour.
 */
import {
  appendFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { createGunzip, gzipSync } from 'node:zlib';

/** The source's measured cycle (docs/dados-moveis.md). */
export const SOURCE_PERIOD_MS = 15_900;

const CUIABA_OFFSET_MS = -4 * 3600_000; // no daylight saving time since 2019
const PARTIAL = '.parcial';

/**
 * A silence in the recording. `ours`: updates may have been published and not recorded (recorder
 * off, machine asleep, no answer); otherwise the source answered and had published nothing new.
 */
export interface Gap {
  from: number; // epoch ms
  to: number;
  missed: number; // estimated source updates lost
  ours: boolean;
  reason: string;
}

export interface RecordedVehicle {
  id: string;
  routeId: string | null;
}

/** `payload` is the source's body; a gap line has an empty one, which the replays skip. */
export interface RecordedLine {
  fetchedAt: number;
  payload: { updatedAt?: string; vehicles?: RecordedVehicle[] };
  gap?: Gap;
}

/** Cuiabá wall time as `AAAA-MM-DDTHH:MM:SS`. */
export const cuiabaTime = (ms: number): string =>
  new Date(ms + CUIABA_OFFSET_MS).toISOString().slice(0, 19);

/** Epoch ms of a Cuiabá day's midnight. */
export const dayStart = (day: string): number => Date.parse(`${day}T00:00:00Z`) - CUIABA_OFFSET_MS;

const errorCode = (e: unknown): string | undefined => (e as NodeJS.ErrnoException).code;

export function listDays(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
}

/** Paths of a day's hours, closed or still being written, in order. */
export function listHours(root: string, day: string): string[] {
  return readdirSync(join(root, day))
    .filter((f) => /^\d{2}\.ndjson\.gz(\.parcial)?$/.test(f))
    .sort()
    .map((f) => join(root, day, f));
}

export function dayBytes(root: string, day: string): number {
  if (!existsSync(join(root, day))) return 0;
  return listHours(root, day).reduce((sum, f) => sum + statSync(f).size, 0);
}

/** Whole lines of an hour; a cut or damaged tail ends the list instead of failing. */
export async function readLines(path: string): Promise<{ lines: string[]; damaged: boolean }> {
  const chunks: Buffer[] = [];
  let damaged = false;
  const input = createReadStream(path);
  const gunzip = createGunzip();
  input.on('error', (e) => gunzip.destroy(e));
  try {
    for await (const chunk of input.pipe(gunzip)) chunks.push(chunk as Buffer);
  } catch (e) {
    // Only bad gzip data may be dropped: an unreadable file (locked, denied) must stay as it is.
    if (!errorCode(e)?.startsWith('Z_')) throw e;
    damaged = true;
  }
  const lines = Buffer.concat(chunks).toString('utf8').split('\n');
  if (lines.pop() !== '') damaged = true;
  return { lines, damaged };
}

async function recoverPartial(partial: string): Promise<void> {
  const closed = partial.slice(0, -PARTIAL.length);
  const lines = (await readLines(partial)).lines;
  // Both exist only if a crash came between the rename and the removal below: same lines twice.
  const before = existsSync(closed) ? (await readLines(closed)).lines : [];
  const all = [...new Set([...before, ...lines])];
  if (all.length > 0) {
    const temporary = `${closed}.tmp`;
    writeFileSync(temporary, gzipSync(all.join('\n') + '\n'), { flush: true });
    renameSync(temporary, closed);
  }
  rmSync(partial);
}

/** Closes every hour a crash left open. Returns what could not be closed (retried next time). */
export async function recoverPartials(root: string): Promise<string[]> {
  const problems: string[] = [];
  for (const day of listDays(root)) {
    for (const f of listHours(root, day).filter((x) => x.endsWith(PARTIAL))) {
      try {
        await recoverPartial(f);
      } catch (e) {
        problems.push(`${f}: ${(e as Error).message}`);
      }
    }
  }
  return problems;
}

export async function lastLine(root: string): Promise<RecordedLine | null> {
  for (const day of listDays(root).reverse()) {
    for (const f of listHours(root, day).reverse()) {
      const line = (await readLines(f)).lines.at(-1);
      if (line) return JSON.parse(line) as RecordedLine;
    }
  }
  return null;
}

/** Appends lines to the hour they belong to; one hour open at a time. */
export class HourWriter {
  readonly root: string;
  private open: string | null = null; // path of the closed name

  constructor(root: string) {
    this.root = root;
  }

  async append(line: RecordedLine): Promise<void> {
    const [day = '', time = ''] = cuiabaTime(line.fetchedAt).split('T');
    const closed = join(this.root, day, `${time.slice(0, 2)}.ndjson.gz`);
    if (closed !== this.open) {
      this.close();
      await recoverPartials(this.root);
      mkdirSync(dirname(closed), { recursive: true });
      // Restarted within the hour: go on in the same file.
      if (existsSync(closed)) renameSync(closed, closed + PARTIAL);
      this.open = closed;
    }
    const partial = closed + PARTIAL;
    const size = existsSync(partial) ? statSync(partial).size : 0;
    try {
      appendFileSync(partial, gzipSync(JSON.stringify(line) + '\n', { level: 9 }), { flush: true });
    } catch (e) {
      // A half-written member would hide every line appended after it.
      if (existsSync(partial)) truncateSync(partial, size);
      throw e;
    }
  }

  /** On failure (a scanner holding the file) the hour stays `.parcial` until the next recovery. */
  close(): void {
    const closed = this.open;
    this.open = null;
    if (closed === null || !existsSync(closed + PARTIAL) || existsSync(closed)) return;
    try {
      renameSync(closed + PARTIAL, closed);
    } catch {
      /* recoverPartials closes it */
    }
  }
}
