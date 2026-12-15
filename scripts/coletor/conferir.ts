/**
 * Replays a recording through the collector, over SQLite with its real migration, and compares:
 * every stored row with the positions the source sent, the pace with the one the observation
 * pipeline computes from the same minutes, and the gaps with the failures put in.
 */
import { decodeMinute, toPosition, type Position } from '../../coletor/minuto';
import { WINDOW_S } from '../../coletor/ritmo';
import { onRequest } from '../../functions/api/ritmo';
import type { PaceAnswer } from '../../src/realtime/ritmo';
import { TrackRecorder } from '../eval/aprendizado/rastro';
import { loadNetwork } from '../eval/aprendizado/rede';
import { analyseTrack } from '../eval/aprendizado/travessias';
import { buildSegments } from '../eval/aprendizado/trechos';
import { buildPackedRoads } from './rede';
import { recordedMinutes, startReplay, type RecordedMinute, type Replay } from './reprise';

const RECORDING = 'fixtures/live/vehicles-2026-12-05.ndjson';
/**
 * Stretches that may differ in count or by more than MEDIAN_TOL_S: no inference in the collector.
 * 17 of 1196 differed before the day rules held an inferred line (hold, carry), 20 after.
 */
const MAX_DIFFERENT = 0.018;
const MEDIAN_TOL_S = 2;

type Pace = Map<string, { n: number; median: number }>;

function medianOf(values: number[]): number {
  values.sort((a, b) => a - b);
  return (values[(values.length - 1) >> 1]! + values[values.length >> 1]!) / 2;
}

/** The pace of the last half hour by the offline pipeline, from the same minutes. */
function pipelinePace(minutes: RecordedMinute[]): Pace {
  const net = loadNetwork();
  const index = buildSegments(net);
  const recorder = new TrackRecorder(net);
  for (const m of minutes) {
    // Speed is not stored by the collector.
    const vehicles = m.vehicles.map((v) => ({ ...v, s: null }));
    recorder.add({ file: '', at: m.at, silences: [], vehicles });
  }
  const since = minutes.at(-1)!.at / 1000 - WINDOW_S;
  const runs = new Map<string, number[]>();
  for (const track of recorder.tracks.values()) {
    for (const c of analyseTrack(track, index).crossings) {
      if (c.rule !== null || c.exit <= since) continue;
      const id = c.segment.stretch!.id;
      const list = runs.get(id);
      if (list) list.push(c.exit - c.enter);
      else runs.set(id, [c.exit - c.enter]);
    }
  }
  return new Map([...runs].map(([id, list]) => [id, { n: list.length, median: medianOf(list) }]));
}

async function rowsOf(replay: Replay, sql: string): Promise<Record<string, unknown>[]> {
  return (await replay.deps.db.prepare(sql).all()).results;
}

async function checkRows(replay: Replay, minutes: RecordedMinute[]): Promise<string[]> {
  const rows = await rowsOf(replay, 'SELECT minuto, dados FROM minutos ORDER BY minuto');
  if (rows.length !== minutes.length)
    return [`${rows.length} linhas para ${minutes.length} minutos`];
  const last = new Map<string, number>();
  const failures: string[] = [];
  for (const [k, m] of minutes.entries()) {
    const sent: Position[] = [];
    for (const v of m.vehicles) if (v.t > (last.get(v.i) ?? 0)) sent.push(toPosition(v));
    for (const p of sent) last.set(p.id, p.t);
    const stored = await decodeMinute(rows[k]!.dados as number[]);
    if (JSON.stringify(stored.positions) !== JSON.stringify(sent))
      failures.push(
        `minuto ${String(rows[k]!.minuto)}: posições gravadas diferentes das recebidas`,
      );
  }
  return failures;
}

