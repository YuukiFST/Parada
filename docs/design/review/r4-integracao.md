# Round 4 integration, phase 1 (2026-12-06)

Scope: the ten phase-1 tracks merged into one tree, open items A to I from the lead's brief, the five gates, the visual pass and the real-feed check.
Nothing was committed or pushed.
No dependency was added to `package.json`.
Nothing was started or stopped on port 5180; my own servers ran on 5191 and on the ports the test and perf harnesses pick.
`src/core` was not edited.

## Gates (last run of each, alone, after a CPU check)

CPU load was 0 to 3 % before each run; the only other load was the owner's idle dev server on 5180.

| Command | Result |
| --- | --- |
| `pnpm check` | Pass: typecheck, lint (244 files), Prettier clean, 44 files, 366 passed, 2 skipped |
| `pnpm test` | Pass: 44 files passed, 1 skipped; 366 passed, 2 skipped |
| `pnpm build` | Pass: precache 33 entries (1,929.07 KiB); entry `index-*.js` 92,050 B raw, 34,208 B gzip (budget 45,000, unchanged) |
| `pnpm e2e` | Pass: 226 passed, 14 skipped, 0 failed, 0 flaky (4.2 min) |
| `pnpm perf --check` | Pass: no regression (5 rounds, 595 s), after the `--update` below |

## Items A to I

### A. Leftovers and ignores

Done.
Removed `e2e/.pw-*.config.ts`, `e2e/specs/zz-*`, `e2e/.dist-*`, `e2e/.results-*`, `scripts/eval/.tmp/` and other scratch.
`.cache/1g` held junctions: the junction links were removed with `rmdir` on the link itself, the `node_modules` targets were left untouched.
The patterns, plus `.wrangler/`, are in `.gitignore`, `.prettierignore` and the ignore list in `eslint.config.js`.
`pnpm format` ran once over the tree; it touched three files, whitespace only.

### B. Test support for the new headers

Done.
`openLine` in `e2e/support/app.ts` and `scripts/align/views.ts` wait for `.map-card .badge` for lines and `.veh-rest` for buses.
`scripts/align/measure.ts` gained rules for the map card, the direction selector, `LineChips` and `StopRow` (scenario 9), and `scripts/align/views.ts` covers the new tabs (Linhas, Pontos with nearby stops, category, place).
The Pontos alignment view now taps "Ver pontos perto de mim" first, because the tab asks for location only on the rider's tap.
Place rows now open the place view: `regression-campo-proprio.spec.ts`, `trip.spec.ts`, `search.spec.ts` and `favorites.spec.ts` follow the new rider path with the same intent.
The `home-panel` snapshots (phone and desktop) were re-recorded twice, each time after looking at the image: first for the new Linhas list, then for the shorter placeholder (the diff showed only the placeholder text).

### C. No back arrow in the phone line card

Done.
On phones the line card has no back arrow; leaving is the system Back, Esc or a tab.
On desktop the card keeps the back control the specification describes.
The shell tests that looked for the card's back arrow on phones were changed to match.
`e2e/specs/line.spec.ts` asserts at three phone sizes that the card has no "Voltar" button and no large title, and that only the direction selector shows at rest.
`e2e/specs/keyboard.spec.ts` still drives the desktop back control.

### D. Sheet rules

Done.
The full snap starts below the map card, so it never covers the card's facts row.
A measured half less than 40 px below the peek takes the next content boundary below instead (`src/state/layout.ts`).
The vehicle view opens at peek, and system Back from the timetable restores the earlier snap.
New in this round: a list opened by URL or as the first visit's tab never starts at peek, where it showed the field and no row.
Linhas starts at half (at full with a shared query such as `?aba=linhas&busca=cpa`), Ajustes and the chooser at full (`startSheetBehavior` in `src/ui/Panel.tsx`).
Linhas at half rather than full keeps the map's location control visible on the first visit; at full the location specs failed.
`regression-dobra-recolhida` passes for every tab and view at every size it lists, including the three reported cuts.
It failed once in one full run under four workers and passed alone twice (see "Flaky tests").

### E. `liveUnavailable` before offline

Done.
Every view that words the offline case checks `liveUnavailable` first (13 call sites in `src/ui/views` and `src/ui/trip`), so a down feed no longer reads "Sem conexão".
`e2e/specs/regression-feed-indisponivel.spec.ts` guards it.

### F. Alerts app-wide

