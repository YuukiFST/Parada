/**
 * The collector's minute: one request to the source, one compressed row, the stretches buses just
 * drove, the published pace and the line memory.
 */
import type { CollectedMemory } from '../src/realtime/memoria';
import { slimUpstream, type SlimBody } from '../src/realtime/wire';
import {
  TEXT,
  readText,
  serviceDay,
  textOf,
  writeText,
  type D1,
  type D1Statement,
  type LastLines,
} from './banco';
import { remember, type Follow } from './memoria';
import { encodeMinute, toPosition, type Position } from './minuto';
import { stretchNames, type Roads } from './rede';
import { inWindow, paceText } from './ritmo';
import { advanceTrails, type BusTrail, type Traversal } from './trilhas';

const TIMEOUT_MS = 8000;
const KEEP_MINUTES = 35 * 24 * 60;
/** Expired rows removed per minute: more than one, to catch up after a pause. */
const EXPIRE_PER_MINUTE = 5;
const REMEMBER_S = 2 * 3600;
const MAX_WAIT_MIN = 10;
const MAX_RETRY_AFTER_MIN = 60;

export interface CollectorDeps {
  db: D1;
  roads: Roads;
  source: string;
  fetch: typeof fetch;
  now: () => number;
}

type Cause = 'coletor' | 'sem-resposta' | 'fonte';

interface Control {
  pedido: number;
  concluido: number;
  atualizado: number;
  falhas: number;
  espera_ate: number;
  lacuna: number | null;
  lacuna_causa: Cause | null;
  dia: string;
  linhas_hoje: number;
  lacuna_hoje: number;
}

type Answer = { body: SlimBody } | { failure: string; waitMin: number };

