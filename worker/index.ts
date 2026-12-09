/**
 * Cloudflare Worker entry (wrangler.jsonc): serves the Pages Functions under functions/api/ as they
 * are, so the same handlers run on Pages and on a Worker with static assets. Logic stays in the
 * handlers; this file only maps a path to a handler and builds the Pages context it expects
 * (https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/).
 *
 * The assets config sends only /api/* here first; anything else reaching the Worker (an unmatched
 * non-navigation request) goes back to the assets, which apply the single-page fallback.
 */

// Minimal hand-written Workers types (no @cloudflare/workers-types dependency).
interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
}

// The Durable Object of "Me avise" with the app closed; wrangler.jsonc binds it as AVISOS.
export { Avisos } from './avisos.ts';
interface ExecutionContext {
  waitUntil(p: Promise<unknown>): void;
  passThroughOnException(): void;
}
interface PagesContext {
  request: Request;
  env: Env;
  params: Record<string, string>;
  data: Record<string, unknown>;
  functionPath: string;
  waitUntil(p: Promise<unknown>): void;
  passThroughOnException(): void;
  next(input?: Request | string, init?: RequestInit): Promise<Response>;
}
type PagesHandler = (ctx: PagesContext) => Response | Promise<Response>;
type PagesModule = Partial<Record<string, PagesHandler>>;

/**
 * Path → file under functions/api/, without `.ts`. The import below is a template literal, so the
 * bundler (esbuild, inside Wrangler) includes every `functions/api/*.ts` that exists at build time
 * and the build never fails on a file not written yet; a listed file that is missing answers 404.
 */
const ROUTES: Record<string, string> = {
  '/api/vehicles': 'vehicles',
  '/api/memoria': 'memoria',
  '/api/ritmo': 'ritmo',
  '/api/aviso': 'aviso',
  '/api/aviso/teste': 'aviso',
};

const modules = new Map<string, Promise<PagesModule | null>>();

function load(file: string): Promise<PagesModule | null> {
  let m = modules.get(file);
  if (!m) {
    // Async wrapper: esbuild's glob throws synchronously for a file not in the bundle.
    m = (async () => (await import(`../functions/api/${file}.ts`)) as PagesModule)().catch(
      () => null,
    );
    modules.set(file, m);
  }
  return m;
}

/** Pages picks `onRequestGet` (and so on) before `onRequest`. */
function pick(mod: PagesModule, method: string): PagesHandler | undefined {
  const verb = method.charAt(0) + method.slice(1).toLowerCase();
  return mod[`onRequest${verb}`] ?? mod.onRequest;
}

const notFound = () => new Response('Not found', { status: 404 });

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const path = new URL(request.url).pathname.replace(/\/+$/, '');
    const file = ROUTES[path];
    if (!file) return path.startsWith('/api/') ? notFound() : env.ASSETS.fetch(request);
    const mod = await load(file);
    const handler = mod && pick(mod, request.method);
    if (!handler) return mod ? new Response(null, { status: 405 }) : notFound();
    return handler({
      request,
      env,
      params: {},
      data: {},
      functionPath: path,
      waitUntil: (p) => ctx.waitUntil(p),
      passThroughOnException: () => ctx.passThroughOnException(),
      next: (input, init) =>
        env.ASSETS.fetch(input === undefined ? request : new Request(input, init)),
    });
  },
};
