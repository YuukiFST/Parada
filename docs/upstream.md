# Upstream API: Sinóptico Plus / M2M Control (Cuiabá, client 1170)

Observed on 2026-12-05 between 15:30 and 15:45 UTC (11:30 to 11:45 in Cuiabá) from Node 24 with `socket.io-client@2` and `ws`. Every claim below comes from a request made in that session, and the raw data is in `fixtures/`. Where something could not be determined, the doc says so.

> **Headline finding: the vendor realtime feed is frozen.** The only socket endpoint that serves vehicles (`websocket2.zn5.m2mcontrol.com.br`, namespace `/mapasinotico`) returns a snapshot of 504 vehicles. The newest `dataTransmissao` is `2026-11-14T15:21:12Z`, 21 days before the test. The median is 34.5 days old and the oldest is from 2024. A 4.5-minute recording received **zero** incremental events. The REST forecast endpoint returns `[]` for every stop tried. The existing site pontoos.com.br no longer reads this socket: it polls its own backend (`api.pontoos.com.br/api/veiculos?subs=…`). That backend returned 188 *fresh* vehicles, all tagged `"_gtfs": true`, so it is fed by a GTFS-Realtime source that is not public in any form we found. See §3 and §5.
> The socket protocol, payload format and REST network endpoints below are still accurate and fully documented. They just carry no live data right now.

Fixtures:

| File | Content |
|---|---|
| `fixtures/rest/lines.json` | full `consultarLinhasPorCliente` response (183 lines) |
| `fixtures/rest/line-711.json`, `line-072.json` | `/mapaExterno/linha/1170/linha/{lineId}`. 711 is the busiest trunk line in the snapshot (17 vehicles on its IDA trajeto). 072 is a circular line (`sentido: "unico"`) |
| `fixtures/rest/stops-{711,072}.json` | `/mapaExterno/linha/1170/pontos/{trajetoId}`, one call per trajeto, keyed by sentido |
| `fixtures/rest/trajeto-711-ida.json`, `trajeto-711-volta.json`, `trajeto-072-unico.json` | `/mapaExterno/trajeto/1170/{trajetoId}` |
| `fixtures/rest/forecast-{711,072}.json` | forecast request and its (empty) response |
| `fixtures/rest/poi-{711,072}.json` | `/pontoInteresse/porId/1170/{stopId}` |
| `fixtures/socket/sync.json` | one full `sync` payload (504 vehicles, all trajetos plus `0:0:*`) |
| `fixtures/socket/recording.ndjson` | 270 s recording: exactly 1 line (the `sync`), no updates |
| `fixtures/socket/frames.txt` | the raw Engine.IO frames of that session, including pings |

---

## 1. Socket (realtime)

### 1.1 Endpoints

| Host | Result |
|---|---|
| `wss://websocket2.zn5.m2mcontrol.com.br/socket.io/?EIO=3&transport=websocket&clienteId=1170` | **Working.** This is the host the vendor's own web apps use (`socketBaseUrl` in `https://mapaexterno.zn5.m2mcontrol.com.br/scripts/m2mconfig.js` and in `https://zn5.sinopticoplus.com/scripts/m2mconfig.js`). Open packet: `{"upgrades":[],"pingInterval":25000,"pingTimeout":5000}`. WebSocket only: an HTTP polling handshake returns **400** (it still reflects `Origin` in `Access-Control-Allow-Origin` and sends `Allow-Credentials: true`). A WebSocket with `Origin: https://example.org` was accepted. |
| `wss://websocket.zn5.m2mcontrol.com.br/…` (the host in the original brief) | Connects (`pingTimeout: 60000`, polling allowed), but the `/mapasinotico` namespace is rejected with `44/mapasinotico?clienteId=1170,"Invalid namespace"`. On the root namespace, `setupSubs`/`sync` (with `*:*:*`, `1170:*:*`, and 403 `line:trajeto:*` strings) got **no reply at all** within 20 s. Nine other namespace guesses (`mapa`, `mapaexterno`, `sinotico`, `veiculos`, …) neither connected nor errored within 4 s. **Treat this host as unusable.** |

