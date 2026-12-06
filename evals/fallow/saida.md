# fallow

Rodado em 2026-12-05T17:37:36.590Z por `node evals/fallow/rodar.mjs` (AMD Ryzen 5 5500, 12 núcleos, win32).
fallow fallow 3.51.0
verified: yes (cache hit at node_modules\.pnpm\@fallow-cli+win32-x64-msvc@3.51.0\node_modules\@fallow-cli\win32-x64-msvc\.fallow-verified); fallow 3.51.0 signed. Config candidata: `evals/fallow/fallowrc.candidata.json`.

## 1. Árvore como está

### sem config: 117 achados

```
duplicate_exports :createEngine
duplicate_exports :createFeed
duplicate_exports :loadNetwork
next_steps 
unused_dev_dependencies package.json:bun
unused_dev_dependencies package.json:fallow
unused_exports src/core/config.ts:APP_NAME
unused_exports src/core/config.ts:CLIENT_ID
unused_exports src/core/config.ts:REST_BASE
unused_exports src/core/config.ts:SOCKET_URL
unused_exports src/data/codec.ts:FORMAT_VERSION
unused_exports src/data/codec.ts:dayTypeOf
unused_exports src/data/index.ts:dayTypeOf
unused_exports src/dev/fakes.ts:buildFakeNetwork
unused_exports src/dev/fakes.ts:pointAlong
unused_exports src/engine/engine.ts:travelSeconds
unused_exports src/engine/geometry.ts:segmentAt
unused_exports src/engine/index.ts:DEFAULT_INFER_PARAMS
unused_exports src/engine/infer.ts:DEFAULT_INFER_PARAMS
unused_exports src/engine/sim/fleet.ts:DEFAULT_SIM
unused_exports src/engine/sim/index.ts:DEFAULT_EVAL
unused_exports src/engine/sim/index.ts:DEFAULT_SIM
unused_exports src/engine/sim/index.ts:gauss
unused_exports src/engine/sim/index.ts:mulberry32
unused_exports src/engine/sim/index.ts:percentiles
unused_exports src/engine/sim/index.ts:toLngLat
unused_exports src/engine/sim/index.ts:uniform
unused_exports src/engine/sim/metrics.ts:DEFAULT_EVAL
unused_exports src/engine/sim/metrics.ts:percentiles
unused_exports src/engine/sim/network.ts:toLngLat
unused_exports src/map/layers.ts:shapeCoords
unused_exports src/realtime/feed.ts:BACKOFF_BASE_MS
unused_exports src/realtime/feed.ts:BACKOFF_CAP_MS
unused_exports src/realtime/feed.ts:FALLBACK_INTERVAL_MS
unused_exports src/realtime/feed.ts:FEED_BBOX
unused_exports src/realtime/feed.ts:OFFLINE_AFTER_FAILURES
unused_exports src/realtime/feed.ts:QUICK_RETRY_MS
unused_exports src/realtime/feed.ts:REQUEST_TIMEOUT_MS
unused_exports src/realtime/feed.ts:UPDATE_MARGIN_MS
unused_exports src/realtime/feed.ts:estimatePeriod
unused_exports src/realtime/feed.ts:parseVehicle
unused_exports src/realtime/index.ts:createFeedWith
unused_exports src/realtime/proxy.ts:CORS_HEADERS
unused_exports src/state/app.ts:OLD_FIX_SEC
unused_exports src/state/app.ts:clockOffsetMs
unused_exports src/state/app.ts:lastFixAt
unused_exports src/state/app.ts:schedulesError
unused_exports src/state/deps.ts:usingFakes
unused_exports src/state/layout.ts:PEEK_PX
unused_exports src/state/layout.ts:WIDE_QUERY
unused_exports src/state/modelStore.ts:MODEL_STORE_VERSION
unused_exports src/state/schedule.ts:hasSchedule
unused_exports src/state/search.ts:SEARCH_LIMIT
unused_exports src/state/theme.ts:systemDark
unused_exports src/state/theme.ts:themePref
unused_exports src/state/vehicles.ts:MOVED_M
unused_exports src/ui/icons.tsx:IconChevron
unused_exports src/ui/icons.tsx:IconSwap
unused_exports src/ui/views/Home.tsx:FavList
unused_exports src/ui/views/LineView.tsx:trajetoArrivals
unused_files e2e/support/make-snapshot.mjs
unused_files evals/bun-check/rodar.mjs
unused_files evals/bun-fmt/rodar.mjs
unused_files evals/bun-lint/rodar.mjs
unused_files evals/e2e-defeitos/rodar.mjs
unused_files evals/fallow/rodar.mjs
unused_files evals/flashwright/rodar.mjs
unused_files evals/gate-paralelo/rodar.mjs
unused_files evals/lib/arvore.mjs
unused_files evals/lib/medir.mjs
unused_files scripts/eval/record.ts
unused_files scripts/eval/replay.ts
unused_files src/map/loadMapLibre.ts
unused_types src/data/index.ts:DecodedNetwork
unused_types src/dev/fakes.ts:ShapePoint
unused_types src/engine/geometry.ts:PointOnShape
unused_types src/engine/index.ts:EngineWithModel
unused_types src/engine/index.ts:InferParams
unused_types src/engine/infer.ts:InferResult
unused_types src/engine/infer.ts:LineMemory
unused_types src/engine/match.ts:MatchOptions
unused_types src/engine/model.ts:RemainingTime
unused_types src/engine/sim/fleet.ts:GroundTruth
unused_types src/engine/sim/fleet.ts:SimConfig
unused_types src/engine/sim/index.ts:EtaBucket
unused_types src/engine/sim/index.ts:EvalOptions
unused_types src/engine/sim/index.ts:GroundTruth
unused_types src/engine/sim/index.ts:Pcts
unused_types src/engine/sim/index.ts:Rand
unused_types src/engine/sim/index.ts:Recording
unused_types src/engine/sim/index.ts:Report
unused_types src/engine/sim/index.ts:SimConfig
unused_types src/engine/sim/index.ts:SimShapeSpec
unused_types src/engine/sim/metrics.ts:EtaBucket
unused_types src/engine/sim/metrics.ts:EvalOptions
unused_types src/engine/sim/metrics.ts:Pcts
unused_types src/engine/sim/metrics.ts:Report
unused_types src/engine/sim/network.ts:SimShapeSpec
unused_types src/map/layers.ts:FC
unused_types src/map/layers.ts:VehicleProps
unused_types src/realtime/index.ts:FeedDeps
unused_types src/realtime/proxy.ts:ProxyOptions
unused_types src/realtime/proxy.ts:VehiclesHandler
unused_types src/realtime/wire.ts:SlimPayload
unused_types src/state/format.ts:EtaText
unused_types src/state/location.ts:LocStatus
unused_types src/state/location.ts:NearStop
unused_types src/state/modelStore.ts:ModelEngine
unused_types src/state/pace.ts:TripMinutes
unused_types src/state/search.ts:SearchResult
unused_types src/state/theme.ts:ThemePref
unused_types src/state/time.ts:LocalTime
unused_types src/state/url.ts:LineKeyResolution
unused_types src/state/vehicles.ts:ConfidenceReason
unused_types src/state/vehicles.ts:LineKind
unused_types src/state/vehicles.ts:VehicleLine
workspace_diagnostics .
```

