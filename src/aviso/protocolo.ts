/**
 * What the device and the server say to each other about a server alert (docs/avisos.md).
 * Shared by the Worker (functions/api/aviso.ts, worker/avisos.ts) and the app (src/state/push.ts).
 *
 *   GET    /api/aviso                  → { disponivel, chave }   (the VAPID public key, when the server has one)
 *   GET    /api/aviso?ids=a,b          → { disparados: [{ id, provavel }] }   (what fired; the service worker asks it on a push)
 *   POST   /api/aviso                  ← PedidoAviso              (set an alert; setting an id again replaces it)
 *   DELETE /api/aviso?id=a             (cancel)
 *   POST   /api/aviso/teste            ← PedidoTeste              (push now: "Testar aviso")
 */
import { lerCerca, type Cerca } from './cerca.ts';

/** "O aviso vale 2 h", for every alert. */
export const AVISO_VALIDADE_MS = 2 * 3600_000;
/** At most this many alerts per push subscription: a rider with more is not a rider. */
export const AVISOS_POR_ASSINATURA = 5;
/**
 * At most this many alerts per client address, so one client cannot fill the server; high enough for
 * the riders a mobile carrier puts behind one address.
 */
export const AVISOS_POR_CLIENTE = 30;
/** At most this many alerts on the server; past it a new one is refused ("cheio"). */
export const AVISOS_MAX = 150;
/** The largest request body read. */
export const PEDIDO_MAX_BYTES = 2048;

export interface PedidoAviso {
  id: string;
  endpoint: string;
  cerca: Cerca;
}

export interface PedidoTeste {
  id: string;
  endpoint: string;
}

/** Push services whose subscriptions Chrome, Firefox, Safari and Edge hand out. */
const SERVICOS = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
  'push.apple.com',
  'notify.windows.com',
] as const;

/**
 * Whether the server may POST to this subscription endpoint. The endpoint comes from a stranger's
 * request, so only the browsers' own push services pass (otherwise the server could be aimed at any
 * address). `extras` is for a local push service in a test, set by whoever runs the Worker.
 */
export function enderecoPermitido(endpoint: unknown, extras: readonly string[] = []): boolean {
  if (typeof endpoint !== 'string' || endpoint.length > 600) return false;
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (extras.includes(u.host)) return true;
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  return SERVICOS.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`));
}

const idValido = (x: unknown): x is string =>
  typeof x === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(x);

export function lerPedidoAviso(x: unknown, extras: readonly string[] = []): PedidoAviso | null {
  if (!x || typeof x !== 'object') return null;
  const { id, endpoint, cerca } = x as Record<string, unknown>;
  const c = lerCerca(cerca);
  if (!idValido(id) || !enderecoPermitido(endpoint, extras) || !c) return null;
  return { id, endpoint: endpoint as string, cerca: c };
}

export function lerPedidoTeste(x: unknown, extras: readonly string[] = []): PedidoTeste | null {
  if (!x || typeof x !== 'object') return null;
  const { id, endpoint } = x as Record<string, unknown>;
  if (!idValido(id) || !enderecoPermitido(endpoint, extras)) return null;
  return { id, endpoint: endpoint as string };
}

/** The client an address belongs to: an IPv6 customer holds a whole /64. */
export const chaveDoCliente = (ip: string | null): string | null =>
  ip === null ? null : ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;

export const lerIds = (param: string | null): string[] =>
  (param ?? '')
    .split(',')
    .filter(idValido)
    .slice(0, AVISOS_POR_ASSINATURA + 1);

export interface RespostaDisparados {
  disparados: { id: string; provavel: boolean }[];
}
