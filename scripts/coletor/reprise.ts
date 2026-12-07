/** Feeds recorded answers of the source to the real collector, one per minute. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from '../eval/aprendizado/rede';
import { slimUpstream, type SlimVehicle } from '../../src/realtime/wire';
import { collect, type CollectorDeps, type RunLog } from '../../coletor/coletar';
import { unpackRoads, type PackedRoads } from '../../coletor/rede';
import { localD1 } from './banco';

export interface RecordedMinute {
  /** Scheduled time of the cron, epoch ms. */
  scheduled: number;
  /** When the answer arrived, epoch ms. */
  at: number;
  /** The answer's text, as the Worker receives it. */
  text: string;
  vehicles: SlimVehicle[];
}

/** The first recorded answer of each minute. */
export function recordedMinutes(file: string): RecordedMinute[] {
  const out = new Map<number, RecordedMinute>();
  for (const line of readFileSync(resolve(ROOT, file), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const record = JSON.parse(line) as { fetchedAt: number; payload: unknown };
    const body = slimUpstream(record.payload);
    if (!body) continue;
    const at = Math.max(record.fetchedAt, body.updatedAt);
    const minute = Math.floor(at / 60_000);
    if (out.has(minute)) continue;
    const text = JSON.stringify(record.payload);
    out.set(minute, { scheduled: minute * 60_000, at, text, vehicles: body.v });
  }
  return [...out.values()];
}

export interface Replay {
  packed: PackedRoads;
  deps: CollectorDeps;
  /** Answer of the next request: a recorded minute, or an HTTP status. */
  minute(m: RecordedMinute | { scheduled: number; status: number }): Promise<RunLog>;
  requests: number;
}

export function startReplay(packed: PackedRoads): Replay {
  const roads = unpackRoads(packed);
  let now = 0;
  let answer = (): Response => new Response(null, { status: 500 });
  const replay: Replay = {
    packed,
    requests: 0,
    deps: {
      db: localD1(),
      roads,
      source: 'https://fonte.invalid/',
      fetch: () => {
        replay.requests++;
        return Promise.resolve(answer());
      },
      now: () => now,
    },
    minute(m) {
      now = 'at' in m ? m.at : m.scheduled;
      answer = () =>
        'text' in m ? new Response(m.text) : new Response(null, { status: m.status });
      return collect(replay.deps, m.scheduled);
    },
  };
  return replay;
}