### com a config candidata: 103 achados de código morto, 1 de arquitetura (ciclo, fronteira)

```
duplicate_exports :createEngine
duplicate_exports :createFeed
duplicate_exports :loadNetwork
next_steps 
unused_exports src/core/config.ts:APP_NAME
unused_exports src/core/config.ts:CLIENT_ID
unused_exports src/core/config.ts:REST_BASE
unused_exports src/core/config.ts:SOCKET_URL
unused_exports src/data/codec.ts:FORMAT_VERSION
unused_exports src/data/codec.ts:dayTypeOf
unused_exports src/data/index.ts:dayTypeOf
unused_exports src/dev/fakes.ts:buildFakeNetwork
unused_exports src/dev/fakes.ts:pointAlong
unused_exports src/engine/engine.ts:travelSeconds
unused_exports src/engine/geometry.ts:segmentAt
unused_exports src/engine/index.ts:DEFAULT_INFER_PARAMS
unused_exports src/engine/infer.ts:DEFAULT_INFER_PARAMS
unused_exports src/engine/sim/fleet.ts:DEFAULT_SIM
unused_exports src/engine/sim/index.ts:DEFAULT_EVAL
unused_exports src/engine/sim/index.ts:DEFAULT_SIM
unused_exports src/engine/sim/index.ts:gauss
unused_exports src/engine/sim/index.ts:mulberry32
unused_exports src/engine/sim/index.ts:percentiles
unused_exports src/engine/sim/index.ts:toLngLat
unused_exports src/engine/sim/index.ts:uniform
unused_exports src/engine/sim/metrics.ts:DEFAULT_EVAL
unused_exports src/engine/sim/metrics.ts:percentiles
unused_exports src/engine/sim/network.ts:toLngLat
unused_exports src/map/layers.ts:shapeCoords
unused_exports src/realtime/feed.ts:BACKOFF_BASE_MS
unused_exports src/realtime/feed.ts:BACKOFF_CAP_MS
unused_exports src/realtime/feed.ts:FALLBACK_INTERVAL_MS
unused_exports src/realtime/feed.ts:FEED_BBOX
unused_exports src/realtime/feed.ts:OFFLINE_AFTER_FAILURES
unused_exports src/realtime/feed.ts:QUICK_RETRY_MS
unused_exports src/realtime/feed.ts:REQUEST_TIMEOUT_MS
unused_exports src/realtime/feed.ts:UPDATE_MARGIN_MS
unused_exports src/realtime/feed.ts:estimatePeriod
unused_exports src/realtime/feed.ts:parseVehicle
unused_exports src/realtime/index.ts:createFeedWith
unused_exports src/realtime/proxy.ts:CORS_HEADERS
unused_exports src/state/app.ts:OLD_FIX_SEC
unused_exports src/state/app.ts:clockOffsetMs
unused_exports src/state/app.ts:lastFixAt
unused_exports src/state/app.ts:schedulesError
unused_exports src/state/deps.ts:usingFakes
unused_exports src/state/layout.ts:PEEK_PX
unused_exports src/state/layout.ts:WIDE_QUERY
unused_exports src/state/modelStore.ts:MODEL_STORE_VERSION
unused_exports src/state/schedule.ts:hasSchedule
unused_exports src/state/search.ts:SEARCH_LIMIT
unused_exports src/state/theme.ts:systemDark
unused_exports src/state/theme.ts:themePref
unused_exports src/state/vehicles.ts:MOVED_M
unused_exports src/ui/icons.tsx:IconChevron
unused_exports src/ui/icons.tsx:IconSwap
unused_exports src/ui/views/Home.tsx:FavList
unused_exports src/ui/views/LineView.tsx:trajetoArrivals
unused_files src/map/loadMapLibre.ts
unused_types src/data/index.ts:DecodedNetwork
unused_types src/dev/fakes.ts:ShapePoint
unused_types src/engine/geometry.ts:PointOnShape
unused_types src/engine/index.ts:EngineWithModel
unused_types src/engine/index.ts:InferParams
unused_types src/engine/infer.ts:InferResult
unused_types src/engine/infer.ts:LineMemory
unused_types src/engine/match.ts:MatchOptions
unused_types src/engine/model.ts:RemainingTime
unused_types src/engine/sim/fleet.ts:GroundTruth
unused_types src/engine/sim/fleet.ts:SimConfig
unused_types src/engine/sim/index.ts:EtaBucket
unused_types src/engine/sim/index.ts:EvalOptions
unused_types src/engine/sim/index.ts:GroundTruth
unused_types src/engine/sim/index.ts:Pcts
unused_types src/engine/sim/index.ts:Rand
unused_types src/engine/sim/index.ts:Recording
unused_types src/engine/sim/index.ts:Report
unused_types src/engine/sim/index.ts:SimConfig
unused_types src/engine/sim/index.ts:SimShapeSpec
unused_types src/engine/sim/metrics.ts:EtaBucket
unused_types src/engine/sim/metrics.ts:EvalOptions
unused_types src/engine/sim/metrics.ts:Pcts
unused_types src/engine/sim/metrics.ts:Report
unused_types src/engine/sim/network.ts:SimShapeSpec
unused_types src/map/layers.ts:FC
unused_types src/map/layers.ts:VehicleProps
unused_types src/realtime/index.ts:FeedDeps
unused_types src/realtime/proxy.ts:ProxyOptions
unused_types src/realtime/proxy.ts:VehiclesHandler
unused_types src/realtime/wire.ts:SlimPayload
unused_types src/state/format.ts:EtaText
unused_types src/state/location.ts:LocStatus
unused_types src/state/location.ts:NearStop
unused_types src/state/modelStore.ts:ModelEngine
unused_types src/state/pace.ts:TripMinutes
unused_types src/state/search.ts:SearchResult
unused_types src/state/theme.ts:ThemePref
unused_types src/state/time.ts:LocalTime
unused_types src/state/url.ts:LineKeyResolution
unused_types src/state/vehicles.ts:ConfidenceReason
unused_types src/state/vehicles.ts:LineKind
unused_types src/state/vehicles.ts:VehicleLine
workspace_diagnostics .
workspace_diagnostics .
```

