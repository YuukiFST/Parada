/**
 * Web Push without a payload (RFC 8030) signed with VAPID (RFC 8292): an empty POST whose
 * `Authorization` header proves the server owns the key the device subscribed with. With no body there
 * is nothing to encrypt, and the text shown on the lock screen is the one the device saved.
 * WebCrypto only, so the same code runs in a Worker and in Node (tests).
 */

const enc = new TextEncoder();

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** The VAPID pair as it is kept: `publica` is the 65-byte uncompressed point, `privada` the 32-byte scalar. */
export interface ChavesVapid {
  publica: string;
  privada: string;
}

export async function gerarChaves(): Promise<ChavesVapid> {
  const par = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', par.privateKey)) as JsonWebKey;
  const publica = new Uint8Array(65);
  publica[0] = 4;
  publica.set(fromBase64url(jwk.x!), 1);
  publica.set(fromBase64url(jwk.y!), 33);
  return { publica: base64url(publica), privada: jwk.d! };
}

async function importarChave({ publica, privada }: ChavesVapid): Promise<CryptoKey> {
  const p = fromBase64url(publica);
  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      d: privada,
      x: base64url(p.slice(1, 33)),
      y: base64url(p.slice(33, 65)),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}

/** JWT lifetime; the spec caps it at 24 h. */
const JWT_VALIDADE_S = 12 * 3600;
/** A cached JWT with less than this left is signed again. */
const JWT_FOLGA_S = 3600;

/** Gives the `Authorization` header of a push to `endpoint`. */
export type Assinador = (endpoint: string, assunto: string, agoraS: number) => Promise<string>;

/**
 * Imports the key once and signs one JWT per push service (its audience), reused while it lasts: a
 * Worker has little CPU, and the pushes of a cycle go to two or three services.
 */
export function criarAssinador(chaves: ChavesVapid): Assinador {
  let chave: Promise<CryptoKey> | null = null;
  const feitos = new Map<string, { exp: number; header: Promise<string> }>();
  const assinar = async (claims: object): Promise<string> => {
    const corpo = `${base64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))}.${base64url(enc.encode(JSON.stringify(claims)))}`;
    // WebCrypto signs ECDSA as the 64-byte r||s that JWT ES256 asks for.
    const sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      await (chave ??= importarChave(chaves)),
      enc.encode(corpo),
    );
    return `vapid t=${corpo}.${base64url(new Uint8Array(sig))}, k=${chaves.publica}`;
  };
  return (endpoint, assunto, agoraS) => {
    const aud = new URL(endpoint).origin;
    const k = `${aud} ${assunto}`;
    let feito = feitos.get(k);
    if (!feito || feito.exp - agoraS < JWT_FOLGA_S) {
      const exp = agoraS + JWT_VALIDADE_S;
      feitos.set(k, (feito = { exp, header: assinar({ aud, exp, sub: assunto }) }));
    }
    return feito.header;
  };
}

export type ResultadoPush = 'enviado' | 'expirou' | 'erro';

/** How long the push service keeps an undelivered push: a late "o ônibus passou" is worth nothing. */
export const PUSH_TTL_S = 120;

/**
 * Sends the empty push. `expirou` (404 or 410) means the device dropped the subscription, so the
 * alert is dropped too; `erro` is anything else, retried by the caller's next cycle.
 */
export async function enviarPush(
  endpoint: string,
  assinar: Assinador,
  assunto: string,
  agoraS: number,
  fetcher: typeof fetch = fetch,
): Promise<ResultadoPush> {
  try {
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: await assinar(endpoint, assunto, agoraS),
        TTL: String(PUSH_TTL_S),
        Urgency: 'high',
      },
      // Empty but present, so the request says `Content-Length: 0`: FCM answers 411 without it.
      body: new Uint8Array(0),
    });
    await res.body?.cancel();
    if (res.status === 404 || res.status === 410) return 'expirou';
    return res.ok ? 'enviado' : 'erro';
  } catch {
    return 'erro';
  }
}