Done.
The lines of stops with active alerts join the interest set (`watchLines`), and the alert check runs app-wide while the app is open and visible.
The copy says what is true: "O aviso funciona com o Parada aberto e visível, em qualquer tela do app", and that the feed pauses in the background.
"Avisar na hora de sair" is now "Me avise".
`e2e/specs/stop.spec.ts` sets an alert at a stop and sees it fire while the rider is on another tab; `e2e/specs/leave.spec.ts` covers the trip leave-time alert.

### G. "60" in Linhas makes no vehicle request

Done.
A Linhas query asks for vehicles only with 3 or more digits that match no line number, and then by `ids` (`fleetQueryId`, `src/state/interest.ts`).
`e2e/specs/scope.spec.ts` asserts that "60" and "centro" make no `/api/vehicles` request and that "1116" asks `?ids=1116`.
The whole-fleet audit is below.

### H. App shell, map, places, chooser, version, planner

Done, except moving `StopFirst.tsx`, which was decided against.
- Linhas renders before the network arrives, so its skeleton shows; Favoritos loads through `withRecents`.
- The map draws the place pin and its stops in the `place` view.
- `places.ts` exports a typed `preload()`; the `unknown` shape check in `Stops.tsx` is gone.
- "Sua localização" as origin with no destination goes back.
- `VITE_APP_VERSION` is `package.json`'s version plus the short git commit (`vite.config.ts`) and shows in Ajustes.
- `nextService.firstDepartureMs` equals the earliest row's departure (`src/ui/trip/planner.ts`).
- `StopFirst.tsx` stays in the planner chunk.
  It imports `planner.ts`, `shared.tsx` and the plan index, which all live in that chunk, so a separate chunk would add a request on its own path for about 3.5 kB gzip of source.

### I. Found during the integration

- `e2e/specs/map.spec.ts`: `mapSettled` passed async predicates to `waitForFunction`, which takes the returned Promise as truthy, so it never waited.
  It now polls through `expect.poll` and `page.evaluate`; this fixed the fit test (23.5 px off centre) and "follow off" (bus null), 20 of 20 passes.
- `e2e/specs/back.spec.ts`: the shell focuses the line heading just after navigation, which swallowed the test's ArrowUp on the grabber; the test now waits for that focus first.
- Alignment: the map card's icon buttons lacked the panel's glyph shift on phones (+2 px), the star had a double end margin (−4 px) and the inline desktop card had a 1 px border; fixed in `src/ui/styles/app.css`.
- The category's sort button wrapped at 320 px; it now reads "Ordenar por distância".
- Placeholders were cut at 320 px; they are shorter and still end in "…" ("Ex.: 604 ou Coxipó…", "Ex.: Alencastro ou UFMT…", "Para onde? Ex.: UFMT…", "Ex.: UFMT ou Shopping…").
- The open view's chunk downloaded after `network.json`; it now starts during the first render, alongside the network (`PanelContent`, `src/ui/App.tsx`).
  A variant in `useEffect` saved one request to the shell but cost 110 ms of interactive at 1.6 Mbit/s, so it was rejected.
- `walk-*.js` (walking legs, about 2.2 kB) was precached for every rider; it is now a trip chunk, fetched on demand and cached at runtime (`vite.config.ts`).
- The perf script said "eight five-minute sessions"; it now says twelve, matching `.perf/README.md`.

### Unit test changed by intent

`src/state/interest.test.ts`: its expected literals gained `watch: []`, the new alert-watch field of the interest set.
The behaviour under test did not change, so no regression test replaces it; the alert watch itself is covered end to end by `stop.spec.ts` and `leave.spec.ts`.
No unit test was added.

## Flaky tests

No test was flaky in the last full run.
Earlier runs, with cause:

| Test | Seen | Cause | Now |
| --- | --- | --- | --- |
| `regression-dobra-recolhida.spec.ts:93` (phone, vehicle view) | Failed once in a full run under four workers; passed alone twice and in the last full run | Probably the peek is measured before the vehicle view's content settles when the CPU is shared, so "Próximo ponto" read as cut at 390 × 844 | Flaky under load; not reproduced alone |
| `back.spec.ts`, "a line opens at peek from any snap" | 1 in 3 | Test race: the shell focuses the line heading after navigation and took the ArrowUp meant for the grabber | Fixed in the test (waits for the heading focus) |
| `map.spec.ts` fit and "follow off" | Deterministic | `mapSettled` never waited (a Promise is truthy to `waitForFunction`) | Fixed in the test; 20 of 20 |
| `location.spec.ts` (4) | Second full run | Real: Linhas opened at full on a cold start and hid the map's location control | Fixed in the app: Linhas starts at half |

## Perf

