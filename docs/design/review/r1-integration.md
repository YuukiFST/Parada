# Round 1 integration

Integration of the MAP, SHELL and SYSTEM reports and the precision phase, 2026-12-05.
One agent owned the whole tree; nothing else was editing.
Evidence: `docs/design/r1/after/` (84 screens), `docs/design/r1/after/states/` (display states, end of service, vehicle search, font swap), `docs/design/r1/after/real-check/` (real feed).

## Step 1: "For another owner" diffs and follow-ups

| Item | Done | Where |
| --- | --- | --- |
| `vehicleSentido` from the engine's trajeto, one function | `src/map/layers.ts` re-exports `displayStateOf`, `vehicleSentido` and `vehicleTrajetoId as trajetoOf` from `src/state/vehicles.ts`; its own copies are gone | `layers.ts`, tests in `layers.test.ts` |
| `selectedLineId` null after a cold `?veiculo=` | `clock.value` read before `engine?.view(...)`, so the computed subscribes before the engine exists | `src/state/app.ts` |
| Rows and tabs as links | New `RouteLink` in `src/ui/common.tsx` (`href` from `hrefFor`, Ctrl/Cmd/Shift/Alt/middle click pass through); every navigation row, the stop chips, "Ver linha", "Ver todos os favoritos" and `LineRow` use it. The direction cards stay `button aria-pressed` (toggles). CSS: `a.btn`, `a.link-btn` | `common.tsx`, `views/*.tsx`, `app.css` |
| Font preload | `<link rel="preload" href="./fonts/Geist-Latin.woff2" as="font" crossorigin>`; built CSS resolves to `../fonts/Geist-Latin.woff2`, the same URL, base-path safe | `index.html` |
| `--map-selected` | already present in `tokens.css` (all three theme blocks); `palette.ts` reads it | none needed |
| Attribution control | already restyled by SHELL (`.maplibregl-ctrl-attrib*`) | none needed |
| Theme icon cross-fade | both icons rendered in `.swap` spans; opacity, blur and scale over 300 ms, 0 ms under reduced motion | `App.tsx`, `app.css` |
| Vehicle search result | `SearchView` passes the tracked fleet to `search()` and renders the typed `vehicle` kind as a link row; reads `trackedCount` so a cold `?busca=10107` finds the bus once the fleet arrives (it did not before the fix: "Nenhuma … encontrado"). Same subscription added to the live-region count in `App.tsx`. Label and prompts now say "linha, ponto ou carro" | `Home.tsx`, `App.tsx`, `e2e/support/app.ts` |
| Map padding ignores safe areas (SHELL → MAP) | `SHEET_TOP_GAP + safeTop`, `bottom + navSpacePx` | `src/map/controller.ts` |
| `data-view-heading`, no `role` on `Empty`/`Loading` | applied | `common.tsx` |
| Workbox precaches `woff2`; `/fonts/*` immutable | applied | `vite.config.ts`, `public/_headers` |
| `--text-label`, `--leading-body` aliases | removed (no reader left) | `tokens.css` |

## Step 2: fonts

- Tool: `pyftsubset` from fontTools, run once through `uvx --from "fonttools[woff]"`; nothing added to `package.json`.
- Range: U+0000–00FF, U+0131, U+0152–0153, U+02BB–02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000–206F, U+20AC, U+2122, U+2190–2193, U+21C4, U+2212, U+2215, U+2248, U+FEFF, U+FFFD; default layout features plus `tnum`, `case`, `zero`.
  Checked on the output: `wght` axis 100–900 kept; every pt-BR letter (áàâãéêíóôõúüç and capitals, º ª) present; `⇄` (U+21C4) is absent in Geist itself and falls back to the system face, as before.
- Bytes: Sans 69 488 → **28 240 B** (`public/fonts/Geist-Latin.woff2`), Mono 71 212 → **22 248 B** (`public/fonts/GeistMono-Latin.woff2`). New names because `/fonts/*` is now served `immutable`. `OFL.txt` kept.
- Only Sans preloaded; both precached (`precache_entries` 12 → 14).
- Layout shift on swap (`docs/design/r1/after/states/font-swap-cls.mjs`, woff2 held 6 s, face status `loading` → `loaded`): CLS 0.0000 at 390x844 and 1280x800; no element moved vertically; only the shrink-wrapped "Ver pontos perto de mim" button narrows 10 px.

