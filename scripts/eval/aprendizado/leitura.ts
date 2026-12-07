/**
 * Reads recordings in time order: `gravacoes/AAAA-MM-DD/HH.ndjson.gz` from the continuous recorder,
 * or the `.ndjson` files under `fixtures/live/`. One record per line: `{fetchedAt, payload}`.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { constants, gunzipSync } from 'node:zlib';
import { slimUpstream, type SlimVehicle } from '../../../src/realtime/wire';
import type { Gap } from '../../gravacoes';

export interface Snapshot {
  file: string;
  /** Epoch ms on the server's clock. */
  at: number;
  vehicles: SlimVehicle[];
  /** Silences the recorder noted since the snapshot before: ours (`ours`) or the source's. */
  silences: Gap[];
}

export interface ReadProblems {
  unreadableLines: number;
}

/** Recordings of other services kept beside the upstream ones. */
const NOT_UPSTREAM = new Set(['proxy.ndjson', 'competitor.ndjson']);

function listRecordings(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.ndjson(\.gz)?$/.test(f) && !NOT_UPSTREAM.has(basename(f)))
    .map((f) => join(path, f));
}

function readLines(file: string): string[] {
  const raw = readFileSync(file);
  // The recorder may still be writing the current hour: Z_SYNC_FLUSH decodes up to the cut.
  const text = file.endsWith('.gz')
    ? gunzipSync(raw, { finishFlush: constants.Z_SYNC_FLUSH })
    : raw;
  return text.toString('utf8').split('\n');
}

function* readSnapshots(file: string, problems: ReadProblems): Generator<Snapshot> {
  let silences: Gap[] = [];
  for (const line of readLines(file)) {
    if (!line.trim()) continue;
    const record = parseRecord(file, line);
    if (!record) problems.unreadableLines++;
    else if ('gap' in record) silences.push(record.gap);
    else {
      yield { ...record, silences };
      silences = [];
    }
  }
}

function parseRecord(file: string, line: string): Omit<Snapshot, 'silences'> | { gap: Gap } | null {
  let record: unknown;
  try {
    record = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof record !== 'object' || record === null) return null;
  if ('gap' in record) return { gap: record.gap as Gap };
  if (!('fetchedAt' in record) || !('payload' in record)) return null;
  const body = slimUpstream(record.payload);
  if (!body || typeof record.fetchedAt !== 'number') return null;
  // The night fixture was written by a clock 2 min slow: a response cannot precede its content.
  return { file, at: Math.max(record.fetchedAt, body.updatedAt), vehicles: body.v };
}

/** Every snapshot under `paths`, files ordered by their first record. */
export function* readRecordings(paths: string[], problems: ReadProblems): Generator<Snapshot> {
  const files = [...new Set(paths.flatMap(listRecordings))].flatMap((file) => {
    const first = readSnapshots(file, { unreadableLines: 0 }).next();
    return first.done ? [] : [{ file, at: first.value.at }];
  });
  files.sort((a, b) => a.at - b.at);
  for (const { file } of files) yield* readSnapshots(file, problems);
}
