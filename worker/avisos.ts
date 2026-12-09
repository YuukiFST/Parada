/**
 * The Durable Object behind "Me avise" with the app closed (docs/avisos.md). One object holds every
 * alert; it wakes every 16 s only while an alert is waiting, reads the fleet once, tests each fence
 * (src/aviso/cerca.ts) and sends the empty push (src/aviso/vapid.ts) when a bus crosses its target.
 *
 * It keeps only what it needs: the push endpoint and the fence, for at most 2 h; no position, no
 * name, no stop. A fired alert is remembered 10 min so the service worker can ask what fired.
 */
import { passo, type Memoria } from '../src/aviso/cerca.ts';
import {
  AVISO_VALIDADE_MS,
  AVISOS_MAX,
  AVISOS_POR_ASSINATURA,
  enderecoPermitido,
  lerPedidoAviso,
  lerPedidoTeste,
  type RespostaDisparados,
} from '../src/aviso/protocolo.ts';
import { enviarPush, type ChavesVapid } from '../src/aviso/vapid.ts';
import { UPSTREAM_URL } from '../src/realtime/proxy.ts';
import { slimUpstream } from '../src/realtime/wire.ts';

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
const DISPAROS_MS = 10 * 60_000;
/** A Worker call may make 50 subrequests; one is the fleet read. */
export const PUSHES_POR_CICLO = 40;
const TENTATIVAS = 3;
const TESTE_MIN_MS = 20_000;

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

export class Avisos {
  private avisos: Record<string, Registro> = {};
  private disparados: Record<string, Disparado> = {};
  private memoria = new Map<string, Memoria>();
  private ultimaAtualizacao = 0;
  private ultimoTeste = new Map<string, number>();

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: AvisosEnv,
  ) {
    void state.blockConcurrencyWhile(async () => {
      this.avisos = (await state.storage.get<Record<string, Registro>>('avisos')) ?? {};
      this.disparados = (await state.storage.get<Record<string, Disparado>>('disparados')) ?? {};
    });
  }

  private extras(): string[] {
    return (this.env.PUSH_LOCAL ?? '').split(',').filter(Boolean);
  }

  private chaves(): ChavesVapid | null {
    const { VAPID_PUBLICA: publica, VAPID_PRIVADA: privada } = this.env;
    return publica && privada ? { publica, privada } : null;
  }

  private async guardar(): Promise<void> {
    await this.state.storage.put('avisos', this.avisos);
    await this.state.storage.put('disparados', this.disparados);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const chaves = this.chaves();
    if (!chaves) return json({ erro: 'indisponivel' }, 503);

    if (request.method === 'GET') {
      const ids = (url.searchParams.get('ids') ?? '').split(',');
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

    if (url.pathname.endsWith('/teste')) return this.testar(body, chaves, url.origin);

    const pedido = lerPedidoAviso(body, this.extras());
    if (!pedido) return json({ erro: 'pedido' }, 400);
    const agora = Date.now();
    this.limpar(agora);
    const daAssinatura = Object.values(this.avisos).filter(
      (a) => a.endpoint === pedido.endpoint && a.id !== pedido.id,
    );
    if (daAssinatura.length >= AVISOS_POR_ASSINATURA) return json({ erro: 'limite' }, 429);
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
    await this.guardar();
    await this.state.storage.setAlarm(agora + 1_000);
    return json({ ok: true, expiraEm: this.avisos[pedido.id]!.expiraEm });
  }

  /** "Testar aviso": the same push, now, so the rider sees the real path work. */
  private async testar(body: unknown, chaves: ChavesVapid, origem: string): Promise<Response> {
    const pedido = lerPedidoTeste(body, this.extras());
    if (!pedido) return json({ erro: 'pedido' }, 400);
    const agora = Date.now();
    if (agora - (this.ultimoTeste.get(pedido.endpoint) ?? 0) < TESTE_MIN_MS)
      return json({ erro: 'muito-rapido' }, 429);
    this.ultimoTeste.set(pedido.endpoint, agora);
    this.disparados[pedido.id] = { provavel: false, em: agora };
    await this.guardar();
    const r = await enviarPush(pedido.endpoint, chaves, origem, Math.floor(agora / 1000));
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
    this.limpar(agora);
    const ativos = Object.values(this.avisos);
    if (ativos.length === 0) {
      await this.guardar();
      return;
    }
    const ciclo = Number(this.env.CICLO_MS) || CICLO_MS;
    let proximo = ciclo;
    const chaves = this.chaves();
    if (!chaves) {
      await this.guardar();
      return;
    }

    const esperando = ativos.filter((a) => !a.disparo);
    if (esperando.length > 0) {
      let res: Response | null = null;
      try {
        res = await fetch(this.env.FROTA_URL ?? UPSTREAM_URL, {
          signal: AbortSignal.timeout(8_000),
        });
      } catch {
        proximo = ERRO_MS;
      }
      if (res && (res.status === 403 || res.status === 429)) proximo = RECUSADO_MS;
      else if (res && !res.ok) proximo = ERRO_MS;
      else if (res) {
        const corpo = slimUpstream(await res.json().catch(() => null));
        if (!corpo) proximo = ERRO_MS;
        else if (corpo.updatedAt === this.ultimaAtualizacao) proximo = Math.min(REPETIR_MS, ciclo);
        else {
          this.ultimaAtualizacao = corpo.updatedAt;
          for (const a of esperando) {
            let m = this.memoria.get(a.id);
            if (!m) this.memoria.set(a.id, (m = new Map()));
            const d = passo(a.cerca, m, corpo.v);
            if (d) a.disparo = { provavel: d.provavel, tentativas: 0 };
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
      if (!enderecoPermitido(a.endpoint, this.extras())) {
        delete this.avisos[a.id];
        continue;
      }
      const r = await enviarPush(a.endpoint, chaves, a.origem, Math.floor(Date.now() / 1000));
      if (r === 'enviado') {
        this.disparados[a.id] = { provavel: a.disparo.provavel, em: Date.now() };
        delete this.avisos[a.id];
        this.memoria.delete(a.id);
      } else if (r === 'expirou' || ++a.disparo.tentativas >= TENTATIVAS) {
        delete this.avisos[a.id];
        this.memoria.delete(a.id);
      } else proximo = Math.min(proximo, REPETIR_MS, ciclo);
    }

    await this.guardar();
    if (Object.keys(this.avisos).length > 0)
      await this.state.storage.setAlarm(Date.now() + proximo);
  }
}