Engine.IO v3 / socket.io v2 protocol. A raw `ws` connection straight to the `transport=websocket` URL works with no polling handshake (verified, see `fixtures/socket/frames.txt`).

### 1.2 Framing for a hand-written client

Real session (`frames.txt`, times in ms since the socket opened, `>>` = sent):

```
810   << 0{"sid":"L5EgHlJETK4hqR-GAAU-","upgrades":[],"pingInterval":25000,"pingTimeout":5000}
811   << 40                                   ← server auto-connects root namespace
811   >> 40/mapasinotico?clienteId=1170,      ← client joins namespace (query in the connect packet)
959   << 40/mapasinotico,                     ← namespace accepted
959   >> 42/mapasinotico,["setupSubs",["56f04f8b…2184:56f04f8b…2182:*", … 404 strings]]
1759  << 42/mapasinotico,["sync",{"data":[{…504 vehicles…}]}]     (1 365 363 chars)
25827 >> 2                                    ← CLIENT sends ping every pingInterval (EIO3)
25976 << 3                                    ← server pong
…     (pings every 25 s, all answered, nothing else for 270 s)
```

Rules:
- Engine.IO packet types: `0` open, `2` ping, `3` pong, `4` message. Socket.io types inside `4`: `0` connect, `2` event, `4` error. So `40…` = connect, `42…` = event, `44…` = error.
- **Namespace:** `/mapasinotico`. Every event frame is `42/mapasinotico,<json array>`. The `clienteId=1170` query goes in the namespace connect packet (`40/mapasinotico?clienteId=1170,`). The official client also sends it in the URL query together with `subs=_`. Both forms work, and the URL query alone was enough for `socket.io-client`.
- **Ping/pong:** in EIO3 the **client** pings (`2`) every `pingInterval` = 25 s and the server answers `3` in about 150 ms. With `pingTimeout` = 5 s, a client that stops pinging is dropped. The server never sent a ping. `2probe` is also answered with a plain `3`.
- **Acks are not used.** Events carry no ack id. An event sent with an ack id (`421/mapasinotico,["sync",null]`) got no `43` reply.

### 1.3 Events

| Direction | Event | Payload | Observed behaviour |
|---|---|---|---|
| C→S | `setupSubs` | `string[]` (subscription strings, see 1.4) | **Replaces** the whole subscription set. The server answers with a `sync` event for the new set within about 200 ms. There is **no** `setupSubs` event back on websocket2. The official client listens for `setupSubs → {error,data}`, but it never arrived in 14 tries. |
| C→S | `sync` | `null` | **No reply observed** (tried alone, after `setupSubs`, and with an ack id). To refresh a snapshot, send `setupSubs` again with the same list: that re-sends `sync` (verified, same 17 vehicles twice). |
| S→C | `sync` | `{"data": Vehicle[]}`. The `error` key is absent on success. | Full snapshot for the current subscription set. `["_"]` produces no `sync` at all. Patterns that match nothing return `{"data":[]}`. |
| S→C | `insert` / `update` | one `Vehicle` | **Never observed** (feed frozen). Names come from the vendor client: `mufasa.js` `Socket.bindsForStore` binds `insert` → `store.add(data)`, `update` → `findAt(data.id).replace(data)` (full replace by `id`). pontoos handles `update` and `insert` the same way (upsert). |
| S→C | `remove` | object with `id` | **Never observed.** In `mufasa.js`, `remove` → `store.remove('id', data.id)`. pontoos accepts `{id}`, `{idVeiculo, clienteId}` (key `"<clienteId>_<idVeiculo>"`), arrays, or `{data:[…]}`. |

The vendor client also *emits* `insert`/`update`/`remove` back to the server when its local store changes (mufasa bidirectional binding). A read-only client must not do this.

### 1.4 Subscription strings: tested on one connection, 3 s apart (`ex_forms` run)

Format: **`<lineId>:<trajetoId>:<vehicleId>`**. This matches the vendor's own code (`v.linhaId + ":" + v._id + ":*"`, `"*:*:" + vehicleId`, `"0:0:*"`, `"_"`) and the Redis key carried in each vehicle: `chaveRedis: "mapasinotico:1170:<idLinha>:<idTrajeto>"`.

