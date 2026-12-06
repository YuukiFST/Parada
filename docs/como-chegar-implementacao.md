# Como chegar: implementation report

Built to `docs/DESIGN-COMO-CHEGAR.md` on 2026-12-05, plus three owner requests made during the work (section 8).
Nothing is committed; no dependency was added to `package.json`; the owner's dev server on port 5180 was never started or stopped.

## 1. Acceptance checks (spec section 11)

Evidence: `e2e` = a test in `e2e/specs/`; `shot` = a file in `docs/design/como-chegar/`; `probe` = a Playwright script run against a private dev server (ports 5182/5183, `?fake=1`) or the production preview (4190), not kept in the repo.

| # | Result | Evidence or reason |
| --- | --- | --- |
| 1 | pass | Nav unchanged (four tabs); `shell.spec.ts` snapshots at 390 and 1280 px. 320 px not shot. |
| 2 | pass | `search.spec.ts`; places search matches without accents (`places-search` normalises); "205" ranks the line first. |
| 3 | pass | `ensurePlaces()` runs on the search field's focus (`Home.tsx`), on the chooser and, new, when the URL already names a `lugar:` endpoint (section 6). Not on app load. |
| 4 | pass | Planner is `plan-*.js` (20,877 B gzip). Entry fell from 46,044 to 43,872 B gzip (section 3). |
| 5 | pass | `trip.spec.ts` "searching a place…": URL `para=lugar%3A…`, reload restores. Back to the search with its query: covered by `back.spec.ts` behaviour, not asserted for this path. |
| 6 | pass | Same test: no `de=` with location granted; `src/state/url.test.ts` round trips never write coordinates for `aqui`, `casa`, `trabalho`. |
| 7 | pass | `trip.spec.ts` "location denied": denied text, "Buscar partida", "Escolher no mapa", origin written as `de=<lat>,<lng>` from the map pick. A stop as origin writes `de=ponto:<id>` (unit round trip). |
| 8 | pass (code) | `para=casa` without Casa resolves to `unset` and shows "A casa não está definida neste aparelho." with "Definir casa"; `url.test.ts` "never writes the rider location or saved places as coordinates". The screen itself is not driven by a test. |
| 9 | changed | Rows show plates, boarding stop, walk minutes, range, transfers and a trailing `DepartureMark` (`Eta` or `Planned` only). The plates no longer carry direction stripes: owner request 1 overrides the spec. |
| 10 | pass (code) | `inferredBus()` is passed as `exclude` to `enrichWithLive` (`planner.ts`). No test: neither a unit test of that call nor a fake-fleet scenario with an inferred bus at the boarding stop. |
| 11 | pass | Real trips 1, 2, 5 at 20:00: all `Planned` "programado", and the detail says "Nenhum ônibus desta linha ao vivo agora…" (shots `*-1b-detalhe`, `*-5b-detalhe`). |
| 12 | pass | Real trip 3 (604 then 007): "Conexão estimada: confira o horário ao descer…" (shot `padrao-claro-390-3b-detalhe.png`). |
| 13 | pass | Ranges everywhere ("12–74 min"); `trip.spec.ts` asserts the accessible name "Total de a a b minutos" or "cerca de"; clock in Geist Sans. |
| 14 | partial | Walk-only ordering is unit-tested (`plan.test.ts` "puts the walk first only when faster…"); the 1.4 km / 3 km and 150 m thresholds are implemented but not driven by a test. |
| 15 | partial | Every section 3 state is implemented with its verbatim text; reached in e2e: denied, offline, option gone (unit), already close (unit), no stop within 800 m (real trip 4). Not every state has a fixture. |
| 16 | pass | `trip.spec.ts` offline (production build): planning from cache, offline notice, no `.eta` in the list. Walks say "caminho estimado" (no routed walks offline). |
| 17 | pass | `trip.spec.ts`: `opcao=` written, reload restores; missing key shows "Esta opção não está mais disponível…" (implemented, not tested). |
| 18 | pass | Controller layers: ridden slices only, board ring vs alight dot, labels "Pegue aqui" / "Desça aqui", walks dashed (routed) or dotted (estimated) in `--map-walk`, buses limited to the itinerary's trajetos (`mapScope.trajetos`). Shots `*-1b-detalhe`. |
| 19 | pass | `tripFrame` fit above the half sheet and beside the panel; jumps under reduced motion (`dur()` returns 0). Re-fits after a resize or sheet snap (section 8, camera). |
| 20 | pass | `.perf` scenario `trip_follow` counts feed requests; the subset is the itinerary's lines; the service worker routes `/api/vehicles` NetworkOnly. Cadence is the learned feed period (about 16 s), not 30 s: AGENTS.md invariant wins. |
| 21 | partial | Following implemented (current step, "faltam n pontos", "Desça no próximo ponto" once, `watchPosition` cleared on leave). Step, cue and pause logic unit-tested (`plan.test.ts` "cues the alight stop…", "arrives within 50 m…"); the `trip_follow` perf session turns it on; no e2e walks a simulated location along the trajeto. |
| 22 | partial | Poor accuracy pauses cues (`plan.test.ts` "pauses with poor accuracy…") and the view shows the paused sentence; no e2e. |
| 23 | pass | `trip.spec.ts` "a destination filters Perto". |
| 24 | pass | Same test: 44 px "Limpar destino", `para` removed, focus on "Perto de você". |
| 25 | pass | `StopView` with `to`: "Para <destino>" rows or the no-direct message with two actions; without `to`, "Como chegar aqui". Implemented, not driven by a test. |
| 26 | pass | `trip.spec.ts` "keyboard only": search, list, option, following toggle, stops disclosure, Back with focus on the option. Changing the origin by keyboard is not in the test. |
| 27 | not run | No screen reader on this machine. Accessible names follow section 7 and are asserted for option rows. |
| 28 | not run | No fixture with the 87-character stop name at 320 px. |
| 29 | see 4 | `pnpm check`, `pnpm e2e`, `pnpm perf --check`: section 4. New metrics are measured; baselines not added (section 4). |
| 30 | not run | `audit-ai-design-slop` not run on the new screens; `plan.css` uses only existing tokens and no uppercase labels, pills, gradients or nested cards. |

