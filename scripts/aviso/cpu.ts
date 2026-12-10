/**
 * Times the Durable Object's alarm at its worst: 150 alerts waiting on a real recording and 40 pushes
 * in the same cycle (docs/avisos.md, "Conferir").
 *
 *   node scripts/aviso/cpu.ts [--saida=ARQUIVO.json]
 *
 * Node, with the fleet and the push service answered from memory and the process at high priority, so
 * the elapsed time is close to processing time even on a busy computer. It is not Cloudflare's CPU
 * time, which only the deployed Worker shows.
 */
import { registerHooks } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import type { D1, D1Statement } from '../../coletor/banco';
import type { EncodedNetwork } from '../../src/data/codec';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.endsWith('.ts') &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        /* not a file: fall through */
      }
    }
    return nextResolve(specifier, context);
  },
});

const root = resolve(import.meta.dirname, '../..');
const load = async <T>(rel: string): Promise<T> =>
  (await import(pathToFileURL(join(root, rel)).href)) as T;
const { decodeNetwork } = await load<typeof import('../../src/data/codec')>('src/data/codec.ts');
const { feedTrajetoResolver } = await load<typeof import('../../src/engine/feedTrajeto')>(
  'src/engine/feedTrajeto.ts',
);
const { slimUpstream } =
  await load<typeof import('../../src/realtime/wire')>('src/realtime/wire.ts');
const cerca = await load<typeof import('../../src/aviso/cerca')>('src/aviso/cerca.ts');
const vapid = await load<typeof import('../../src/aviso/vapid')>('src/aviso/vapid.ts');
const { Avisos, PUSHES_POR_CICLO } =
  await load<typeof import('../../worker/avisos')>('worker/avisos.ts');
const { serviceDay } = await load<typeof import('../../coletor/banco')>('coletor/banco.ts');
const { AVISOS_MAX } =
  await load<typeof import('../../src/aviso/protocolo')>('src/aviso/protocolo.ts');

const saida = process.argv.find((a) => a.startsWith('--saida='))?.slice(8);
const ROUNDS = 100;
// Waiting in line for a processor is not CPU time; Windows' own thread CPU clock ticks in 16 ms.
setPriority(constants.priority.PRIORITY_HIGH);

const net = decodeNetwork(
  JSON.parse(readFileSync(join(root, 'public/data/network.json'), 'utf8')) as EncodedNetwork,
);
const labelled = feedTrajetoResolver(net);
const raw = readFileSync(join(root, 'fixtures/live/vehicles-2026-12-05.ndjson'), 'utf8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => JSON.stringify((JSON.parse(l) as { payload: unknown }).payload));
const slims = raw.map((p) => slimUpstream(JSON.parse(p))!);

/** Fences that fire between the second and the last of `SPAN` reads: one per bus followed. */
const SPAN = 12;
const fences: import('../../src/aviso/cerca').Cerca[] = [];
for (const t of net.trajetos) {
  const local = cerca.localizar(t.shape);
  const tracks = new Map<string, number[]>();
  for (let k = 0; k <= SPAN; k++) {
    for (const v of slims[2 + k]!.v) {
      const fix = labelled({
        lineId: v.r,
        trajetoId: v.p,
        sentido: v.d === 0 ? 'ida' : v.d === 1 ? 'volta' : null,
      } as never);
      if (v.r !== t.lineId || fix.trajetoId !== t.id) continue;
      const p = cerca.projetar(t.shape, v.a, v.o, local);
      if (p.lateralM > 40) continue;
      const list = tracks.get(v.i) ?? [];
      list[k] = p.s;
      tracks.set(v.i, list);
    }
  }
  for (const s of tracks.values()) {
    const a = s[0];
    const b = s[SPAN];
    if (a === undefined || b === undefined || b - a < 1200 || b > t.lengthM - 400) continue;
    const c = cerca.construirCerca(t.lineId, t, b - 100);
    if (c) fences.push(c);
  }
}

const hosts = [
  'fcm.googleapis.com/fcm/send',
  'web.push.apple.com',
  'updates.push.services.mozilla.com',
];
let read = 2;
let pushes = 0;
// The Durable Object reads every 16 s, so its once-a-minute table read falls on every fourth cycle.
let clock = Date.now();
Date.now = () => clock;
/** The collector's table: every bus in the recording with the last line it reported. */
const lines: Record<string, string> = {};
for (const sn of slims) for (const v of sn.v) if (v.r) lines[v.i] = v.r;
const statement: D1Statement = {
  bind: () => statement,
  all: async () => ({ results: [], meta: { changes: 0 } }),
};
const database = (texto: string): D1 => ({
  prepare: () => statement,
  batch: async () => [{ results: [{ texto }], meta: { changes: 0 } }],
});
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  if (init?.method === 'POST') {
    pushes++;
    return new Response(null, { status: 201 });
  }
  return new Response(raw[read]!);
}) as typeof fetch;

