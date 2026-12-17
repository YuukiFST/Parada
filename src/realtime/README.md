# src/realtime — polling client for the slimmed mapamtu vehicles feed, implementing `CreateFeed`. Owner: realtime engineer.

- `wire.ts` — slim wire format + pure upstream transform (shared with the proxy).
- `proxy.ts` — caching proxy handler (Fetch API), used by `functions/api/vehicles.ts` (Cloudflare Pages) and `devProxy.ts` (`pnpm dev` / `pnpm preview`).
- `feed.ts` — cadence-tracking poller, clock-offset correction, diffing, status. `index.ts` wires browser defaults.

- `ritmo.ts` — the answer types of `/api/ritmo` (road-stretch pace of the last 30 min, computed by `coletor/`); no view reads it today.
- `subset.ts` — the subset a request asks for (`linhas`, `bbox`, `ids`, `amostra`), its canonical query, the filter and the compact `f: 2` rows; shared by the proxy, the client and their tests.

The proxy fetches upstream once per cadence and caches the whole slimmed fleet for every rider
(requests that arrive together before the copy is ready each fetch: a Worker request must never
await another request's fetch, `proxy.ts`); each request gets its subset filtered from that cache,
with an ETag (`304` when unchanged). The app sets the subset from what the screen shows
(`src/state/interest.ts`) through `setSubset`; an empty subset stops polling. Labelled buses of
other lines come along as "probes" (one in `amostra`, by id hash) so the engine keeps its fleet-wide
pace and inference evidence; they are never drawn.
`setLines` is not used by the app. Design and measurements: `docs/dados-moveis.md`.