async function checkPace(replay: Replay, minutes: RecordedMinute[]): Promise<string[]> {
  const published = JSON.parse(
    (await rowsOf(replay, 'SELECT texto FROM textos WHERE chave = 1'))[0]!.texto as string,
  ) as { trechos: [number, number, number][] };
  const ids = replay.packed.stretches;
  const ours: Pace = new Map(
    published.trechos.map(([stretch, n, median]) => [ids[stretch]!, { n, median }]),
  );
  const theirs = pipelinePace(minutes);
  const all = new Set([...ours.keys(), ...theirs.keys()]);
  const different = [...all].filter((id) => {
    const [a, b] = [ours.get(id), theirs.get(id)];
    return !a || !b || a.n !== b.n || Math.abs(a.median - b.median) > MEDIAN_TOL_S;
  });
  console.log(
    `coletor: ritmo igual ao da análise em ${all.size - different.length} de ${all.size} trechos`,
  );
  return different.length > all.size * MAX_DIFFERENT
    ? [`ritmo diferente em ${different.length} trechos: ${different.slice(0, 5).join(', ')}`]
    : [];
}

/** A cron delivered twice, a source that fails, one that stands still, and a cron that did not run. */
async function checkGaps(replay: Replay, minutes: RecordedMinute[]): Promise<string[]> {
  const start = minutes[0]!.scheduled;
  const at = (k: number): number => start + k * 60_000;
  const results: string[] = [];
  const run = async (m: Parameters<Replay['minute']>[0]): Promise<void> => {
    results.push((await replay.minute(m)).resultado);
  };
  const good = (k: number, n: number): RecordedMinute => ({ ...minutes[n]!, scheduled: at(k) });
  await run(good(0, 0));
  await run(good(0, 0));
  for (const k of [1, 2, 3]) await run({ scheduled: at(k), status: 503 });
  await run(good(4, 4));
  await run(good(5, 4));
  await run(good(8, 8));
  const gaps = (await rowsOf(replay, 'SELECT * FROM lacunas ORDER BY inicio')).map(
    (g) =>
      `${Number(g.inicio) - start / 60_000}-${Number(g.fim) - start / 60_000} ${String(g.causa)}`,
  );
  const got = `${results.join(' ')} | ${gaps.join(', ')} | ${replay.requests} pedidos`;
  const expected =
    'gravado repetido sem-resposta sem-resposta esperando gravado fonte-parada gravado' +
    ' | 1-3 sem-resposta, 5-5 fonte, 6-7 coletor | 6 pedidos';
  return got === expected ? [] : [`lacunas: ${got}\n  esperado: ${expected}`];
}

/** What a phone gets from /api/ritmo over the same database, with a clock at the recording's time. */
async function checkEndpoint(replay: Replay, last: RecordedMinute): Promise<string[]> {
  const ask = async (lines: string, env: object, etag = ''): Promise<Response> =>
    onRequest({
      request: new Request(`https://x/api/ritmo?linhas=${lines}`, {
        headers: { 'If-None-Match': etag },
      }),
      env,
    });
  const realNow = Date.now;
  const failures: string[] = [];
  const expect = (what: string, ok: boolean): void =>
    void (ok || failures.push(`/api/ritmo: ${what}`));
  try {
    const without = (await (await ask('1', {})).json()) as PaceAnswer;
    expect('sem banco', !without.ritmo && without.motivo === 'sem-banco');
    const env = { BANCO: replay.deps.db };
    Date.now = () => last.at;
    const line = last.vehicles.find((v) => v.r && v.p)!.r!;
    const res = await ask(line, env);
    const body = (await res.json()) as PaceAnswer;
    expect('com ritmo', body.ritmo !== null && Object.keys(body.ritmo.trechos).length > 0);
    expect('304', (await ask(line, env, `W/${res.headers.get('etag')}`)).status === 304);
    Date.now = () => last.at + 6 * 60_000;
    const late = (await (await ask(line, env)).json()) as PaceAnswer;
    expect('atrasado', !late.ritmo && late.motivo === 'atrasado');
  } finally {
    Date.now = realNow;
  }
  return failures;
}

export async function check(): Promise<string[]> {
  const packed = buildPackedRoads();
  const minutes = recordedMinutes(RECORDING);
  const replay = startReplay(packed);
  for (const m of minutes) await replay.minute(m);
  return [
    ...(await checkRows(replay, minutes)),
    ...(await checkPace(replay, minutes)),
    ...(await checkEndpoint(replay, minutes.at(-1)!)),
    ...(await checkGaps(startReplay(packed), minutes)),
  ];
}
