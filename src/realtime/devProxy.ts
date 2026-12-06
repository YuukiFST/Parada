/**
 * Vite `server.proxy` / `preview.proxy` entries serving /api/vehicles and /api/memoria through the
 * same handlers as the Cloudflare Functions, so `pnpm dev` and `pnpm preview` see the production
 * payloads.
 * Typed structurally (no Node types) because this file is also checked under the browser tsconfig.
 */
import { createVehiclesHandler, UPSTREAM_URL } from './proxy.ts';
import { createEdgeMemory, createMemoriaHandler } from './memoria.ts';

interface NodeReqLike {
  url?: string | undefined;
  method?: string | undefined;
  headers?: Record<string, string | string[] | undefined>;
}
interface NodeResLike {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body?: Uint8Array): unknown;
}

/** Node request → Fetch handler → Node response. */
async function serve(
  handler: (r: Request) => Promise<Response>,
  req: NodeReqLike,
  res: NodeResLike,
): Promise<string> {
  // If-None-Match is the one request header the handlers read (304 for an unchanged body).
  const inm = req.headers?.['if-none-match'];
  const response = await handler(
    new Request(`http://localhost${req.url ?? '/'}`, {
      method: req.method ?? 'GET',
      headers: typeof inm === 'string' ? { 'If-None-Match': inm } : {},
    }),
  );
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(new Uint8Array(await response.arrayBuffer()));
  // A string tells Vite the request was handled (it checks res.writableEnded).
  return req.url ?? '/';
}

export function vehiclesDevProxy() {
  // The line memory lives in this process (no Workers Cache in dev): /api/memoria serves what
  // the vehicles handler learnt since the server started.
  const memory = createEdgeMemory({ cache: () => null });
  // Dev machines' clocks drift; stamp `now` from the upstream Date header instead.
  const handler = createVehiclesHandler({
    clock: 'upstream-date',
    onUpstream: (body) => memory.observe(body),
  });
  const memoria = createMemoriaHandler(() => memory.body());
  return {
    '^(?:/[^?#]*)?/api/memoria(?:\\?.*)?$': {
      target: new URL(UPSTREAM_URL).origin,
      changeOrigin: true,
      async bypass(req: NodeReqLike, res: NodeResLike | undefined): Promise<string | undefined> {
        return res ? serve(memoria, req, res) : undefined;
      },
    },
    '^(?:/[^?#]*)?/api/vehicles(?:\\?.*)?$': {
      target: new URL(UPSTREAM_URL).origin,
      changeOrigin: true,
      async bypass(req: NodeReqLike, res: NodeResLike | undefined): Promise<string | undefined> {
        return res ? serve(handler, req, res) : undefined;
      },
    },
  };
}
