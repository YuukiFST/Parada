# Live data sources for Cuiabá / Várzea Grande buses

Researched on 2026-12-05 between 15:40 and 15:56 UTC. Every probe was paced at 1 request per second or slower. No credentials were used or guessed. **No requests were made to `api.pontoos.com.br` in this session.** Only pontoos' public front-end bundle (`pontoos.com.br/assets/index-51f1c8de.js`) was read.

> **Clock note.** The research machine's clock was about 107 s slow, measured against the HTTP `Date` header of mapamtu. All ages below are computed against the server `Date` header. This offset probably also explains the negative ages (−84 s to −70 s) for pontoos that `docs/upstream.md` §3 reports. Those were our clock, not theirs.

## What changed

On **1 Nov 2026** MTU dropped the M2M "Meu Ônibus MTU" app and its Sinóptico backend, which explains the feed in `docs/upstream.md` freezing on 14 Nov. MTU moved to a **Cittati** stack: Cittati is the fleet AVL vendor, and its sister company Cittamobi makes the rider app. Real time on Cittamobi was announced as "normalizada" on 13 Nov 2026 ([ftnbrasil, 11 Nov 2026](https://ftnbrasil.com.br/eu-tambem-nao-gostei-diz-abilio-sobre-novo-aplicativo-de-onibus-o-anterior-era-melhor/), [HNT, 13 Nov 2026](https://www.hnt.com.br/cidades/cuiaba-lanca-app-para-acompanhar-onibus-em-tempo-real-e-consultar-itinerarios/586858)). The Play Store page for `br.com.m2m.meuonibus.mtu` still exists, last updated 6 Oct 2025, developer site `m2msolutions.com.br`.

pontoos' front-end names its source: *"Posição dos ônibus: sistema oficial da MTU, operado pela Cittati. Cada ônibus manda a localização a cada 30 segundos"*, and *"dados oficiais da MTU (GTFS e GTFS-RT)"*. Its fallback is tagged `reserva-cittati` (response header `X-Ponto-Fonte`).

## Ranked sources

| # | Source | Live? | CORS for a browser? | Auth? | Cadence | Vehicles | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | **MTU "Linhas e Itinerários" API** `https://mapamtu.hopto.org/api/*` (linked from amtu.com.br) | **Yes**: newest fix 32 s old, median 56 s | **No**: no `Access-Control-Allow-Origin` on GET-with-Origin or on OPTIONS | None | Server refreshes every ~30 s. Per-vehicle `ts` advances 30 s (median) | 303–314 (about 148 with a trip/route assigned) | **Best live source found.** Needs a proxy for a browser-only app. Static network (routes, patterns, shapes, stops, schedules) comes from the same API. |
| 2 | Cittati GTFS + GTFS-RT feed itself (feed_info `publisher: Cittati`, valid 2026-11-29 → 2027-03-29) | Yes (indirectly: it feeds #1 and pontoos) | Unknown | Unknown | ~30 s | ~310 | **Not public.** No URL found in catalogues, search, DNS, or any client bundle. Getting it means asking MTU or Cittati. |
| 3 | Cittamobi legacy API `https://api.cittamobi.com.br/m3p/js/…` | Answers 200 | **Yes**: `Access-Control-Allow-Origin: *` | None on the m3p paths tried | Not measured | 0 returned | **Unusable as found.** Cuiabá's Cittamobi stop and service ids are unknown. GTFS ids return empty lists, and the catalogue that maps ids sits on the token-protected `core.cittamobi.com.br` (403). Undocumented, with no published terms. |
| 4 | Sinóptico Plus / M2M (client 1170), `docs/upstream.md` | **No**: frozen since 2026-11-14 | Yes (REST `*`) | None | n/a | 504 stale | Dead for real time. Its REST network is now superseded by #1. |
| 5 | pontoos.com.br backend | Yes | Not tested | n/a | ~30 s | ~160–190 | Private individual's server. Evidence only, not a source. |
| — | Catalogues: Mobility Database, Transitland, Google/Moovit, SEMOB, AGER-MT | — | — | — | — | — | **No Cuiabá or Várzea Grande feed listed anywhere.** |

## 1. MTU "Linhas e Itinerários": `mapamtu.hopto.org`

**Provenance.** The MTU home page `https://amtu.com.br/` links its "Busca por Itinerários" tile to `https://mapamtu.hopto.org/`. The page is titled "Linhas e Itinerários · MTU Cuiabá e Várzea Grande" and carries the MTU logo. It is hosted on a **No-IP dynamic-DNS name** behind Caddy (`Via: 1.1 Caddy`), and its HTML was last modified 2026-12-01. It is official in the sense that MTU links to it. Who operates the box (MTU, Cittati or a contractor) is not stated.

**Upstream.** `GET /api/status`:
```json
{"gtfs":{"loadedAt":"2026-12-01T16:59:16.037Z","routes":137,"stops":3022,"trips":15449,
 "feedInfo":{"publisher":"Cittati","version":"1.0","start":"20261129","end":"20270329"}},
 "gtfsError":null,"realtime":{"vehicles":314,"updatedAt":"2026-12-05T15:51:33.642Z","error":null}, ...}
```
The server loads a Cittati GTFS plus a real-time feed, and re-exposes them as JSON. It does not serve the raw GTFS zip or protobuf: `/gtfs.zip`, `/api/gtfs`, `/api/gtfs.zip`, `/api/feed`, `/api/realtime` and `/api/vehicles.pb` all return 404.

**Endpoints** (all unauthenticated GETs, JSON, from `app.js`):

| Path | Content | Cache header |
|---|---|---|
| `/api/status` | feed load state, vehicle count | none |
| `/api/config` | agencies (6, all `url: cittati.com.br`), bbox, tiles | none |
| `/api/routes` | 137 routes `{id, short, long, color, textColor, type}` | `public, max-age=300` |
| `/api/routes/{routeId}` | directions → patterns `{id, dir, headsign, trips, stops[{id,name,code,lat,lon}], shape}` | |
| `/api/routes/{routeId}/schedule?pattern={pid}&date=YYYY-MM-DD` | planned departures `{dir, patternId, headsign, dep, arr, depSecs}` | |
| `/api/routes/{routeId}/vehicles` | vehicles on one route (the official page polls this every **15 s**) | `no-store` |
| **`/api/vehicles`** | **every vehicle, ~135 KB** | `no-store` |
| `/api/stops/{id}`, `/stops/{id}/arrivals`, `/stops/bbox?bbox=w,s,e,n`, `/stops/near?lat&lon&radius`, `/stops/search?q` | stops and arrivals, with real-time flag and `realtimeOk` | |
| `/api/plan?…`, `/api/geocode?q`, `/api/reverse?lat&lon` | trip planner, geocoding | |

**Vehicle record** (`fixtures/gtfs/mapamtu/vehicles-1.json`):
```json
{"id":"144509","label":"1116","lat":-15.56596,"lon":-56.08391,"bearing":195.4,"speed":17,
 "tripId":"1669432_S_17_0","routeId":"40721","dir":0,"ts":1796485973,"headsign":"Detran",
 "patternId":150,"nextStop":"532282966","delay":-58,
 "empresa":{"id":"vpar","nome":"VPAR Transportes",...},"age":59,
 "route":{"id":"40721","short":"205","long":"RES.PAIAGU�S / CENTRO",...}}
```
- `ts` is the epoch seconds of the GPS fix. `age` is the server-computed age in seconds. `speed` is in km/h (inferred from its 0–60 range). `delay` is in seconds against the schedule.
- `tripId` and `routeId` are GTFS ids: `routeId` matches `/api/routes`, and `tripId` matches the trip ids used in `/stops/{id}/arrivals`. **About half the fleet is unassigned**: in sample 1, 159 of 307 have `routeId: null` and 183 have `tripId: null`. These still have positions.
- **No occupancy field.**
- `route.long` in the vehicles payload has a broken accent (`PAIAGU�S`). `/api/routes` returns clean UTF-8, so join on `routeId`.
- `nextStop` is sometimes a stop id and sometimes a free-text address. Treat it as display-only.

**Cadence and freshness.** Two `/api/vehicles` fetches 31 s apart:

| | Server `Date` | `updatedAt` | Vehicles | Routes | Age p10 / p50 / p90 / max | Newest |
|---|---|---|---|---|---|---|
| 1 | 15:53:52Z | 15:53:40.289Z | 307 | 82 | 38 / 56 / 221 / 308 s | 32 s |
| 2 | 15:54:23Z | 15:54:11.959Z | 303 | 82 | 39 / 57 / 209 / 311 s | 33 s |

296 vehicles appear in both samples. 202 of them changed `ts`, with a median step of **30 s**. `updatedAt` moved by 31.7 s, so the server pulls its upstream about every 30 s. Polling faster than 30 s gains nothing. The official page polls every 15 s.

Corrected on 2026-12-06: over a longer recording `updatedAt` moves every 15.8 to 16.3 s, and the proxy and the client follow that period.
Upstream also numbers its `patternId`s again at every GTFS load, so the app never uses them as ids, and `routeId` can disagree with `route.id` (the bus is on `route.id`'s path).

**Browser usability.** `GET /api/status`, `/api/routes` and `/api/vehicles` with `Origin: https://example.org` return **no `Access-Control-Allow-Origin`**. `OPTIONS /api/status` with a preflight request returns `200 Allow: GET,HEAD` and no CORS headers. **A page on another origin cannot read it, so a proxy is required.**

**Access and terms.** No key and no published terms or rate limits. No rate headers appeared in about 15 requests. It is an undocumented internal API of MTU's public map, so it may change without notice.

**Joins to `docs/upstream.md` (Sinóptico).**
- Route `short` names match Sinóptico `numero` for **131 of 137** routes (only in GTFS: `023`, `239`, `501.`). Sinóptico also lists 38 lines absent from the GTFS, which are probably discontinued or merged.
- Vehicle `label` equals Sinóptico `prefixoVeiculo` for **302 of 307** vehicles (fleet numbers kept). Vehicle `id` (e.g. `144509`) does **not** match `idVeiculo`.
- Stop and route ids are new Cittati ids (`40697`, `204396357`). They are unrelated to Sinóptico's 24-hex ids, so the network should be rebuilt from this API, not from Sinóptico.

**Fixtures** (`fixtures/gtfs/mapamtu/`): `vehicles-1.json`, `vehicles-2.json` (+ `.headers.txt`, `.fetchedAt.txt`; the fetchedAt values are on the slow local clock), `status.json`, `config.json`, `routes.json` (+ headers), `route-40697-007.json` (patterns with shape and stops), `route-40697-vehicles.json`, `route-40697-schedule.json`, `stop-204396357-arrivals.json`.

## 2. Cittati GTFS / GTFS-RT (the real upstream)

This feed certainly exists: the mapamtu `feed_info` names Cittati as publisher, and pontoos says GTFS-RT. **No public URL was found.** What was checked:
- **Mobility Database** catalogue CSV (`sources.csv`, 1.2 MB): 19 Brazilian feeds, none for Cuiabá, Várzea Grande, Mato Grosso or Cittati.
- **Transitland Atlas** (full repo tarball): no feed mentions Cuiabá, Várzea Grande or Cittati.
- **Web search** for Cittati GTFS-RT, MTU GTFS, and `integra.cittati.com.br` / `api.cittati.com.br`: nothing.
- **DNS**: `*.cittati.com.br` is a wildcard (a random label resolves to 192.168.0.1). `api.cittati.com.br` returns nginx 404 at `/`. `integra.cittati.com.br` returns a placeholder page titled "CITTATI TECNOLOGIA". Paths were not guessed further.
- **Client bundles**: neither `mapamtu` `app.js` nor `web.cittamobi.com.br` `main.js` contains a GTFS or GTFS-RT URL. mapamtu does the fetching server-side.

The 30 MB static-zip rule therefore does not apply: **no GTFS zip could be downloaded**, and no raw protobuf exists in `fixtures/`. The equivalent data is reachable through mapamtu's `/api/routes/{id}` (shapes, stops) and `/schedule`. The trip count (15 449) and date range come from `/api/status`. Whether `shapes.txt` and `stop_times.txt` exist in the zip cannot be checked directly. The `shape` arrays per pattern and the per-trip departure and arrival times strongly suggest both are present.

**Action to get it:** ask MTU (`amtu.com.br/contato`, WhatsApp 65 98107-1729) or Cittati for the GTFS and GTFS-RT URLs. The Prefeitura has publicly said it is negotiating data access for a local developer (ftnbrasil, 11 Nov 2026), so asking is plausible.

## 3. Cittamobi

- `web.cittamobi.com.br` is an Angular app. Its API base is `https://core.cittamobi.com.br`, which returned **403** with CORS `*` on `/` and `/apiClient`. The bundle carries headers `x-token`, `x-provider-token`, `X-Platform-Company` and `ts`/`tst`, so it is token-protected. **Not pursued**, because the brief rules out bypassing undocumented keys.
- The legacy `https://api.cittamobi.com.br/m3p/js/` answers without auth and sends **`Access-Control-Allow-Origin: *`**:
  - `prediction/stop/204396357` → `{"messages":[],"services":[],"feedbackEnabled":true}`
  - `vehicles/service/40697` → `[]`
  - `stops/service/v2/40697` → `{"polyline":null,"stops":[]}`
  - the mapamtu GTFS ids do not work as Cittamobi ids
  - the guessed stop-discovery paths (`stops/near`, `stops/{id}`, `services/stop/{id}`) return 404

  Without Cuiabá's Cittamobi ids this is a dead end. If those ids were ever known, it would be the only CORS-open live source. It is undocumented, with no terms. Sample: `fixtures/gtfs/cittamobi/`.

## 4. Sinóptico Plus / M2M

See `docs/upstream.md`. The socket has been frozen since 2026-11-14, explained by the vendor change on 1 Nov 2026. It is not coming back.

## 5. Other aggregators

- **Moovit** lists Cuiabá lines and claims real time for União Transportes (VG). It has no public API.
- **Google Maps transit**: no GTFS partner listing found.
- **pontoos.com.br**: a private collector that reads the same Cittati feed.
- No other aggregator with positions was found.

## Recommendation

- **Real time:** `GET https://mapamtu.hopto.org/api/vehicles`, polled every 30 s (its upstream cadence). It carries GTFS `routeId`/`tripId`, `ts`, bearing, speed and delay, about 310 vehicles, with the newest fix about 32 s old.
- **Static network:** the same API. Use `/api/routes` (137 routes), then `/api/routes/{id}` for patterns, shapes and stops (137 calls, cacheable for days because `feed_info` is valid until 2027-03-29), plus `/schedule` and `/stops/*/arrivals` as needed. Build it once into a static JSON shipped with the PWA, refreshed when `/api/status` `gtfs.loadedAt` or `feedInfo` changes. This replaces the Sinóptico network entirely, since the ids differ.
- **Proxy: unavoidable**, because mapamtu sends no CORS headers. Free options, not built:
  - **Cloudflare Worker (free plan, 100 000 requests/day).** Cache `/api/vehicles` for 30 s with `caches.default` and add `Access-Control-Allow-Origin`. Upstream load is then 1 fetch per 30 s = **2 880/day** however many users there are. Each client poll is one Worker request, so 100k/day covers about 35 always-on users at a 30 s poll (each such user makes 2 880 requests per day), or a few hundred typical short sessions.
  - For more headroom, use a **scheduled (cron) Worker** that writes the snapshot to KV or R2 every minute (cron granularity is 1 min) and serve that file through a static/cached route. The free KV limit of 1 000 writes/day does not cover 1 440/min-writes, so use R2 (free tier 1 M writes/month) or accept a 2-min cadence on KV.
  - **Deno Deploy** or **Vercel Edge** free tiers work the same way as the Worker.
  - A static GitHub Pages copy cannot serve real time.
- **Biggest risk:** the source is an undocumented API on a dynamic-DNS host (`hopto.org`) behind someone's Caddy box. It can move, add CORS restrictions or rate limits, or vanish without notice, and there are no terms permitting reuse. **Ask MTU or Cittati for the official GTFS and GTFS-RT URLs and permission.** With those, the proxy would just relay the protobuf (decoded with `gtfs-realtime-bindings`), and the static GTFS zip could be bundled directly.