## 2. Router evaluation (`scripts/eval/plan.ts`, 44 pairs)

| | Before | After |
| --- | --- | --- |
| Direct / one transfer / walk-only / none | 27 / 15 / 1 / 1 | 26 / 15 / 2 / 1 |
| Best walk p10 / p50 / p90 | 124 / 494 / 909 m | 130 / 421 / 906 m |
| Door-to-door p10 / p50 / p90 | 36 / 55 / 88 min | 35 / 47 / 78 min |
| Ride time ratio p10 / p50 / p90 (timetable pace, 1489 stop pairs) | 0.59 / 0.85 / 1.19 | 0.69 / 1.00 / 1.40 |
| Ride time absolute error p50 / p90 | 116 / 328 s | 84 / 261 s |
| Query wall p50 / p95 | 0.7 / 2.0 ms | 1.1 / 2.9 ms |

Details and the rules behind the change: `docs/como-chegar-roteador.md`.

## 3. Bytes (gzip level 9, `pnpm build`)

| Chunk | Before | After |
| --- | --- | --- |
| Entry `index-*.js` | 46,044 | 43,872 |
| `plan-*.js` (lazy, planner UI + router) | n/a | 20,877 |
| `plan-*.css` (lazy) | n/a | 1,625 |
| `places-*.js` (lazy, search) | n/a | 3,942 |
| `data/places.json` | n/a | 70,647 |
| `LineView-*.js` (now lazy) | in entry | 2,532 |
| `StopView-*.js` (now lazy) | in entry | 2,428 |
| `VehicleView-*.js` (now lazy) | in entry | 1,850 |

The entry stayed under 45,000 B only by moving the line, stop and vehicle views out of it; they are preloaded at idle, so opening one costs no visible wait on a warm start.
The planner chunk is over the 18 kB the spec estimated (UI about 13 kB, router about 8.5 kB).

## 4. Gates (each run alone)

