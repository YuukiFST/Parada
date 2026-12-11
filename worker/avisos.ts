/**
 * The Durable Object behind "Me avise" with the app closed (docs/avisos.md). One object holds every
 * alert; it wakes every 16 s only while an alert is waiting, reads the fleet once, tests each fence
 * (src/aviso/cerca.ts) and sends the empty push (src/aviso/vapid.ts) when a bus crosses its target.
 *
 * It keeps only what it needs: the push endpoint and the fence, for at most 2 h; no position, no
 * name, no stop. A fired alert is remembered 10 min so the service worker can ask what fired.
 */
import { readText, serviceDay, textOf, TEXT, type D1, type LastLines } from '../coletor/banco.ts';
import {
  maisRecente,
  passo,
  type Leitura,
  type Memoria,
  type UltimaLinha,
} from '../src/aviso/cerca.ts';
import {
  AVISO_VALIDADE_MS,
  AVISOS_MAX,
  AVISOS_POR_ASSINATURA,
  AVISOS_POR_CLIENTE,
  chaveDoCliente,
  enderecoPermitido,
  lerIds,
  lerPedidoAviso,
  lerPedidoTeste,
  type RespostaDisparados,
} from '../src/aviso/protocolo.ts';
import { criarAssinador, enviarPush, type Assinador } from '../src/aviso/vapid.ts';
import { UPSTREAM_URL } from '../src/realtime/proxy.ts';
import { slimUpstream, type SlimBody } from '../src/realtime/wire.ts';

// Minimal hand-written Workers types (no @cloudflare/workers-types dependency).
interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  setAlarm(at: number): Promise<void>;
}
interface DurableObjectState {
  storage: Storage;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}
export interface AvisosEnv {
  VAPID_PUBLICA?: string;
  VAPID_PRIVADA?: string;
  /** The collector's database: the last line each bus reported today. */
  BANCO?: D1;
  /** Alerts one client address may hold, for a local test. */
  AVISOS_POR_CLIENTE?: string;
  /** Another source of the fleet, for a local test; the app's own proxy source when unset. */
  FROTA_URL?: string;
  /** `host:port` of local push services allowed besides the browsers' own, for a local test. */
  PUSH_LOCAL?: string;
  /** Milliseconds between reads and how long an alert lasts, to run a test faster than real time. */
  CICLO_MS?: string;
  VALIDADE_MS?: string;
}

/** The source updates about every 15.8 s (docs/dados-moveis.md); read just after. */
export const CICLO_MS = 16_000;
/** An unchanged read (the source had nothing new yet) is retried sooner. */
const REPETIR_MS = 4_000;
/** The source refused us (403 or 429): stay away as the collector does. */
const RECUSADO_MS = 10 * 60_000;
const ERRO_MS = 30_000;
const FROTA_LIMITE_MS = 8_000;
const DISPAROS_MS = 10 * 60_000;
/** A Worker call may make 50 subrequests; one is the fleet read. */
export const PUSHES_POR_CICLO = 40;
const TENTATIVAS = 3;
const TESTE_MIN_MS = 20_000;
/** The collector writes the table once a minute. */
const LINHAS_MS = 60_000;

