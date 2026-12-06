/**
 * Vite `server.proxy` / `preview.proxy` entry serving /api/vehicles through the same handler as the
 * Cloudflare Function, so `pnpm dev` and `pnpm preview` see the production payload.
 * Typed structurally (no Node types) because this file is also checked under the browser tsconfig.
 */
import { createVehiclesHandler, UPSTREAM_URL } from './proxy.ts';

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

export function vehiclesDevProxy() {
  // Dev machines' clocks drift; stamp `now` from the upstream Date header instead.
  const handler = createVehiclesHandler({ clock: 'upstream-date' });
  return {
    '^(?:/[^?#]*)?/api/vehicles(?:\\?.*)?$': {
      target: new URL(UPSTREAM_URL).origin,
      changeOrigin: true,
      async bypass(req: NodeReqLike, res: NodeResLike | undefined): Promise<string | undefined> {
        if (!res) return undefined;
        // If-None-Match is the one request header the handler reads (304 for an unchanged body).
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
      },
    },
  };
}