## 2. Modo de diff (`fallow audit --base <base>`)

- F1 export sem uso num módulo usado: `src/core/plantadoUsado.ts`
- F2 arquivo sem uso: `src/state/plantadoOrfao.ts`
- F3 ciclo de import (a ↔ b): `src/core/plantadoCicloA.ts`
- F3b (segunda ponta do ciclo): `src/core/plantadoCicloB.ts`
- F4 dependência sem uso: `left-pad` no package.json

Saída 1; 4 achados introduzidos, 7 herdados:

```
circular_dependencies src/core/plantadoCicloA.ts → src/core/plantadoCicloB.ts (introduzido)
detectors 
next_steps 
top_render_fan_in src/ui/App.tsx
top_render_fan_in src/ui/common.tsx
top_render_fan_in src/ui/icons.tsx
top_render_fan_in src/ui/views/Home.tsx
unused_dependencies package.json:left-pad (introduzido)
unused_exports src/core/plantadoUsado.ts:naoUsado (introduzido)
unused_files src/state/plantadoOrfao.ts (introduzido)
workspace_diagnostics .
```

Plantados acusados: F1, F2, F3, F4 de F1, F2, F3, F4.

## 3. Tempo do `fallow audit` de diff

- 888 [888–893] ms (n=5)

**Adotar:** não — 104 achados na árvore como está com a config candidata (ver a classificação em docs/EVIDENCIAS.md). Este projeto não é um repositório git: o modo de diff não tem base para rodar no `pnpm check` hoje.
