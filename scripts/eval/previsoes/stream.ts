/** Recordings as a stream, one response at a time: `.ndjson`, `.ndjson.gz`, or folders of them. */
import { createReadStream, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { constants, createGunzip } from 'node:zlib';
import type { RecordedLine } from '../invariants';

const IS_RECORDING = /\.ndjson(\.gz)?$/;

export interface RecordingFile {
  path: string;
  first: number;
}
/** Lines and files that could not be read, reported so a damaged recording is never silent. */
export const damage = { lines: 0, files: [] as string[] };

async function* rawLines(path: string): AsyncGenerator<string> {
  const file = createReadStream(path, { highWaterMark: 1 << 20 });
  // Z_SYNC_FLUSH: a .gz the recorder is still writing yields what it has instead of an error.
  const gunzip = createGunzip({ finishFlush: constants.Z_SYNC_FLUSH });
  const input = path.endsWith('.gz') ? pipeline(file, gunzip, () => undefined) : file;
  const text = new TextDecoder();
  let rest = '';
  try {
    for await (const chunk of input as AsyncIterable<Uint8Array>) {
      const lines = (rest + text.decode(chunk, { stream: true })).split('\n');
      rest = lines.pop()!;
      for (const line of lines) if (line.trim() && !isGap(line)) yield line;
    }
  } catch (e) {
    // Only a corrupt archive: what came before the damage was already delivered.
    if (!(e instanceof Error && 'code' in e && String(e.code).startsWith('Z_'))) throw e;
    if (!damage.files.includes(path)) damage.files.push(path);
  } finally {
    file.destroy();
  }
  if (rest.trim() && !isGap(rest)) yield rest;
}

/**
 * A silence noted by the recorder (scripts/gravacoes.ts). It carries the `fetchedAt` of the update
 * that ends it, so taken as a record it would make that update a repeated instant.
 */
const isGap = (line: string): boolean => /"payload":\{\},"gap":/.test(line.slice(0, 80));

function parse(line: string): RecordedLine | null {
  try {
    const r = JSON.parse(line) as Partial<RecordedLine> | null;
    if (r && typeof r.fetchedAt === 'number') return { fetchedAt: r.fetchedAt, payload: r.payload };
  } catch {
    // counted below
  }
  damage.lines++;
  return null;
}

/** `fetchedAt` without parsing the 135 kB payload after it. */
function timeOf(line: string): number | null {
  const m = /^\s*\{\s*"fetchedAt"\s*:\s*(\d+)/.exec(line.slice(0, 80));
  return m ? Number(m[1]) : (parse(line)?.fetchedAt ?? null);
}

async function* times(path: string): AsyncGenerator<number> {
  for await (const line of rawLines(path)) {
    const t = timeOf(line);
    if (t !== null) yield t;
  }
}

/** Every recording under `paths`, oldest first (by content: file names do not sort by time). */
export async function listRecordings(paths: readonly string[]): Promise<RecordingFile[]> {
  const found = paths.flatMap((p) =>
    statSync(p).isDirectory()
      ? readdirSync(p, { recursive: true, encoding: 'utf8' })
          .filter((f) => IS_RECORDING.test(f))
          .map((f) => join(p, f))
      : [p],
  );
  const out: RecordingFile[] = [];
  for (const path of found) {
    for await (const first of times(path)) {
      out.push({ path, first });
      break;
    }
  }
  return out.sort((a, b) => a.first - b.first);
}

/** Files that can hold a record in [from, to): one whose successor also starts before `from` cannot. */
const overlapping = (files: readonly RecordingFile[], from: number, to: number): RecordingFile[] =>
  files.filter((f, i) => f.first < to && (files[i + 1]?.first ?? Infinity) >= from);

/** Records with from <= fetchedAt < to, in increasing time; repeated instants are dropped. */
export async function* records(
  files: readonly RecordingFile[],
  from = -Infinity,
  to = Infinity,
): AsyncGenerator<RecordedLine> {
  let last = -Infinity;
  for (const { path } of overlapping(files, from, to)) {
    for await (const line of rawLines(path)) {
      const t = timeOf(line);
      if (t === null || t < from || t <= last) continue;
      if (t >= to) break;
      const r = parse(line);
      if (!r) continue;
      last = t;
      yield r;
    }
  }
}

/** Only the instants of the records, in increasing order. */
export async function* instants(files: readonly RecordingFile[]): AsyncGenerator<number> {
  let last = -Infinity;
  for (const { path } of files) {
    for await (const t of times(path)) {
      if (t <= last) continue;
      last = t;
      yield t;
    }
  }
}