## Step 3: map labels

`vehiclesFC` (`src/map/layers.ts`): with a line selected `n` is empty for every bus except the selected one; the selected bus is always "Carro N" (`must: 2`); on the home map the line number ("~" when inferred) competes from zoom 12.5 and "Carro N" for unlined buses from 14, unchanged.
The competing label layer in `controller.ts` no longer has the "selected line at every zoom" branch.
Tests updated in `layers.test.ts` and `vehicles.test.ts`.
Seen on screen: `fake-*-3-line.png` and `real-check/real-phone-light-line*.png` have no labels; `real-desktop-light-4-vehicle.png` labels only "Carro 2081".

## Step 4: uncertainty in the fake feed

`src/dev/fakes.ts`: by index modulo 20, slot 3 `uncertain` (held at the reported point, no arrivals), 5 `off-route` (240 m to the right of its trajeto, `offsetM` 240), 7 `unassigned` (no line, trajeto or direction in the fix), 11 direction mislabelled by the feed and corrected by the engine (`inferredTrajetoId` = true trajeto), 9 and 19 quiet for 4 min (`stale`). Index 0 ("Carro 10100", used by e2e) stays plain. Fake `STALE_SEC` 90 → 180, matching the real engine.

Checked on screen (`states/states-shots.mjs`, both themes, 390x844, `states/*.png`; stale pass waited 190 s, `states/stale-run.txt`):

| State | What a rider reads | Fixed here |
| --- | --- | --- |
| uncertain | map: ink token, no direction; row "posição em confirmação · atualizada agora"; vehicle: the confirmation note | Row read "posição em confirmação · posição agora" → "atualizada". Vehicle view listed 7 upcoming stops "sem previsão" in one direction, a direction claim the engine had not made → now "Os próximos pontos aparecem quando o sentido for confirmado." |
| off-route | map: bus at its reported position with a dashed ring; row "a 240 m do trajeto cadastrado · atualizada agora"; vehicle: "A posição informada está a 240 m do trajeto cadastrado…" | The bus was drawn orange and the vehicle view said "Volta": the feed's unchecked label. Now ink and no direction unless the engine inferred the trajeto (`layers.ts`, `VehicleView.tsx`) |
| unassigned | grey; "Sem linha informada"; "A MTU não informou a linha…" | Real feed showed buses with a line but no trajeto listed under that line as "sem linha informada" → now "sentido não informado" (`positionNote`, test in `src/ui/positionNote.test.ts`) |
| corrected | "Sentido corrigido pelo movimento do ônibus.", counted in the engine's direction | none |
| stale | hollow marker; "Sem sinal há 3 min: o mapa mostra onde este ônibus estava e não o move mais."; ETAs "previsão incerta (posição antiga)" | Vehicle view still showed "Velocidade 28 km/h" from 3 min ago → "desconhecida" while stale |
| stale feed | chip "Dados atrasados", notice (SHELL wording, unchanged) | not re-shot in this pass |
| end of service | real stop 204396357 at 23:50, feed stubbed empty: "Nenhum ônibus a caminho deste ponto agora. Fim dos horários programados por hoje. O primeiro de amanhã é da linha 024, às 05:00 (estimado pela tabela)." (`states/real-phone-*-stop-end-of-service.png`) | none |
| vehicle search | "Carro 10107" row, bus icon, link (`states/fake-phone-*-vehicle-search.png`) | cold-load miss (step 1) |

Console errors in these runs: none.

## Step 5: gates

Last run of each, alone, machine idle:

