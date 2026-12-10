/**
 * Cloudflare Pages Function: /api/aviso and /api/aviso/teste, the door of "Me avise" with the app
 * closed (docs/avisos.md; the messages are in src/aviso/protocolo.ts). It only checks the size of
 * the request and hands it to the Durable Object (worker/avisos.ts); without the object or the
 * VAPID keys it answers that the feature is unavailable, and the app says so and keeps the alert it
 * can show with Parada open.
 */
import { PEDIDO_MAX_BYTES } from '../../src/aviso/protocolo.ts';

interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request): Promise<Response> };
}
interface Env {
  AVISOS?: DurableObjectNamespace;
  VAPID_PUBLICA?: string;
  VAPID_PRIVADA?: string;
}
interface PagesContext {
  request: Request;
  env: Env;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export const onRequest = async ({ request, env }: PagesContext): Promise<Response> => {
  const disponivel = !!(env.AVISOS && env.VAPID_PUBLICA && env.VAPID_PRIVADA);
  const url = new URL(request.url);
  if (request.method === 'GET' && !url.searchParams.has('ids'))
    return json({ disponivel, chave: disponivel ? env.VAPID_PUBLICA : null });
  if (!disponivel) return json({ erro: 'indisponivel' }, 503);
  if (!['GET', 'POST', 'DELETE'].includes(request.method))
    return new Response(null, { status: 405 });

  let body: string | null = null;
  if (request.method === 'POST') {
    body = await request.text();
    if (body.length > PEDIDO_MAX_BYTES) return json({ erro: 'pedido' }, 413);
  }
  const objeto = env.AVISOS!.get(env.AVISOS!.idFromName('avisos'));
  // The object limits alerts per client address, which only this request carries.
  const ip = request.headers.get('CF-Connecting-IP');
  return objeto.fetch(
    new Request(url, {
      method: request.method,
      headers: ip ? { 'CF-Connecting-IP': ip } : {},
      ...(body === null ? {} : { body }),
    }),
  );
};
