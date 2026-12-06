/**
 * Records the live MTU vehicle feed for offline replay.
 *
 *   node scripts/eval/record.ts [minutes=45] [out=fixtures/live/<utc-stamp>.ndjson]
 *
 * Polls GET https://mapamtu.hopto.org/api/vehicles every 15 s (never faster) and appends one
 * NDJSON line per response whose `updatedAt` changed:
 *   {"fetchedAt": <epoch ms, our clock corrected by the response Date header>, "payload": <raw body>}
 * The clock correction is the median of (Date header - local midpoint of the request), so a slow
 * local clock (see docs/fontes.md) does not skew fix ages.
 */
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const URL_VEHICLES = 'https://mapamtu.hopto.org/api/vehicles';
const PERIOD_MS = 15_000;

const minutes = Number(process.argv[2] ?? 45);
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = process.argv[3] ?? `fixtures/live/vehicles-${stamp}.ndjson`;

const offsets: number[] = [];
function clockOffset(): number {
  if (offsets.length === 0) return 0;
  const s = [...offsets].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

async function poll(lastUpdated: string | null): Promise<string | null> {
  const t0 = Date.now();
  const res = await fetch(URL_VEHICLES, { headers: { accept: 'application/json' } });
  const body = await res.text();
  const t1 = Date.now();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const date = res.headers.get('date');
  // Date has 1 s resolution: it truncates, so add 500 ms to centre it.
  if (date) offsets.push(Date.parse(date) + 500 - (t0 + t1) / 2);
  const parsed = JSON.parse(body) as { updatedAt?: string };
  const updatedAt = parsed.updatedAt ?? null;
  if (updatedAt !== null && updatedAt === lastUpdated) return lastUpdated;
  const fetchedAt = Math.round(t1 + clockOffset());
  await appendFile(out, `{"fetchedAt":${fetchedAt},"payload":${body}}\n`);
  return updatedAt;
}

async function main(): Promise<void> {
  await mkdir(dirname(out), { recursive: true });
  const end = Date.now() + minutes * 60_000;
  let last: string | null = null;
  let n = 0;
  while (Date.now() < end) {
    const started = Date.now();
    try {
      const next = await poll(last);
      if (next !== last) n++;
      last = next;
      console.log(
        `${new Date().toISOString()} snapshots=${n} updatedAt=${last} offset=${clockOffset()}ms`,
      );
    } catch (e) {
      console.error(`${new Date().toISOString()} error: ${(e as Error).message}`);
    }
    const wait = PERIOD_MS - (Date.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
  console.log(`done: ${n} snapshots in ${out}`);
}

void main();