| Gate | Command | Result |
| --- | --- | --- |
| check | `pnpm check` | pass: typecheck 95 + 28 files, lint 138 files, format clean, 233/233 tests. One earlier run had 228/229 (`src/engine/perf.test.ts` views() timing on a cold first run); the next four runs passed |
| test | `pnpm test` | 233/233 |
| build | `pnpm build` | pass; entry `index-B5b4ORQa.js` 44.13 kB gzip by Vite (43 639 B at gzip -9, the ratchet's measure); 14 precache entries |
| e2e | `pnpm e2e` | 28/28 |
| perf | `pnpm perf --check` | 0 regressions (5 rounds, 194 s) |

e2e changes: row and result selectors `button` → `link` (back, favorites, line, offline, search, `support/app.ts`); search box name "Buscar linha, ponto ou carro"; no-results text; both `theme-color` tags checked; theme background read from `.panel` (the `main` landmark is transparent); offline spec reads "Ao vivo" from the status chip (the single live region speaks the result count on the search route); `back.spec` matches the no-break space in "Carro N"; `search-101.png` now shoots the line row, since fake fleet numbers 101xx follow it in the list.
Snapshots updated after looking at each: `home-panel.png`, `home-panel-dark.png` (Geist, new hint and placeholder, "guardá-lo" unbroken), `search-101.png` (the row).
Format ignore: `test-results/` added to `.prettierignore`.

### Perf before and after (`pnpm perf --check` against the old baseline: 20 regressions)

| Metric | Before | After | Decision |
| --- | --- | --- | --- |
| entry JS gzip | 35 411 | 43 639 | accept: under 45 000. Shell (sheet spring, router focus and URL state, status region), views (links, vehicle search, `Intl`), engine direction checks; sprite drawing is tree-shaken out of the entry |
| CSS gzip | 13 057 | 16 319 | accept: Geist roles, `@font-face`, theme swap |
| map chunk gzip | 446 364 | 447 714 | accept: states, labels, sprites |
| precache | 1 793 982 B, 12 | 1 893 640 B, 14 | accept: the two fonts (50 488 B) plus code |
| requests to shell | 5 | 6 | accept: Geist Sans |
| shell / interactive / vehicles, ms, 1.6 Mbit/s | 654 / 2324 / 4172 | 882 / 2588 / 4608 | accept, see preload A/B |
| same, 10 Mbit/s | 268 / 603 / 1196 | 323 / 693 / 1421 | accept |
| same, unthrottled | 184 / 336 / 976 | 219 / 365 / 1146 | accept |
| heap load / journey MB | 6.3 / 8.36 | 7.31 / 9.47 | accept: fixed load cost (journey − load 2.06 → 2.16), not a leak; not attributed |
| runtime long tasks, frame gap p95 | 0, 33.3 ms | 0, 33.4 ms | ok |
| engine position p90 (real) | 203 m | 200 m | better |
| engine ETA p90 2/5/10 min | 86 / 163 / 237 s | 85 / 158 / 235 s | better |
| engine sim position p90 | 127 m | 134 m | accept (precision phase); for the engine owner |
| `views_450_ms` | 0.22 | 0.34 | accept (precision phase) |

Preload A/B (`pnpm perf --only load`, 5 rounds, preload removed then restored): at 1.6 Mbit/s shell 710 ms without against 877 with, interactive 2550 against 2585, vehicles 4593 against 4593. The preload buys a first paint already in Geist for about 170 ms of shell on slow data. Kept because the brief asks for it; AGENTS.md ranks phone performance above UI quality, so this is a decision for the lead.
Accepted with `pnpm perf --update` (5 rounds) and a dated row in `docs/EVIDENCIAS.md`; a final `--update --only build` took +36 B gzip from the last three text fixes.

## Step 6: precision invariants in the ratchet

`.perf/metrics.mjs` lists `INVARIANT_RECORDINGS` (`a` = `vehicles-2026-12-05.ndjson`, `b` = `vehicles-2026-12-05-b.ndjson`) and seven `INVARIANTS`; `.perf/measure/engine.mjs` reads them from `replay.ts --json` (the main recording's report is reused, the other is replayed), percent for shares, and a missing field throws. All lower-is-better, tolerance 0 (the replay is deterministic: two runs gave identical `invariants`). Documented in `.perf/README.md`.

| Metric | a | b |
| --- | --- | --- |
| `reverse_steps` | 2 | 0 |
| `heading_matched_share90_pct` | 2.89 | 2.95 |
| `wrong_direction_share_pct` | 0.40 | 0.42 |
| `wrong_direction_switch_p90_s` | 18.92 | 19 |
| `held_while_wrong` | 13 | 9 |
| `off_route_share_pct` | 0.39 | 0.53 |
| `far_share_pct` | 2.00 | 2.55 |

Proof that a regression fails: with the baseline of `inv_a.held_while_wrong` lowered from 13 to 12, `pnpm perf --check --only engine --rounds 1` printed REGRESSION and exited 1; the baseline was restored byte for byte.

## Step 7: real feed (`http://localhost:5180/`, no `fake`)

`real-check/real-check.mjs`, output `real-check/real-check.txt`, screens `real-check/*.png`.
Feed 280 buses; the busiest routes had 4 each: 309 (40733), 517 (40754), 711 (40772). Each opened, direction switched, a stop (Av. Getulio Vargas, 12) and a bus (Carro 4116, line 109) opened.
Display states from the app's own engine: home 279 tracked = on-route 77, unassigned 131, stale 60, off-route 10, uncertain 1; at the end on-route 77, unassigned 121, stale 70, off-route 10, uncertain 1. Direction corrections at that moment: 0. Buses drawn on-route without a match: 0.
Console errors: none.
Read as wrong route or direction: the line lists showed "sem linha informada" for buses the feed had put on that line (fixed, step 4). Off-route buses on 309 sit far from the drawn route with a ring and "fora do trajeto cadastrado", in ink, which reads as "not on this route now" rather than "wrong direction". Nothing else seen.
The dev server restarted when `vite.config.ts` changed and then listened on `[::1]:5180` only, so `127.0.0.1:5180` refused; every later run used `http://localhost:5180`. No server was started or stopped.

## Step 8: docs

- `docs/DESIGN.md`: font files and bytes, other-direction line values, `name:pt`, home-map ink rule, the label ruling, off-route ink rule, marker sizes.
- `.agents/skills/product-design/references/geist-foundations.md`: Geist adopted; roles, radii, the typeface section rewritten with the files, subsetting, loading and budget. `conflicts.md`: `conflict/geist-typeface` with the subset bytes. `pnpm skills:sync` (2 files) then `pnpm skills:check`: pass, 120 files.
- `README.md` "Limitações conhecidas": source delay with the measured far-outlier shares (2.0 % and 2.5 %, over 90 % from feed delay) and a new "Sentido errado na fonte" item (about 1.2 % of bus-seconds, 1.1 % and 1.3 % per recording; corrected within about 19 s at p90).
- `.perf/README.md`, `docs/EVIDENCIAS.md` as above.

## Step 9: screens

`docs/design/r1/after/{real,fake}-{phone,narrow,desktop}-{light,dark}-{1-home,…,7-offline}.png`, 84 files, `node scripts/design-shots.mjs docs/design/r1/after` with `BAU_URL=http://localhost:5180`, after every fix. `narrow` is 320x640. Fake line screens use the default fleet of 40 (8 buses on line 101), where the route shows between buses. `scripts/design-shots.mjs` now finds bus and stop rows as links.

## Open items

- Preload of Geist Sans: about 170 ms of first paint at 1.6 Mbit/s for no layout gain (CLS is 0 without it). Lead's decision.
- Heap +1 MB at load in the fake runtime, not attributed (not the sprites by arithmetic, not a leak).
- `held_while_wrong` is 13 and 9, where `invariants.ts` says it must be 0; now ratcheted, not fixed (engine owner).
- Engine simulator position p90 127 → 134 m and `views()` 0.22 → 0.34 ms from the precision phase; accepted, for the engine owner.
- Vehicle search lists fleet numbers by prefix after lines and stops; with 4-digit real fleet numbers a 3-digit line query also lists up to 14 buses after the line. Intended by SHELL; worth a look with riders.
- Stale-feed notice not re-shot in this pass; real-touch, screen reader and forced-colours checks from the three reports are still not done.
- `loadSchedules failed` lines in the e2e dev server log are from the e2e environment, present before this pass; not investigated.