| Subscription sent | Vehicles in `sync` |
|---|---|
| `*:*:*` | **0** (global wildcard not supported) |
| `5672958ca4756a9957dbd7fb:*:*` (line 711, all trajetos) | **0** (trajeto wildcard not supported) |
| `*:5672958ca4756a9957dbd7f9:*` | 0 |
| `*:5672958ca4756a9957dbd7f9` (2 segments) | 0 |
| `1170:<line>:<trajeto>` | 0 (the first segment is not the client id) |
| `<line>:<trajeto>` (2 segments) | 0 |
| **`5672958ca4756a9957dbd7fb:5672958ca4756a9957dbd7f9:*`** (711 IDA) | **17** |
| same string sent again (re-subscribe) | 17 again (fresh `sync`) |
| `*:*:56708` (one vehicle by `idVeiculo`) | **1** |
| `0:0:*` (vehicles with no line/trajeto, "sem serviço") | **33**. These have no `sinotico` object. |
| `["_"]` | no event (means "nothing") |
| `[711 IDA, 319 IDA]` (two strings) | 31 = 17 + 14 (union) |
| all 403 `line:trajeto:*` strings from `lines.json` | 471 |
| 403 strings + `0:0:*` | 504 (the recording) |

So **to receive everything, subscribe to every `lineId:trajetoId:*` from `lines.json` plus `0:0:*`**. That is 404 strings, about 21.8 KB in one frame, and it was accepted. Re-subscribing replaces the set and triggers a new full `sync`. The server sends no diff.

---

## 2. Vehicle payload

Source: `fixtures/socket/sync.json` (504 vehicles). There is one object per vehicle, and `id` is unique.

### 2.1 Top level

