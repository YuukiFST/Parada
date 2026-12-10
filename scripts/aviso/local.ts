/**
 * Runs the real Worker and its Durable Object locally (Wrangler's workerd, no Cloudflare account) against
 * a stand-in fleet and a stand-in push service, and checks what "Me avise" with the app closed does
 * (docs/avisos.md, "Conferir").
 *
 *   node scripts/aviso/local.ts [--sem-chaves] [--saida=ARQUIVO.json]
 *
 * The fleet is a recording (fixtures/live) served one snapshot per read, so a read cycle of 1 s replays
 * a few minutes of buses. The stand-in push service records each POST. Wrangler is not a project
 * dependency: `npx` fetches it (the same as coletor/README.md). Everything it writes goes to a
 * temporary folder, removed at the end.
 */
import { registerHooks } from 'node:module';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingMessage } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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

const args = process.argv.slice(2);
const SEM_CHAVES = args.includes('--sem-chaves');
const saida = args.find((a) => a.startsWith('--saida='))?.slice(8);
const PORT = 8790;
const MOCK = 8791;
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const results: { check: string; ok: boolean; detail: string }[] = [];
function check(name: string, ok: boolean, detail: string): void {
  results.push({ check: name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
}

// ── The fleet: a recording, one snapshot per read ───────────────────────────────────────────────
const net = decodeNetwork(
  JSON.parse(readFileSync(join(root, 'public/data/network.json'), 'utf8')) as EncodedNetwork,
);
const labelled = feedTrajetoResolver(net);
const payloads = readFileSync(join(root, 'fixtures/live/vehicles-2026-12-05.ndjson'), 'utf8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => (JSON.parse(l) as { payload: unknown }).payload);
const slims = payloads.map((p) => slimUpstream(p)!);

/** A bus and a point it reaches `ahead` snapshots after `from`: the fence's target, and when it should fire. */
function pickCase(from: number, ahead: number, skip = new Set<string>()) {
  for (const t of net.trajetos) {
    const local = cerca.localizar(t.shape);
    const tracks = new Map<string, number[]>();
    for (let k = from; k <= from + ahead; k++) {
      for (const v of slims[k]!.v) {
        const fix = labelled({
          lineId: v.r,
          trajetoId: v.p,
          sentido: v.d === 0 ? 'ida' : v.d === 1 ? 'volta' : null,
        } as never);
        if (v.r !== t.lineId || fix.trajetoId !== t.id || skip.has(v.i)) continue;
        const p = cerca.projetar(t.shape, v.a, v.o, local);
        if (p.lateralM > 40) continue;
        const list = tracks.get(v.i) ?? [];
        list[k - from] = p.s;
        tracks.set(v.i, list);
      }
    }
    for (const [bus, s] of tracks) {
      const a = s[0];
      const b = s[ahead];
      if (a === undefined || b === undefined || b - a < 1200 || b - a > 3500 || b > t.lengthM - 400)
        continue;
      // Advancing the whole way, so "two reads advancing" holds before the target.
      let rising = true;
      for (let k = 1; k <= ahead; k++) if (s[k] !== undefined && s[k]! < s[k - 1]!) rising = false;
      const alvo = b - 100;
      const c = rising && cerca.construirCerca(t.lineId, t, alvo);
      if (c) return { bus, cerca: c, trajeto: t.id };
    }
  }
  return null;
}

// ── Stand-ins: the fleet source and the push service ────────────────────────────────────────────
interface Hit {
  at: number;
  name: string;
  auth: string;
  ttl: string;
  urgency: string;
  bytes: number;
  /** The header as sent: FCM refuses a POST without it. */
  length: string | undefined;
  snapshot: number;
}
const hits: Hit[] = [];
const fleetReads: number[] = [];
let next = 0;
const body = (req: IncomingMessage): Promise<number> =>
  new Promise((res) => {
    let n = 0;
    req.on('data', (c: Buffer) => (n += c.length));
    req.on('end', () => res(n));
  });
const mock = createServer((req, res) => {
  void (async () => {
    if (req.url === '/frota') {
      fleetReads.push(Date.now());
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(payloads[Math.min(next++, payloads.length - 1)]));
      return;
    }
    const bytes = await body(req);
    const name = (req.url ?? '').split('/').pop() ?? '';
    hits.push({
      at: Date.now(),
      name,
      auth: String(req.headers.authorization ?? ''),
      ttl: String(req.headers.ttl ?? ''),
      urgency: String(req.headers.urgency ?? ''),
      bytes,
      length: req.headers['content-length'],
      snapshot: next,
    });
    res.statusCode = name.startsWith('gone') ? 410 : name.startsWith('fail') ? 500 : 201;
    res.end();
  })();
});
await new Promise<void>((r) => mock.listen(MOCK, '127.0.0.1', r));

// ── Wrangler ────────────────────────────────────────────────────────────────────────────────────
const dir = mkdtempSync(join(tmpdir(), 'parada-aviso-'));
mkdirSync(join(dir, 'dist'));
writeFileSync(join(dir, 'dist', 'index.html'), '<!doctype html><title>x</title>');
const chaves = await vapid.gerarChaves();
writeFileSync(
  join(dir, '.dev.vars'),
  SEM_CHAVES ? '' : `VAPID_PUBLICA=${chaves.publica}\nVAPID_PRIVADA=${chaves.privada}\n`,
);
const config = {
  name: 'parada-local',
  main: join(root, 'worker/index.ts').replace(/\\/g, '/'),
  compatibility_date: '2026-12-05',
  assets: {
    directory: join(dir, 'dist').replace(/\\/g, '/'),
    binding: 'ASSETS',
    run_worker_first: ['/api/*'],
  },
  durable_objects: { bindings: [{ name: 'AVISOS', class_name: 'Avisos' }] },
  migrations: [{ tag: 'avisos-v1', new_sqlite_classes: ['Avisos'] }],
  vars: {
    FROTA_URL: `http://127.0.0.1:${MOCK}/frota`,
    PUSH_LOCAL: `127.0.0.1:${MOCK}`,
    CICLO_MS: '1000',
    VALIDADE_MS: '30000',
    // Every request here comes from one address: just above the 50 alerts the load check sets.
    AVISOS_POR_CLIENTE: '51',
  },
};
writeFileSync(join(dir, 'wrangler.jsonc'), JSON.stringify(config));

let wrangler: ChildProcess | null = null;
function stop(): void {
  try {
    if (wrangler?.pid)
      execFileSync('taskkill', ['/pid', String(wrangler.pid), '/t', '/f'], { stdio: 'ignore' });
  } catch {
    wrangler?.kill();
  }
  mock.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* a still-open file: the system's temporary folder takes it later */
  }
}
process.on('exit', stop);

wrangler = spawn(
  'npx',
  [
    '--yes',
    'wrangler@4.172.1',
    'dev',
    '-c',
    join(dir, 'wrangler.jsonc'),
    '--port',
    String(PORT),
    '--persist-to',
    join(dir, 'state'),
  ],
  { cwd: dir, shell: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1' } },
);
let log = '';
wrangler.stdout?.on('data', (d: Buffer) => (log += d));
wrangler.stderr?.on('data', (d: Buffer) => (log += d));

for (let i = 0; i < 120; i++) {
  try {
    if ((await fetch(`${base}/api/aviso`)).ok) break;
  } catch {
    /* not up yet */
  }
  await sleep(1000);
  if (i === 119) {
    console.error(log.slice(-2000));
    throw new Error('wrangler did not start');
  }
}

const post = (path: string, data: unknown) =>
  fetch(`${base}${path}`, { method: 'POST', body: JSON.stringify(data) });
const endpoint = (name: string) => `http://127.0.0.1:${MOCK}/push/${name}`;

try {
  const info = (await (await fetch(`${base}/api/aviso`)).json()) as {
    disponivel: boolean;
    chave: string | null;
  };
  if (SEM_CHAVES) {
    check(
      'without the VAPID secret the door says unavailable',
      !info.disponivel && info.chave === null,
      JSON.stringify(info),
    );
    const r = await post('/api/aviso', { id: 'abcdefgh1', endpoint: endpoint('x'), cerca: {} });
    check('and a request is refused with 503', r.status === 503, `status ${r.status}`);
  } else {
    check(
      'the public key is served',
      info.disponivel && info.chave === chaves.publica,
      `disponivel ${info.disponivel}`,
    );

    const c1 = pickCase(2, 12);
    if (!c1) throw new Error('no bus case in the recording');

    // Refusals: an endpoint that is not a push service, a fence that is not one, a body too large.
    const bad1 = await post('/api/aviso', {
      id: 'badendpoint1',
      endpoint: 'https://example.com/x',
      cerca: c1.cerca,
    });
    const bad2 = await post('/api/aviso', {
      id: 'badfence001',
      endpoint: endpoint('a'),
      cerca: { linha: 'x', trecho: [1, 2], alvoM: 5 },
    });
    const bad3 = await fetch(`${base}/api/aviso`, { method: 'POST', body: 'x'.repeat(3000) });
    check(
      'refuses a foreign endpoint, a bad fence and a big body',
      bad1.status === 400 && bad2.status === 400 && bad3.status === 413,
      `${bad1.status} ${bad2.status} ${bad3.status}`,
    );

    // One alert fires once, empty, with a valid VAPID header.
    next = 2;
    const ok = await post('/api/aviso', {
      id: 'fires0001',
      endpoint: endpoint('fires'),
      cerca: c1.cerca,
    });
    // A cancelled alert and one whose subscription is gone, set at the same time.
    const c2 = pickCase(2, 12, new Set([c1.bus]));
    const okCancel = await post('/api/aviso', {
      id: 'cancel001',
      endpoint: endpoint('cancel'),
      cerca: (c2 ?? c1).cerca,
    });
    await fetch(`${base}/api/aviso?id=cancel001`, { method: 'DELETE' });
    const okGone = await post('/api/aviso', {
      id: 'gone00001',
      endpoint: endpoint('gone'),
      cerca: c1.cerca,
    });
    check(
      'accepts three valid alerts',
      ok.ok && okCancel.ok && okGone.ok,
      `${ok.status} ${okCancel.status} ${okGone.status}`,
    );

    for (let i = 0; i < 40 && !hits.some((h) => h.name === 'gone'); i++) await sleep(500);
    await sleep(2500);
    const fires = hits.filter((h) => h.name === 'fires');
    const f = fires[0];
    check('the alert pushed exactly once', fires.length === 1, `${fires.length} push(es)`);
    check(
      'the push is empty with Content-Length 0, urgent, with a TTL',
      !!f && f.bytes === 0 && f.length === '0' && f.urgency === 'high' && Number(f.ttl) > 0,
      f
        ? `${f.bytes} bytes, Content-Length ${f.length}, TTL ${f.ttl}, Urgency ${f.urgency}`
        : 'no push',
    );
    // The bus reaches the target near snapshot 14 (from 2, 12 ahead, the target 100 m before it).
    check(
      'it fired near where the bus crossed',
      !!f && f.snapshot >= 10 && f.snapshot <= 16,
      `after snapshot read ${f?.snapshot}`,
    );

    let jwtOk = false;
    let jwtDetail = 'no header';
    if (f) {
      const m = /^vapid t=([^,]+), k=(.+)$/.exec(f.auth);
      if (m) {
        const [h, c, sig] = m[1]!.split('.');
        const key = await crypto.subtle.importKey(
          'raw',
          vapid.fromBase64url(m[2]!) as BufferSource,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify'],
        );
        const valid = await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          vapid.fromBase64url(sig!) as BufferSource,
          new TextEncoder().encode(`${h}.${c}`),
        );
        const claims = JSON.parse(new TextDecoder().decode(vapid.fromBase64url(c!))) as {
          aud: string;
          exp: number;
          sub: string;
        };
        jwtOk =
          valid &&
          m[2] === chaves.publica &&
          claims.aud === `http://127.0.0.1:${MOCK}` &&
          claims.exp - Date.now() / 1000 < 86400 &&
          claims.sub.startsWith('http');
        jwtDetail = `signature ${valid}, aud ${claims.aud}, sub ${claims.sub}`;
      }
    }
    check('the VAPID header verifies against the public key', jwtOk, jwtDetail);
    check(
      'a cancelled alert sent nothing',
      !hits.some((h) => h.name === 'cancel'),
      `${hits.filter((h) => h.name === 'cancel').length} push(es)`,
    );
    const status = (await (
      await fetch(`${base}/api/aviso?ids=fires0001,gone00001,cancel001`)
    ).json()) as { disparados: { id: string }[] };
    check(
      'the server tells the worker which alert fired',
      status.disparados.length === 1 && status.disparados[0]!.id === 'fires0001',
      JSON.stringify(status.disparados),
    );
    check(
      'a 410 from the push service drops the alert (never marked fired)',
      !status.disparados.some((d) => d.id === 'gone00001'),
      'gone00001 absent',
    );

    // No alert left waiting: the reads stop.
    await sleep(3000);
    const n0 = fleetReads.length;
    await sleep(4000);
    check(
      'with no alert waiting the fleet is not read',
      fleetReads.length === n0,
      `${fleetReads.length - n0} reads in 4 s`,
    );

    // An alert that never fires ends at 30 s (VALIDADE_MS in this run; 2 h in production) and the reads stop.
    next = 0;
    const never = await post('/api/aviso', {
      id: 'never0001',
      endpoint: endpoint('never'),
      cerca: { ...c1.cerca, linha: 'sem-onibus' },
    });
    const t0 = Date.now();
    await sleep(1500);
    const reading = fleetReads.length > n0;
    await sleep(33000 - (Date.now() - t0));
    const n1 = fleetReads.length;
    await sleep(3000);
    check(
      'an alert that never fires is read while it lasts and then dropped',
      never.ok && reading && fleetReads.length === n1,
      `reads before end ${n1 - n0}, after ${fleetReads.length - n1}`,
    );

    // 50 alerts at once, 10 phones: pushes stay within the subrequest limit and all arrive.
    const c3 = pickCase(2, 12);
    next = 2;
    hits.length = 0;
    const sets = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        post('/api/aviso', {
          id: `many${String(i).padStart(5, '0')}`,
          endpoint: endpoint(`phone${i % 10}`),
          cerca: c3!.cerca,
        }),
      ),
    );
    check(
      '50 alerts on 10 phones are accepted up to 5 per phone',
      sets.filter((r) => r.ok).length === 50,
      `${sets.filter((r) => r.ok).length} accepted`,
    );
    const limit = await post('/api/aviso', {
      id: 'extra0001',
      endpoint: endpoint('phone0'),
      cerca: c3!.cerca,
    });
    check('a sixth alert on one phone is refused', limit.status === 429, `status ${limit.status}`);
    const last = await post('/api/aviso', {
      id: 'extra0002',
      endpoint: endpoint('phone10'),
      cerca: { ...c3!.cerca, linha: 'sem-onibus' },
    });
    const over = await post('/api/aviso', {
      id: 'extra0003',
      endpoint: endpoint('phone11'),
      cerca: c3!.cerca,
    });
    check(
      'past the limit of one address, a new phone there is refused',
      last.ok && over.status === 429,
      `51st ${last.status}, 52nd ${over.status}`,
    );
    for (let i = 0; i < 40 && hits.length < 50; i++) await sleep(500);
    check(
      'all 50 pushed, one cycle apart at most',
      hits.length === 50,
      `${hits.length} pushes in ${hits.length ? Math.round((hits.at(-1)!.at - hits[0]!.at) / 100) / 10 : 0} s`,
    );
  }
} finally {
  const failed = results.filter((r) => !r.ok);
  if (saida) writeFileSync(saida, JSON.stringify(results, null, 2));
  console.log(`${results.length - failed.length}/${results.length} checks passed`);
  stop();
  process.exitCode = failed.length ? 1 : 0;
}