| Gate | Result |
| --- | --- |
| `pnpm check` | Typecheck, lint, format pass. Unit tests: `src/engine/perf.test.ts` (views() under 1 ms) failed at 1.004 to 1.08 ms on three parallel runs and passed alone each time; the engine was not touched. |
| `pnpm test` | First run: that test and `src/data/network.test.ts` (decode under 50 ms) failed on timing; rerun alone once: 369 / 369 pass. |
| `pnpm build` | Pass. |
| `pnpm e2e` | 50 / 50 pass. |
| `pnpm perf --check` | **Fails: 14 regressions** (5 rounds, 805 s, machine shared). By design or expected: `build.app_js_gzip_bytes` 44,731 → 76,433 (it sums every lazy app chunk: planner, places, the three views now lazy), `build.css_gzip_bytes` +2,720 (plan.css 1,625 plus CSS not mine), `build.map_js_gzip_bytes` +3,340 (trip layers, direction emphasis, camera), `build.precache_entries` 15 → 16. Not explained yet: `load.unthrottled` interactive +138 ms and vehicles +315 ms, `load.10mbit.vehicles` +191 ms, `load.1_6mbit` shell +33 ms and vehicles +124 ms, `data.cold_nofav` +11,513 B and +3 requests (likely the idle preload of the three lazy views), `runtime.frame_gap_p95_ms` and `runtime.vidro.frame_gap_p95_ms` 33.4 → 50 ms (one dropped frame at p95; other agents were running). Engine accuracy and `engine.views_450_ms` pass; new `data.trip_warm` 79,938 B / 27 requests and `data.trip_follow` 80,818 B / 27 requests. |

Baselines: none updated. The machine was shared with other agents during the runs, so no group was measured idle; the new metrics (`plan_js_gzip_bytes`, `places_js_gzip_bytes`, `places_json_gzip_bytes`, `data.trip_warm`, `data.trip_follow`) are measured but have no baseline row yet. Vidro's group untouched.