async function ask(deps: CollectorDeps): Promise<Answer> {
  // Cleared below: a pending timer keeps the Durable Object running, and billed, until it fires.
  const abort = new AbortController();
  const timer = setTimeout(
    () => abort.abort(new DOMException('fonte lenta', 'TimeoutError')),
    TIMEOUT_MS,
  );
  try {
    const res = await deps.fetch(deps.source, {
      signal: abort.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      await res.body?.cancel();
      const refused = res.status === 403 || res.status === 429;
      const asked = Math.ceil(Number(res.headers.get('retry-after') ?? 0) / 60) || 0;
      return {
        failure: `http ${res.status}`,
        waitMin: Math.max(refused ? MAX_WAIT_MIN : 0, Math.min(asked, MAX_RETRY_AFTER_MIN)),
      };
    }
    const body = slimUpstream(await res.json());
    return body ? { body } : { failure: 'resposta ilegível', waitMin: 0 };
  } catch (e) {
    return { failure: e instanceof Error ? e.name : 'erro', waitMin: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/** Add one when the texts in `textos` change shape: what is stored is then rebuilt. */
const FORMAT = 1;
const stateVersion = (roads: Roads): string => `${roads.version}.${FORMAT}`;

/** What `TEXT.trails` holds. */
interface Trails {
  v: string;
  /** Time of the last position of every bus, with or without a line. */
  seen: Record<string, number>;
  buses: BusTrail[];
  recent: Traversal[];
  /** Unlabelled buses being followed (coletor/memoria.ts). */
  follows?: Follow[];
}
/** The stored trails, or null when there are none or they were made for another network or format. */
function parseTrails(roads: Roads, text: string | null): Trails | null {
  // SAFETY: only `collect` writes this text. Verified by: scripts/coletor/conferir.mjs
  const value = text === null ? null : (JSON.parse(text) as Trails);
  return value?.v === stateVersion(roads) ? value : null;
}

/** Writes a gap, or extends the one that began at `from`. */
function gap(db: D1, from: number, to: number, cause: Cause, detail: string): D1Statement {
  return db
    .prepare(
      'INSERT INTO lacunas (inicio, fim, causa, detalhe) VALUES (?, ?, ?, ?) ON CONFLICT (inicio) DO UPDATE SET fim = excluded.fim',
    )
    .bind(from, to, cause, detail);
}

function saveControl(db: D1, c: Control): D1Statement {
  return db
    .prepare(
      'UPDATE estado SET concluido = ?, atualizado = ?, falhas = ?, espera_ate = ?, lacuna = ?, lacuna_causa = ?, dia = ?, linhas_hoje = ?, lacuna_hoje = ? WHERE id = 1',
    )
    .bind(
      c.concluido,
      c.atualizado,
      c.falhas,
      c.espera_ate,
      c.lacuna,
      c.lacuna_causa,
      c.dia,
      c.linhas_hoje,
      c.lacuna_hoje,
    );
}

/** Log line of one run, also its result. */
export interface RunLog {
  minuto: number;
  resultado: 'gravado' | 'sem-resposta' | 'fonte-parada' | 'esperando' | 'repetido';
  detalhe?: string;
  frota?: number;
  novas?: number;
  bytes?: number;
  passagens?: number;
}

export async function collect(deps: CollectorDeps, scheduledMs: number): Promise<RunLog> {
  const { db, roads } = deps;
  const minuto = Math.floor(scheduledMs / 60_000);
  // Claimed in one transaction before asking: a cron delivered twice still asks once.
  const [before, claim, trailsText, linesText, memoryText] = await db.batch([
    db.prepare('SELECT * FROM estado WHERE id = 1'),
    db
      .prepare('UPDATE estado SET pedido = ?1 WHERE id = 1 AND pedido < ?1 AND espera_ate <= ?1')
      .bind(minuto),
    readText(db, TEXT.trails),
    readText(db, TEXT.lines),
    readText(db, TEXT.memory),
  ]);
  // SAFETY: the columns of `estado` (migrations/0001_inicio.sql), whose only row the migration inserts.
  const control = before!.results[0] as unknown as Control;
  if (claim!.meta.changes === 0)
    return { minuto, resultado: control.pedido >= minuto ? 'repetido' : 'esperando' };

  const answer = await ask(deps);
  const writes: D1Statement[] = [];
  const next: Control = { ...control, concluido: minuto };
  const today = serviceDay(minuto);
  if (control.dia !== today) Object.assign(next, { dia: today, linhas_hoje: 0, lacuna_hoje: 0 });

  // Minutes since the last finished run: planned waits belong to the open gap, the rest is ours.
  const expected = Math.max(control.concluido + 1, control.espera_ate);
  const waited = expected - control.concluido - 1;
  const missed = control.concluido === 0 ? 0 : minuto - expected;
  if (control.lacuna !== null && control.lacuna_causa && waited > 0) {
    writes.push(gap(db, control.lacuna, expected - 1, control.lacuna_causa, ''));
    next.lacuna_hoje += waited;
  }
  if (missed > 0) {
    writes.push(gap(db, expected, minuto - 1, 'coletor', 'cron não rodou ou não terminou'));
    next.lacuna_hoje += missed;
    next.lacuna = next.lacuna_causa = null;
  }
  const silent = (cause: Cause, detail: string): void => {
    if (next.lacuna === null || next.lacuna_causa !== cause) {
      next.lacuna = minuto;
      next.lacuna_causa = cause;
    }
    writes.push(gap(db, next.lacuna, minuto, cause, detail));
    next.lacuna_hoje++;
  };

  if ('failure' in answer) {
    next.falhas++;
    // 1, 2, 4, 8, then every 10 min.
    next.espera_ate =
      minuto + Math.max(answer.waitMin, Math.min(2 ** (next.falhas - 1), MAX_WAIT_MIN));
    silent('sem-resposta', answer.failure);
    await db.batch([...writes, saveControl(db, next)]);
    return { minuto, resultado: 'sem-resposta', detalhe: answer.failure };
  }
  next.falhas = 0;
  next.espera_ate = 0;

  const { updatedAt, v } = answer.body;
  const at = Math.round(Math.max(deps.now(), updatedAt) / 1000);
  const trails = parseTrails(roads, textOf(trailsText));
  const seen = trails?.seen ?? {};
  const positions: Position[] = [];
  const nowSeen: Record<string, number> = {};
  // A bus that leaves the feed for a while may come back with the same old position.
  for (const id in seen) if (at - seen[id]! < REMEMBER_S) nowSeen[id] = seen[id]!;
  for (const bus of v) {
    const last = seen[bus.i] ?? 0;
    nowSeen[bus.i] = Math.max(last, bus.t);
    if (bus.t > last) positions.push(toPosition(bus));
  }
  if (updatedAt === control.atualizado || positions.length === 0) {
    silent('fonte', updatedAt === control.atualizado ? 'sem atualização' : 'sem posição nova');
    await db.batch([...writes, saveControl(db, { ...next, atualizado: updatedAt })]);
    return { minuto, resultado: 'fonte-parada', frota: v.length };
  }
  next.lacuna = next.lacuna_causa = null;
  next.atualizado = updatedAt;
  next.linhas_hoje++;

  // SAFETY: only this function writes `TEXT.lines`.
  const stored = JSON.parse(textOf(linesText) ?? 'null') as LastLines | null;
  const lines: LastLines = stored?.dia === today ? stored : { dia: today, l: {} };
  for (const p of positions) if (p.line) lines.l[p.id] = p.line;

  const dados = await encodeMinute({ at, positions });
  writes.push(
    db
      .prepare(
        'INSERT OR REPLACE INTO minutos (minuto, dia, frota, novas, dados) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(minuto, today, v.length, positions.length, dados),
    db
      .prepare(
        'DELETE FROM minutos WHERE minuto IN (SELECT minuto FROM minutos WHERE minuto < ? ORDER BY minuto LIMIT ?)',
      )
      .bind(minuto - KEEP_MINUTES, EXPIRE_PER_MINUTE),
    saveControl(db, next),
    writeText(db, TEXT.lines, JSON.stringify(lines)),
  );
  // The positions are safe before the pace is worked out: if the CPU limit ends the run below, only
  // the pace is late, and the next row repeats some positions.
  await db.batch(writes);

  const { trails: buses, traversals } = advanceTrails(roads, trails?.buses ?? [], positions, at);
  const recent = inWindow([...(trails?.recent ?? []), ...traversals], at);
  const memoryRow = textOf(memoryText);
  // SAFETY: only this function writes the row.
  const memory = memoryRow ? (JSON.parse(memoryRow) as CollectedMemory) : { at: 0, m: {} };
  const follows = remember(roads, memory, trails?.follows ?? [], positions, at);
  const state: Trails = { v: stateVersion(roads), seen: nowSeen, buses, recent, follows };
  const pace = [
    writeText(db, TEXT.trails, JSON.stringify(state)),
    writeText(db, TEXT.pace, paceText(roads, at, recent)),
    writeText(db, TEXT.memory, JSON.stringify(memory)),
  ];
  // First run with this network or format.
  if (!trails) pace.push(writeText(db, TEXT.names, stretchNames(roads)));
  await db.batch(pace);
  return {
    minuto,
    resultado: 'gravado',
    frota: v.length,
    novas: positions.length,
    bytes: dados.length,
    passagens: traversals.length,
  };
}

/** What `GET /` answers: last run, rows today, gaps. Reads 22 rows at most. */
export async function status({ db, roads, now }: Pick<CollectorDeps, 'db' | 'roads' | 'now'>) {
  const [row, gaps] = await db.batch([
    db.prepare('SELECT * FROM estado WHERE id = 1'),
    db.prepare('SELECT inicio, fim, causa, detalhe FROM lacunas ORDER BY inicio DESC LIMIT 20'),
  ]);
  // SAFETY: as in `collect`; the gap columns are declared NOT NULL in the migration.
  const c = row!.results[0] as unknown as Control;
  const iso = (minute: number): string | null =>
    minute ? new Date(minute * 60_000).toISOString() : null;
  return {
    agora: new Date(now()).toISOString(),
    ultimaExecucao: iso(c.concluido),
    minutosDesdeAUltima: c.concluido ? Math.floor(now() / 60_000) - c.concluido : null,
    fonteAtualizadaEm: c.atualizado ? new Date(c.atualizado).toISOString() : null,
    diaDeServico: c.dia,
    linhasHoje: c.linhas_hoje,
    minutosSemDadosHoje: c.lacuna_hoje,
    falhasSeguidas: c.falhas,
    proximoPedidoNaoAntesDe: iso(c.espera_ate),
    rede: roads.version,
    lacunas: (
      gaps!.results as { inicio: number; fim: number; causa: string; detalhe: string }[]
    ).map((g) => ({ ...g, inicio: iso(g.inicio), fim: iso(g.fim), minutos: g.fim - g.inicio + 1 })),
  };
}