| Field | Type | Example | Notes |
|---|---|---|---|
| `id` | string | `"1170_56708"` | `<clienteId>_<idVeiculo>`. Use it as the key for update/remove. |
| `clienteId` | number | `1170` | |
| `idVeiculo` | number | `56708` | Used in the `*:*:<id>` subscription |
| `prefixoVeiculo` | string | `"152"` | Fleet number shown on the bus. Matches forecast `prefixoVeiculo`. |
| `numOrdem` | string | `"152"` | Equal to the prefixo in the samples checked |
| `placa` | string | `"QCY5283"` | **The field is `placa`, not `placaVeiculo`** (pontoos' own backend renames it) |
| `gps` | GeoJSON-ish Point | `{"longitude":-56.05549,"latitude":-15.65145,"type":"Point","coordinates":[-56.05549,-15.65145]}` | **`coordinates` is `[lng, lat]`** (GeoJSON). Named `latitude`/`longitude` are also present. They agree in 504/504 vehicles. Lat range -15.68…-15.54, lng -56.15…-55.94. |
| `gpsAnterior` | same shape | | previous fix |
| `orientacao` | string | `"ne"` | one of `n ne e se s sw w nw` |
| `orientacaoInt` | number | `23` | heading in degrees 0–359 (observed 0…339) |
| `velocidadeAtual` | number | `0` | **km/h** (inferred: observed 0–61, p99 31, which is plausible urban bus speed in km/h and implausible as m/s) |
| `ignicao` | 0/1 | | |
| `panico` | 0/1 | | |
| `offline` | boolean | `false` | false for all 504, even though the newest fix is 21 days old, so **do not trust it for staleness**. Use `dataTransmissao`. |
| `sinalGPS` | number | `1` | |
| `dataTransmissao` | string | `"2026-09-27T00:43:42.000+0000"` | **UTC**, ISO-like with `+0000` (no colon). `Date.parse` handles it. Second precision. |
| `dataTransmissaoS` | string | `"26/09/2026 20:43:42"` | **local time UTC-4**, `DD/MM/YYYY HH:mm:ss`. It equals `dataTransmissao - 4h` in 504/504 vehicles. Cuiabá has no DST, so this matches `America/Cuiaba`. |
| `timezone` | string | `"America/Manaus"` | always this value (also UTC-4) |
| `nomeEmpresa` | string | `"Caribus Transportes"` | **Encoding is broken**: non-ASCII arrives as U+FFFD (`"Integra��o Transporte"`, `"R�pido Cuiab�"`). Operators seen: CMT URBANO, Integração Transporte, Caribus Transportes, VPAR TRANSPORTES, Rápido Cuiabá, União Transporte (Municipal). |
| `empresaId` | string | `"10127"` | |
| `consorcio` | `{consorcioId:number, consorcio:string}` | `{86,"AGER"}` | |
| `pontoMaisProximo` | string | `"Integra��o Transporte"` | free text, same encoding problem |
| `alerta` | `{corEvento:string, emEvento:boolean}` (optional) | `{"corEvento":"\"#fc00c6\"","emEvento":true}` | `corEvento` is a JSON string *inside* a string |
| `identificador`, `hodometro`, `input1..5`, `idRota`, `motorista{matricula}`, `cobrador{matricula}`, `chaveRedis`, `icone`, `qtEnvio`, `linhaValidador`, `sentidoValidador`, `externaIdTrajeto`, `empresaCNPJ`, `estaNaGaragem` | misc | | internal fields. `chaveRedis` = `mapasinotico:1170:<idLinha>:<idTrajeto>` |
| `sinotico` | object, **absent for the 33 `0:0:*` vehicles** | | see 2.2 |

### 2.2 `sinotico` (trip state)

| Field | Type | Example | Notes |
|---|---|---|---|
| `idLinha` / `numeroLinha` / `nomeLinha` | string | `"56f0…2184"` / `"007"` / `"007 - RODOVIÁRIA / VIA PONTE NOVA (AEROPORTO)"` | `idLinha` = `lines.json[].id` |
| `idTrajeto` / `nomeTrajeto` / `sentidoTrajeto` | string | `"56f0…2182"` / `"007 - IDA"` / `"ida"` | `idTrajeto` = `lines.json[].trajetos[].id`. Sentido is `ida`, `volta` or `unico`. |
| `kmTrajeto` | number | `13` | km |
| `percentTrajeto` | number | `37.4` | **0–100** (observed 0…99.99), same scale as stop `porcentagemTrajeto` |
| `previsoesPontosParada` | `{[stopId]: number}` (optional, present on 311/471) | `{"57d6eed1…abc3":671812,…}` | **Keys are stop ids** (`pontoInteresse` ids, i.e. `pontos/{trajetoId}[].id`). **Values are milliseconds until arrival**, counted from `dataTransmissao`. **Only stops ahead** of the bus are included. Proof (vehicle `1170_62998`, line 024, `percentTrajeto` 37.4, from `sync.json`): 18 keys, all in `pontos/56d9dcf2a56a8696497eb93f`. The first one is "Casa Domingos" at 39.4 % = 60 000 ms. Values rise monotonically with stop percent (1.0, 2.3, 3.5 … 24.3 min). The final stop "TRT" = 1 763 110 ms = 29 min 23 s, which equals `previsaoChegada` `"00:29:23"`. |
| `previsaoChegada` | string `HH:MM:SS` | `"00:29:23"` | **duration until arrival at the trajeto's final stop** (see above). `"00:00:00"` when not computed. |
| `previsaoChegadaEmMinutos` | number | `0` | always 0 or absent in the snapshot, so not useful |
| `tempoViagem` | string `HH:MM:SS` (optional) | `"00:57:23"` | **elapsed** time of the current trip (values reach `"05:28:38"` on stale vehicles) |
| `tempoViagemDia` | string `HH:MM:SS` | | elapsed driving time today |
| `ultimoPonto` | `{idPontoInteresse, nomePonto, dataEntrada (UTC +0000), dataEntradaS (local DD/MM/YYYY HH:mm:ss)}` | | last stop passed |
| `foraCerca` | boolean | `true` | off-route (outside the trajeto fence) |
| `estadoViagem` | number | 1, 2, 3 | meaning not determined |
| `statusViagem` | number | always 0 | |
| `partidaProgramada` | — | | **not present in this payload** (the brief listed it). The nearest equivalents are `dataHoraPartidaPlanejada` (UTC string, optional) and `previsaoPartida` (boolean). |
| `pontoInteresseInicial` / `pontoInteresseFinal` | string | `"TERMINAL ANDRE MAGGI"` / `"RODOVIARIA"` | names of the trajeto's start and end stops |
| `qtPassageiroViagem`, `qtPassageiroDia`, `qtPassageiroDesembarque` | number | | passenger counters |
| `veicAnterior` / `veicPosterior` | `{idVeiculo, prefixo, idCliente, percentualTrajeto}` | | neighbouring buses on the same trajeto |
| `colorIdx`, `empresaId`, `prumo*`, `kmAcumulado*`, `tempoPermanenciaSituacao`, `copiloto*`, `tempoDeRegulagem`, `intervaloEntreVeiculos`, `transito`, `percentPlanejada`, `previsaoChegadaPlanejada`, `tabelaId`, `pontoInteresse`, `porcentagemVeiculo` | misc | | internal fields |

---

## 3. Timing statistics

**Could not be computed from the upstream: the 270 s recording of all 504 vehicles contains zero `update`/`insert`/`remove` events.**

What was tried:
- `fixtures/socket/recording.ndjson`: a raw-`ws` client on websocket2, subscribed to all 403 `line:trajeto:*` strings plus `0:0:*`, pinging every 25 s (all pings answered, socket healthy, closed by us at 270 s). Result: 1 `sync` event, nothing else.
- Snapshot freshness, computed as `receivedAt - Date.parse(dataTransmissao)`: min 21.0 days, p10 34.5 days, p50 34.5 days, p90 35.1 days, max 893.8 days (measured on the 471-vehicle all-trajetos snapshot). The newest fix is `2026-11-14T15:21:12Z`. The feed apparently stopped around 1 to 14 Nov 2026.
- `websocket.zn5` (the other host) returns no data at all (§1.1).
- REST forecasts are empty (§4.5), which fits with no live trips.

So there is no meaningful fix-interval or latency distribution to report. Once a live feed exists, compute them this way: per vehicle `id`, sort events by `dataTransmissao`, take consecutive differences (excluding repeats with equal `dataTransmissao`) and report p10/p50/p90. For latency, use `t - Date.parse(dataTransmissao)` per event.

For comparison only, from one read of pontoos' own backend at 15:38:19Z (a third party, not upstream): 188 vehicles, `receivedAt - dataTransmissao` p10/p50/p90 = **-84 s / -70 s / +139 s**. Negative values mean their timestamps run ahead of our clock (UTC per the HTTP `Date` header), so they probably carry a clock offset. Response header: `Cache-Control: public, max-age=5`.

---

## 4. REST

Base `https://zn5.sinopticoplus.com/api`, header `Accept: application/json`. All endpoints are unauthenticated GETs (except the one returning 401 below). Every response carries `Access-Control-Allow-Origin: *`, a weak `ETag`, **no `Cache-Control`/`Expires`**, and an Express `Set-Cookie: connect.sid` that is not needed. Latency is about 150–200 ms, or about 1.1 s for the lines list. No rate limiting or `Retry-After`/rate headers appeared in about 30 requests paced at 1.6 req/s.

### 4.1 `GET /mapa/consultarLinhasPorCliente?idCliente=1170&version=1.0&search=`: line catalogue

About 76.6 KB, 183 lines, 403 trajetos (179 `ida`, 179 `volta`, 45 `unico`). `search=` filters by text.

| Field | Type | Notes |
|---|---|---|
| `id` / `_id` | string (24-hex) | line id, identical values |
| `clienteId` | number | 1170 |
| `numero` | string | **not unique**: 206, 310, 314, 323, 390, 501, 605, 855, A07, R01 appear twice. Some have trailing dots or spaces (`"409."`, `"313 C"`). Key on `id`. |
| `descr` | string | `"007 - RODOVIÁRIA / VIA PONTE NOVA (AEROPORTO)"` (correct UTF-8 here) |
| `toForecast` | boolean | false for 23 lines |
| `trajetos[]` | `{id, _id, nome, sentido}` | 1 to 14 per line. Sentido is `ida`, `volta` or `unico`. A line can have several trajetos with the same sentido (e.g. 206: `206 - IDA`, `206 - VOLTA`, `206B - IDA`). |

Ordering: not sorted by `numero` (`"000"` comes near the end). Sort client-side.

### 4.2 `GET /mapaExterno/linha/1170/linha/{lineId}?version=1.0`: **full line with geometry and stops**

30–117 KB (711: 116.5 KB, 072: 30.1 KB). One object.

| Field | Type | Notes |
|---|---|---|
| `id`, `numero`, `descr`, `toForecast`, `circuito`, `ultimaAtualizacao` (ISO UTC) | | `circuito` is false even for the `unico` line 072 |
| `trajetos[]` | object | all trajetos of the line, see below |
| `veiculos[]` | `{id:number, prefixo, placa, nomeEmpresa, idEmpresa, descModeloVeiculo, idModeloVeiculo}` | **assigned fleet, not live positions** (711: 17 entries). `descModeloVeiculo` e.g. "Onibus urbano - Ar Condicionado". |
| `empresas[]`, `consorcios[]`, `consorcio` | | operator info |

`trajetos[]` element:

| Field | Type | Notes |
|---|---|---|
| `id`, `nome`, `sentido` | string | same as in `lines.json` |
| `way` | `{type:"LineString", coordinates:[[lng,lat],…]}` | **polyline, `[lng, lat]` order**, in travel order (first point next to `startPoint`). 711 IDA: 231 points, 072: 358 points. |
| `fence` | GeoJSON Polygon `[lng,lat]` | corridor used for `foraCerca` |
| `startPoint`, `endPoint` | `{id, gps:{type:"Point",coordinates:[lng,lat]}, gpsPolygon}` | first and last stop (ids match the `isIncial`/`isFinal` stops of 4.3) |
| `wayPoints[]` | `{id, porcentagemTrajeto:number, gps:{coordinates:[lng,lat]}, gpsPolygon, inativo, kmPonto, …}` | **intermediate stops with coordinates, sorted by `porcentagemTrajeto` ascending** (verified for 711 ida/volta and 072). Start and end stops are *not* included. Every wayPoint id appears in `pontos/{trajetoId}`. |
| `kmTrajeto` | number | km (711 IDA 19.7) |
| `tempoMedioViagem` | number | minutes (711: 60, 072: 120) |
| `colorIdx`, `sentidoTipo`, `raioTrajeto` (m), `percentConclusao`, `codigosIntegracao[]`, `ativo` | misc | |

### 4.3 `GET /mapaExterno/linha/1170/pontos/{trajetoId}`: ordered stop list (no coordinates)

**The parameter is a trajeto id.** With a line id it returns `[]` (verified). Size is 1–10 KB.

| Field | Type | Notes |
|---|---|---|
| `id` / `_id` | string | stop (pontoInteresse) id, the key in `previsoesPontosParada` |
| `nome` | string | |
| `identificador` | string | short code, e.g. `"RODOV"` |
| `porcentagemTrajeto` | number | position along the trajeto, 0–100 |
| `isIncial` (sic) / `isFinal` | boolean, present only when true | start and end stop |
| `id_migracao` | number | |

Ordering: **the first one or two elements are the endpoints**. They have a small negative `porcentagemTrajeto` (e.g. -0.51) and carry `isIncial`/`isFinal`, **in either order** (711 ida: INI then FIN, 711 volta: FIN then INI). For `unico` it is one element with both flags (072: "GARAGEM CARIBUS"). The remaining elements are intermediate stops sorted by `porcentagemTrajeto` ascending. **Correct order = [isIncial stop] + intermediates sorted by percent + [isFinal stop]** (for `unico` the same stop opens and closes the loop). **No coordinates and no trajeto reference** in the items. Coordinates come from 4.2 (`wayPoints` / `startPoint` / `endPoint`) or 4.6.

### 4.4 `GET /mapaExterno/trajeto/1170/{trajetoId}`

Returns a **1-element array** containing the full line object of 4.2 with `trajetos` filtered to the requested trajeto only (plus `veiculos`, `empresas`). Size 30–64 KB. It adds nothing over 4.2.

### 4.5 `GET /mapaExterno/forecast/trajeto/previsao/1170/{pontoId}/{trajetoId}`

**Path parameters: `{clienteId}/{pontoId}/{trajetoId}`**. Source: vendor resource definition `getPrevisaoPontos: '/mapaExterno/forecast/trajeto/previsao/:clienteId/:ponto/:trajeto'` in `https://mapaexterno.zn5.m2mcontrol.com.br/scripts/factories/linhas.js`. Every call returned `200 []` (2 bytes), with either parameter order, for stops on lines 007, 711 and 072. That fits with no live trips. **Item shape is unverified.** From pontoos' parser: `{prefixoVeiculo: string, previsao_ponto: "HH:MM", dataRaw: string (Date-parsable)}`.

### 4.6 `GET /pontoInteresse/porId/1170/{stopId}` and `GET /pontoInteresse/1170`

- `porId`: a 1-element array, about 620 B: `{id, nome, endereco, gps:{type:"Point",coordinates:[lng,lat]}, gpsPolygon, toForecast, fl_ativo, gtfsStop:[], atualizacao, …}`. Encoding: `endereco` is **double-encoded UTF-8** (`"Av. JoÃ£o Ponce de Arruda … VÃ¡rzea Grande - MT"`), so it needs a latin1→utf8 fix.
- `/pontoInteresse/1170`: **770 KB**, 3 871 POIs, `{id, nome, endereco, clienteId, externalId, id_migracao}`. **No coordinates**, so it is not useful for the map.

### 4.7 Other paths tried

| Path | Result |
|---|---|
| `/mapaExterno/linha/1170/trajetos/{lineId}` | 404 |
| `/linhaComVeiculos/1170` | 401 (12 B) |
| `/mapaExterno/linha/linhas/exports/1170` | 404 |
| `/mapaExterno/linha/pontoPorLinha/1170/{stopId}` | 404 |
| `/mapaExterno/linha/tags` | 404 |

---

## 5. Building the network

There is **no single endpoint for all lines with geometry**. The cheapest complete build is:

1. `lines.json` (1 call) gives lines and their trajeto ids.
2. `GET /mapaExterno/linha/1170/linha/{lineId}` **once per line** (183 calls, about 5–10 MB total, estimated from 30–117 KB per line) gives, per trajeto: the polyline `way` (`[lng,lat]`), `startPoint`/`endPoint` with gps, and the intermediate stops (`wayPoints`) with gps, already sorted by `porcentagemTrajeto`.
   Ordered stops for a trajeto = `startPoint` + `wayPoints` (sorted by `porcentagemTrajeto`) + `endPoint`. You do not need `pontos/{trajetoId}` except for stop names: wayPoints and start/end points carry no `nome`. **Stop names** come from `pontos/{trajetoId}` (403 calls, 1–10 KB each) or `pontoInteresse/1170` (1 call, 770 KB, names keyed by id). The cheapest option is the latter.
3. A stop id is shared across trajetos and lines (e.g. `574dd645557332fc2618b791` RODOVIARIA). Dedupe stops by id.

At ≤2 req/s the full build takes about 1.5 to 3.5 minutes, so it should be done **at build time** and shipped as a static JSON file, not fetched by each browser.

Other gaps:
- **Live positions:** the M2M socket is frozen as of the test (§3). A browser-only PWA has no working live source on this upstream today. pontoos gets live data from a GTFS-Realtime feed (`_gtfs: true` records, 188 vehicles) through its own collector. That feed's URL is server-side, and web searches found no public Cuiabá / Várzea Grande GTFS-RT feed. Any decision to build on this API needs this risk resolved first.
- **Schedules:** none of the endpoints above return timetables (the line object has `programado: []`).
- **Encoding:** `nomeEmpresa`/`pontoMaisProximo` lose accents irreversibly (U+FFFD). `endereco` is mojibake that can be fixed.