e2e changes besides new tests: the search box name ("Buscar linha, ponto, lugar ou carro"); the no-results text; four Início snapshots ("Ir para" section and new placeholder, diff checked); `favorites.spec.ts` picks the first stop row (a place now ranks first for "Barão de Melgaço", as the spec's ranking says); `e2e/vite.config.ts` warms the trip chunk up, because four workers asking a cold Vite 8.4.1 server for its modules at once left `router-build`, `router-rank` and `router-search` unanswered (reproduced: the server itself stopped answering those three URLs; one worker passed 4 / 4, four failed 4 / 4).

## 5. Five real trips (live feed, Saturday about 20:00, from Praça Ipiranga unless noted)

Shots: `docs/design/como-chegar/<estilo>-<tema>-<largura>-<n><a|b>-<lista|detalhe>.png`; trips 1 and 5 in all four style and theme combinations at 390 and 1280, trips 2 to 4 in Padrão claro 390.

1. **Shopping Três Américas**: 055 from Prainha Dom Aquino, "12–74 min"; 525, "11–107 min".
   A rider would find the range too wide to plan with: the timetable band (±12 min, measured) on an 80-minute evening headway makes the upper bound assume the next bus. No live bus of either line was running, so everything is "programado".
2. **UFMT**: 525, "11–106 min". Same width problem; the lower bound is honest only if the bus is early.
3. **Rodoviária** (from Shopping Três Américas): 604, then 007 at the same stop, "20–91 min", "Conexão estimada" shown.
   Searching "rodoviária" finds Rodoviária Coxipó and the bairro first; the main terminal is named "Terminal Rodoviário Engenheiro Cássio Veiga de Sá" in OpenStreetMap. The row reads "do ponto Ponto próx. BR-163" because the MTU stop name starts with "Ponto".
4. **Airport (Várzea Grande)**: "Nenhum ponto de ônibus a até 800 m de Aeroporto Internacional de Cuiabá - Marechal Rondon." with "Aceitar caminhar até 1,5 km". A rider expects a bus to the airport and must take an extra tap; the place point sits in the terminal, far from the avenue stops.
5. **Cross-river, Paróquia Cristo Rei (VG) to Praça Alencastro**: 021, 680 m walk to the stop and 780 m from the alighting stop, "37–78 min". The walks are long for the heat; the destination flag overlaps map labels at some zooms.

## 6. Strings not in the spec (written per `copy.md`; not yet added to it)

- "O trabalho não está definido neste aparelho." (the Casa sentence's pair)
- "Traçar caminho a pé", "Agora não" (walking-route consent buttons)
- "Nenhum ponto ou lugar encontrado para “<q>”. Tente parte do nome."
- "programado, estimado pela distância" (accessible suffix of a planned time after the first stop)
- "Não foi possível abrir o “Como chegar”. Verifique sua conexão." (trip chunk failed to load)
- "Opções" (list name), "Resultados" (chooser list name)
- "Acompanhamento pausado: localização imprecisa." and "Desça no próximo ponto: <nome>" (live-region announcements)

## 7. Deviations

- Plan chunk 20.9 kB against the spec's 18 kB estimate; three detail views made lazy to keep the entry under 45 kB.
- `--map-walk` is defined in `plan.css`, not `tokens.css` (owned by another agent); its contrast on the basemap is not measured.
- The map pick and long-press cards sit in the sheet, not floating over the map.
- A Perto line row may open an option key the list no longer produces, which then shows "opção não disponível".
- Places for a `lugar:` URL now load at boot beside the trip chunk (found by a failing e2e: the name stayed "…" until the whole planner chunk had loaded); search-field focus is still the only trigger without such a URL.
- Screenshot set: the spec's fake-fleet list (10 states × 4 combinations, narrow, desktop) is not complete; the real-trip set in section 5 was produced instead.

## 8. Owner requests during the work

1. **Plain line plate.** The direction stripe under the number is gone everywhere (`.badge.has-dir` and `.badge-big.has-dir` box-shadows removed in `app.css`); the inferred-line plate keeps its dashed outline (a trust signal, not the stripe). `docs/DESIGN.md` and `interface-quality.md` updated. Shots `docs/design/como-chegar/sentido/` (four combinations, 390 and 1280).
2. **Only the selected direction emphasised.** Line view: the other direction's route is a thin neutral line (`--dir-none` at 55 %, no casing, chevrons or offset); its buses are small neutral markers with no label; tapping one switches the line to that direction. One rule, `inOtherDirection()` in `src/state/vehicles.ts` (engine trajeto, never the feed label; unconfirmed directions and circular lines are never "other"), drives the map and the "Em operação" list. The vehicle view applies it from the followed bus's direction. The trip map already draws only ridden slices and the itinerary's trajetos. e2e: "the bus list follows the selected direction".
3. **Bus list staying after a pick.** Not reproduced on this tree: list tap and map tap, phone at each snap and desktop, both styles, Back, and a cold `?veiculo=` load all show only the bus view (plate, direction, position age, facts, "Seguindo no mapa", next stops), the list absent from the accessibility tree and the screen, the bus visible above the half sheet. Possibly a state before the lazy views or the camera fix; the owner's server was not touched to check. e2e guard added: "picking a bus from the list shows only that bus, and Back returns to the list" (list gone, heading focused, Back restores it).
4. **Camera padding (r2 audits).** Reproduced: after a viewport change (resize, address bar, rotation, wide switch) the padding effect kept the map still, so a stop ended off screen (x = -250 at 1280, x = 852 at 390) and a line under the panel. Fix in `src/map/controller.ts`: the map is resized to its container first, and a subject the camera framed (line, stop, trip) that the rider has not moved since is framed again in the new visible area; a followed bus is eased back. Padding is now `mapPadding()` in `src/state/layout.ts`, with a regression test (`layout.test.ts`). After the fix all six cases (line, stop, bus × phone→desktop and desktop→phone) sit inside the visible area. The audits' 14 screenshots were not retaken.

## 9. Open items

- `pnpm perf --check` fails (section 4): load timings, cold-start bytes and two frame-gap metrics need an idle-machine rerun and, for `data.cold_nofav`, a decision on preloading the lazy views at idle (riders pay for about 7 kB they may not use) or loading them on intent (one extra round trip when a view opens on slow data).

- Range width in the evening (section 5): the ±12 min band comes from the feed's `delay` with an undocumented sign; measuring it per line or per hour would narrow it.
- Rodoviária naming in search (an alias table for well-known places) and the "Ponto próx." stop names.
- Airport: a place point at the terminal entrance road, or a per-place walking limit.
- Baselines for the new perf metrics on an idle machine, with a row in `docs/EVIDENCIAS.md`.
- Screen reader pass (27), 320 px long-name fixture (28), `audit-ai-design-slop` (30), the full fake-fleet screenshot set.
- The Vite dev-server stall (section 4) is worked around in the e2e config only; the owner's dev server could hit it with several tabs opening the trip view cold.
- The engine and decode timing tests sit at their limits under parallel load.