Before the accept, `pnpm perf --check` on the integrated tree (CPU 2 %, 594 s) had 14 regressions, all in `build`, `load` and `data.cold_nofav`.
`engine.*`, the 14 invariants, the three line-attribution ratchets (`infer_night_*`) and `runtime` were identical or within tolerance, and were not updated.
Accepted with `pnpm perf --update --only build,load,ttu,data` and the dated row "Integração da rodada 4, fase 1" in `docs/EVIDENCIAS.md`.

| Metric | Old | New | Cause | Decision |
| --- | --- | --- | --- | --- |
| `build.entry_js_gzip_bytes` | 44,613 | 34,208 | View code left the entry | Better, locked in |
| `build.app_js_gzip_bytes` | 83,014 | 118,388 | Sum of on-demand chunks: tab, category and place views, alerts | Accepted (none on the first screen except the open view) |
| `build.css_gzip_bytes` | 19,625 | 24,833 | Tabs, map card, line rows | Accepted |
| `build.map_js_gzip_bytes` | 455,160 | 455,855 | Place pin and its stops | Accepted |
| `build.plan_js_gzip_bytes` | 21,489 | 24,070 | Me avise, next service, StopFirst | Accepted |
| `build.places_js_gzip_bytes` / `places_json` | 4,021 / 70,656 | 4,183 / 70,693 | Typed preload, categories | Accepted |
| `build.precache_bytes` / `entries` | 1,878,873 / 12 | 1,975,975 / 33 | View chunks precached so tabs open offline; walk chunk moved out | Accepted |
| `load.requests_to_shell` | 6 | 13 | Open view's chunk fetched alongside `network.json` (the `useEffect` variant: 7 requests, +110 ms interactive at 1.6 Mbit/s) | Accepted |
| `load.1_6mbit.vehicles_ms` | 4,564 | 4,786 | Not attributed beyond the extra parallel requests | Accepted |
| `load.10mbit.vehicles_ms` | 1,383 | 1,523 | As above | Accepted |
| `load.unthrottled.interactive_ms` | 416 | 497 | As above | Accepted |
| `load.unthrottled.vehicles_ms` | 1,094 | 1,346 | As above | Accepted |
| `load.1_6mbit.shell_ms` / `interactive_ms` | 717 / 2,566 | 693 / 2,558 | | Better |
| `data.cold_nofav` | 716,133 B / 19 | 814,273 B / 41 | Scenario changed on purpose: the first visit opens Linhas with each line's span (`schedules.json` 17.5 kB), Geist Mono for planned times (23 kB), view chunks precached (~45 kB) | Accepted |
| `data.line` / `stop` / `saver_line` | 121,700 / 131,255 / 37,387 B | 81,845 / 91,402 / 19,890 B | Subset feed per screen | Better, locked in |
| New: `data.tab_lines`, `tab_stops` | | 1,463 B / 2 each, 0 feed requests | New tab scenarios | Ratcheted |
| New: `data.category`, `data.place` | | 79,091 B / 5, 79,049 B / 5 | New scenarios | Ratcheted |
| New: `data.trip_warm`, `trip_follow` | | 76,976 B / 28, 78,938 B / 29 | First baseline | Ratcheted |
| New: `ttu.first_panel_ms`, `ttu.search_ms` | | 1,083, 2,542 | First baseline | Ratcheted |

The `--update` round of `load` came out slower than the `--check` just before it on the same tree with the CPU at 0 % (unthrottled interactive 497 against 439 ms, vehicles 1,346 against 1,242 ms), so the `load` baseline is looser than the fastest measurement.
It is reported, not hidden: a later `--update --only load` on a quiet run would tighten it.

## Whole-fleet request audit

Count of paths that ask for the whole fleet: 0.
Every `screenInterest` case sets `all: false`.
Only the feed (`src/realtime/index.ts`, driven from `src/state/realtimeDeps.ts`) requests `/api/vehicles`.
`todos=1` exists only on the server side (`src/realtime/subset.ts`, documented in the proxy), and no client path builds it.
The real-feed walk saw only `linhas`, `bbox`, `ids` and `amostra` queries.
While the rider sat on Ajustes with an alert set, the feed asked only `linhas=40728&amostra=2`, the alert's own line.
`scope.spec.ts` asserts no request for "60" and "centro" and `?ids=1116` for a fleet number.
The data ratchet backs this: `data.tab_lines` and `data.tab_stops` are 1,463 B in 2 requests per five minutes, with no vehicle request.

## Against the competitor, per screen