interface Registro {
  id: string;
  endpoint: string;
  cerca: import('../src/aviso/cerca.ts').Cerca;
  /** Where the alert was set, as the VAPID `sub` claim. */
  origem: string;
  expiraEm: number;
  /** Set once a bus crossed: the push waits to be sent. */
  disparo?: { provavel: boolean; tentativas: number };
}
interface Disparado {
  provavel: boolean;
  em: number;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

/**
 * One read of the fleet; null when the source did not answer in time or answered garbage.
 * Not `AbortSignal.timeout`: its timer cannot be cancelled and keeps the alarm open, and billed,
 * for the whole 8 s after the read is done.
 */
async function lerFrota(url: string): Promise<{ status: number; corpo: SlimBody | null } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FROTA_LIMITE_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) {
      await res.body?.cancel();
      return { status: res.status, corpo: null };
    }
    return { status: res.status, corpo: slimUpstream(await res.json()) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export class Avisos {
  private avisos: Record<string, Registro> = {};
  private disparados: Record<string, Disparado> = {};
  private memoria = new Map<string, Memoria>();
  private ultimaAtualizacao = 0;
  private ultimoTeste = new Map<string, number>();
  /** Alert id → client; kept in memory only, so no address is ever stored. */
  private clientes = new Map<string, string>();
  private linhas: { lidasEm: number; dia: string; l: UltimaLinha } | null = null;
  private assinar: Assinador | null = null;

  private readonly state: DurableObjectState;
  private readonly env: AvisosEnv;

  // No parameter properties: scripts/aviso/cpu.ts loads this file in Node, which only strips types.
  constructor(state: DurableObjectState, env: AvisosEnv) {
    this.state = state;
    this.env = env;
    void state.blockConcurrencyWhile(async () => {
      this.avisos = (await state.storage.get<Record<string, Registro>>('avisos')) ?? {};
      this.disparados = (await state.storage.get<Record<string, Disparado>>('disparados')) ?? {};
    });
  }

  private extras(): string[] {
    return (this.env.PUSH_LOCAL ?? '').split(',').filter(Boolean);
  }

  private assinador(): Assinador | null {
    const { VAPID_PUBLICA: publica, VAPID_PRIVADA: privada } = this.env;
    if (!publica || !privada) return null;
    return (this.assinar ??= criarAssinador({ publica, privada }));
  }

  /**
   * The last line each bus reported today, from the collector. Without the database or the table,
   * no bus without a line counts.
   */
  private async ultimaLinha(agora: number): Promise<UltimaLinha> {
    const dia = serviceDay(Math.floor(agora / 60_000));
    if (this.linhas && this.linhas.dia === dia && agora - this.linhas.lidasEm < LINHAS_MS)
      return this.linhas.l;
    let l: UltimaLinha = new Map();
    try {
      const db = this.env.BANCO;
      const text = db && textOf((await db.batch([readText(db, TEXT.lines)]))[0]);
      const stored = text ? (JSON.parse(text) as LastLines) : null;
      if (stored?.dia === dia) l = new Map(Object.entries(stored.l));
    } catch (e) {
      console.error(JSON.stringify({ rota: 'avisos', erro: String(e) }));
    }
    this.linhas = { lidasEm: agora, dia, l };
    return l;
  }

  private async guardar(): Promise<void> {
    await this.state.storage.put('avisos', this.avisos);
    await this.state.storage.put('disparados', this.disparados);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const assinar = this.assinador();
    if (!assinar) return json({ erro: 'indisponivel' }, 503);

    if (request.method === 'GET') {
      const ids = lerIds(url.searchParams.get('ids'));
      const out: RespostaDisparados = {
        disparados: ids.flatMap((id) => {
          const d = this.disparados[id];
          return d ? [{ id, provavel: d.provavel }] : [];
        }),
      };
      return json(out);
    }
    if (request.method === 'DELETE') {
      const id = url.searchParams.get('id') ?? '';
      if (this.avisos[id]) {
        delete this.avisos[id];
        this.memoria.delete(id);
        this.clientes.delete(id);
        await this.guardar();
      }
      return json({ ok: true });
    }
    if (request.method !== 'POST') return new Response(null, { status: 405 });

    let body: unknown;
    try {
      body = JSON.parse(await request.text());
    } catch {
      return json({ erro: 'pedido' }, 400);
    }

    if (url.pathname.endsWith('/teste')) return this.testar(body, assinar, url.origin);

    const pedido = lerPedidoAviso(body, this.extras());
    if (!pedido) return json({ erro: 'pedido' }, 400);
    const agora = Date.now();
    this.limpar(agora);
    const daAssinatura = Object.values(this.avisos).filter(
      (a) => a.endpoint === pedido.endpoint && a.id !== pedido.id,
    );
    if (daAssinatura.length >= AVISOS_POR_ASSINATURA) return json({ erro: 'limite' }, 429);
    const cliente = chaveDoCliente(request.headers.get('CF-Connecting-IP'));
    const porCliente = Number(this.env.AVISOS_POR_CLIENTE) || AVISOS_POR_CLIENTE;
    const doCliente = Object.keys(this.avisos).filter(
      (id) => id !== pedido.id && this.clientes.get(id) === cliente,
    );
    if (cliente && doCliente.length >= porCliente) return json({ erro: 'limite' }, 429);
    if (!this.avisos[pedido.id] && Object.keys(this.avisos).length >= AVISOS_MAX)
      return json({ erro: 'cheio' }, 503);
    this.avisos[pedido.id] = {
      id: pedido.id,
      endpoint: pedido.endpoint,
      cerca: pedido.cerca,
      origem: url.origin,
      expiraEm: agora + (Number(this.env.VALIDADE_MS) || AVISO_VALIDADE_MS),
    };
    this.memoria.delete(pedido.id);
    if (cliente) this.clientes.set(pedido.id, cliente);
    await this.guardar();
    await this.state.storage.setAlarm(agora + 1_000);
    return json({ ok: true, expiraEm: this.avisos[pedido.id]!.expiraEm });
  }

  /** "Testar aviso": the same push, now, so the rider sees the real path work. */
  private async testar(body: unknown, assinar: Assinador, origem: string): Promise<Response> {
    const pedido = lerPedidoTeste(body, this.extras());
    if (!pedido) return json({ erro: 'pedido' }, 400);
    const agora = Date.now();
    if (agora - (this.ultimoTeste.get(pedido.endpoint) ?? 0) < TESTE_MIN_MS)
      return json({ erro: 'muito-rapido' }, 429);
    this.ultimoTeste.set(pedido.endpoint, agora);
    this.disparados[pedido.id] = { provavel: false, em: agora };
    await this.guardar();
    const r = await enviarPush(pedido.endpoint, assinar, origem, Math.floor(agora / 1000));
    if (r !== 'enviado') {
      delete this.disparados[pedido.id];
      await this.guardar();
    }
    return json({ resultado: r }, r === 'enviado' ? 200 : r === 'expirou' ? 410 : 502);
  }

  private limpar(agora: number): boolean {
    let mudou = false;
    for (const [id, a] of Object.entries(this.avisos)) {
      if (a.expiraEm <= agora) {
        delete this.avisos[id];
        this.memoria.delete(id);
        this.clientes.delete(id);
        mudou = true;
      }
    }
    for (const [id, d] of Object.entries(this.disparados)) {
      if (agora - d.em > DISPAROS_MS) {
        delete this.disparados[id];
        mudou = true;
      }
    }
    return mudou;
  }

  async alarm(): Promise<void> {
    const agora = Date.now();
    // Most cycles change nothing: storage is written only on those that do.
    let mudou = this.limpar(agora);
    const ativos = Object.values(this.avisos);
    if (ativos.length === 0) {
      if (mudou) await this.guardar();
      return;
    }
    const ciclo = Number(this.env.CICLO_MS) || CICLO_MS;
    let proximo = ciclo;
    const assinar = this.assinador();
    if (!assinar) {
      if (mudou) await this.guardar();
      return;
    }

    const esperando = ativos.filter((a) => !a.disparo);
    if (esperando.length > 0) {
      const lida = await lerFrota(this.env.FROTA_URL ?? UPSTREAM_URL);
      if (lida?.status === 403 || lida?.status === 429) proximo = RECUSADO_MS;
      else if (!lida?.corpo) proximo = ERRO_MS;
      else {
        const { corpo } = lida;
        if (corpo.updatedAt === this.ultimaAtualizacao) proximo = Math.min(REPETIR_MS, ciclo);
        else {
          this.ultimaAtualizacao = corpo.updatedAt;
          const linhas = await this.ultimaLinha(agora);
          // Grouped once per read: with 150 alerts, each scanning the whole fleet was half the cycle.
          const porLinha = new Map<string, Leitura[]>();
          for (const v of corpo.v) {
            const linha = v.r ?? linhas.get(v.i);
            if (!linha) continue;
            const daLinha = porLinha.get(linha);
            if (daLinha) daLinha.push(v);
            else porLinha.set(linha, [v]);
          }
          const recente = maisRecente(corpo.v);
          for (const a of esperando) {
            let m = this.memoria.get(a.id);
            if (!m) this.memoria.set(a.id, (m = new Map()));
            const d = passo(a.cerca, m, porLinha.get(a.cerca.linha) ?? [], linhas, recente);
            if (d) {
              a.disparo = { provavel: d.provavel, tentativas: 0 };
              mudou = true;
            }
          }
        }
      }
    }

    let enviados = 0;
    for (const a of Object.values(this.avisos)) {
      if (!a.disparo) continue;
      if (enviados >= PUSHES_POR_CICLO) {
        proximo = Math.min(proximo, 1_000);
        break;
      }
      enviados++;
      mudou = true;
      if (!enderecoPermitido(a.endpoint, this.extras())) {
        delete this.avisos[a.id];
        continue;
      }
      const r = await enviarPush(a.endpoint, assinar, a.origem, Math.floor(Date.now() / 1000));
      if (r === 'enviado') {
        this.disparados[a.id] = { provavel: a.disparo.provavel, em: Date.now() };
        delete this.avisos[a.id];
        this.memoria.delete(a.id);
      } else if (r === 'expirou' || ++a.disparo.tentativas >= TENTATIVAS) {
        delete this.avisos[a.id];
        this.memoria.delete(a.id);
      } else proximo = Math.min(proximo, REPETIR_MS, ciclo);
    }

    if (mudou) await this.guardar();
    if (Object.keys(this.avisos).length > 0)
      await this.state.storage.setAlarm(Date.now() + proximo);
  }
}