const chaves = await vapid.gerarChaves();
const times: number[] = [];
const withPushes: number[] = [];
/** Per read of the cycle: the first one fills each alert's memory. */
const byRead: number[][] = [];
let most = 0;

for (let round = 0; round < ROUNDS; round++) {
  const stored = new Map<string, Buffer>();
  const state = {
    storage: {
      // The same serialisation the Durable Object's storage applies.
      get: async <T>(k: string) => (stored.has(k) ? (deserialize(stored.get(k)!) as T) : undefined),
      put: async (k: string, v: unknown) => void stored.set(k, serialize(v)),
      setAlarm: async () => {},
    },
    blockConcurrencyWhile: <T>(fn: () => Promise<T>) => fn(),
  };
  const object = new Avisos(state, {
    VAPID_PUBLICA: chaves.publica,
    VAPID_PRIVADA: chaves.privada,
    BANCO: database(JSON.stringify({ dia: serviceDay(Math.floor(clock / 60_000)), l: lines })),
  });
  await Promise.resolve();
  for (let i = 0; i < AVISOS_MAX; i++) {
    const r = await object.fetch(
      new Request('https://parada.example/api/aviso', {
        method: 'POST',
        body: JSON.stringify({
          id: `cpu${String(i).padStart(6, '0')}`,
          endpoint: `https://${hosts[i % hosts.length]}/${i}`,
          cerca: fences[(i + round) % fences.length],
        }),
      }),
    );
    if (!r.ok) throw new Error(`alert ${i} refused: ${r.status}`);
  }
  for (read = 2; read <= 2 + SPAN + 3; read++) {
    clock += 16_000;
    const before = pushes;
    const t0 = performance.now();
    await object.alarm();
    const ms = performance.now() - t0;
    times.push(ms);
    (byRead[read - 2] ??= []).push(ms);
    const sent = pushes - before;
    most = Math.max(most, sent);
    if (sent === PUSHES_POR_CICLO) withPushes.push(ms);
  }
}

const pct = (xs: number[], p: number): number => {
  const s = Float64Array.from(xs).sort();
  return Math.round((s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN) * 10) / 10;
};
const result = {
  alerts: AVISOS_MAX,
  fences: fences.length,
  busesPerRead: slims[2]!.v.length,
  mostPushesInACycle: most,
  everyCycle: { n: times.length, p50Ms: pct(times, 0.5), p99Ms: pct(times, 0.99) },
  p99MsByRead: byRead.map((x) => pct(x, 0.99)),
  cyclesWith40Pushes: {
    n: withPushes.length,
    p50Ms: pct(withPushes, 0.5),
    p99Ms: pct(withPushes, 0.99),
    maxMs: pct(withPushes, 1),
  },
};
console.log(JSON.stringify(result, null, 2));
if (saida) writeFileSync(saida, JSON.stringify(result, null, 2));