Side-by-side images: `docs/design/r4/final/lado-a-lado-01..12-*.png` (ours on the left, `pontoos-*.png` on the right).
Captures: `docs/design/r4/final/fake-*` and `real-*`, at 360 × 800 and 320 × 568, light and dark.

| Screen | What the competitor still does that we do not | Status |
| --- | --- | --- |
| Opening (Linhas) | Nothing; we add today's service span per line and live counts on favourites | Met |
| Line | Nothing on the "Mín." rows; long names in the map card clamp at 2 lines ("Liceu Cuiaban…") and long headsigns ellipsise at 320 and 360 px ("para Saída Jd.…"); the full name is in the accessible name | Open, owner (spec 3.a) |
| Timetable | Nothing; ours marks times after the first stop as estimates | Met |
| Bus | Nothing; ours says how long ago it passed the last stop and how old the position is | Met |
| Pontos | Nothing | Met |
| Category | Nothing; sorted by distance on request | Met |
| Place | Nothing | Met |
| Stop | The competitor shows arrivals first; ours puts "Como chegar aqui" and "Me avise" above them as the specification asks, so at half only the first arrival shows | Owner decision |
| Como chegar | Nothing; row 14 takes 2 taps against their 3 | Met |
| Route options | Nothing; ours gives ranges and marks estimated walks | Met |
| Favoritos | Nothing | Met |
| Ajustes | Nothing; "Instalar" (row 33) and "Informar um problema" (row 34) are there | Met |

"Mín." rows of `docs/design/r4/LACUNAS-PONTOOS.md` met or bettered: 1 to 6, 9 to 20, 22, 23 (covered by the night-trip e2e), 25 to 27, 29, 31, 33 to 36.
The remaining gaps are the two truncations in the line card and the stop view's order, both set by the specification and left to the owner.

## Real feed

My own dev server on 5191 against the real feed, about 04:40 local time on a Sunday, so almost no bus was in service.
No app console error and no page error.
- Lines 604, 308 and 501: "nenhum ônibus em operação", with "Sem mais partidas hoje. A primeira de amanhã… às 05:00", the length in km and "~75 min de viagem".
  Live and probable counts could not be seen split, because no bus ran on those lines at that hour; the split is covered by the fake fleet and e2e.
- Stop: grouped arrivals, "previsão aproximada", the "Agora / +1 h / +2 h / +3 h / Escolher hora" chips and "a cada ~35 min pela tabela".
- Bus 1138 (line 301): "Passou por R. 23, 194, 40 m atrás · posição há 58 s", with an approximate prediction.
- Alert: "Aviso ativado: 301 para Jd Vitoria, 5 minutos antes…"; on Ajustes the feed polled only that line.
  It did not fire during the walk (the bus was 31 min away); e2e covers firing.
- Category Saúde sorted by distance; place Santa Casa with nearby stops and line chips.
- Trip 1: walk only, "5–8 min · chegada entre 05:20 e 05:22".
- Trip 2 to UFMT: "11–29 min", "Saia em 6 min para pegar o 103 · previsão aproximada, pode variar · Me avise", walk marked "caminho estimado".
- Ajustes: 10 options and 4 switches toggled without error; with "Economia de dados" on, the feed polled once a minute.
- Console warnings, all from third parties or harmless: the OpenFreeMap style's `highway-shield` and `road_shield` filters and a missing "wood-pattern" image on theme change; "Map cannot fit within canvas" when a fit runs while the sheet is at full (place and trip views); one aborted tile request.

Checked and not a problem: `innerText` joins such as "05:35– a 22:23" and "atrásposição" come from `aria-hidden`, screen-reader-only text or a CSS `::before`, and riders see the separators.

## Open, and what needs the owner

- Owner: the map card title clamps at 2 lines and direction headsigns ellipsise at 320 and 360 px (spec 3.a choices).
- Owner: the stop view puts "Como chegar aqui" and "Me avise" above the arrivals, per the specification; the competitor shows arrivals first.
- Owner: spec 3.a's "Ver pontos e ônibus" text button is absent; the grabber does the job.
- P3: at 320 px a route can pass under the map-control stack (the right padding is 0), and the route pin can cover the "Cuiabá" map label.
- The `fake-linhas*`, `fake-ir*` and `fake-pontos*` captures predate the last change to the starting snap (Linhas now opens at half on a cold start); the e2e snapshots are current, the captures were not re-taken.
- Cleanup: `SearchResults` in `src/ui/views/shared/Search.tsx` is unused.
- Not verified: an alert firing on the real feed, and the live/probable split on real lines (no bus in service at the hour of the walk); a real Cloudflare deploy.
