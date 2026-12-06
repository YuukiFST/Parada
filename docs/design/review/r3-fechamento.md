# Round 3 close-out (2026-12-05)

Scope: steps 1 to 9 of the round-3 close-out brief, plus steps 10 (rename Baú to Parada) and 11 (safe to publish).
Nothing was committed; the tree is not a git repository.
No dependency was added to `package.json`.
Nothing was started or stopped on port 5180.

## Gates (last run of each, alone, in this order, on the renamed tree)

| Command            | Result   |
| ------------------ | -------- |
| `pnpm check`       | Pass: 369 passed, 2 skipped (typecheck, lint, format, unit tests) |
| `pnpm test`        | Pass: 43 files, 369 passed, 2 skipped |
| `pnpm build`       | Pass: precache 12 entries, 1,834.24 KiB |
| `pnpm e2e`         | Pass: 119 passed, 1 skipped (3.8 min) |
| `pnpm perf --check` | Fail: 8 timing regressions, all from CPU contention (see "Last perf run"). Build, data, engine accuracy and the 14 invariants all pass |

## Step 1: entry JS at or under 45,000 B gzip

The budget was not raised.
Entry before: 46,723 B gzip-9.
Entry after: 44,613 B gzip-9 (the ratchet's `build.entry_gzip`).

What moved out of the entry, measured per module in the entry chunk:

| Module                           | Before (B) | After (B)        |
| -------------------------------- | ---------- | ---------------- |
| `src/state/location.ts`          | 1,243      | 597              |
| `src/ui/location/LocationCard`   | 854        | lazy             |
| `src/ui/location/copy.ts`        | 1,098      | lazy (renamed `locationCopy.ts`) |
| `src/state/locationPick.ts`      | 511        | lazy             |
| `src/ui/location/lazy.tsx` (new) | none       | 269              |
| `src/ui/location/distance.ts` (new) | none    | 150              |

How:

- `src/state/location.ts` keeps only the signals, `GOOD_M`, `APPROX_M`, `inArea()` and thin wrappers. The geolocation watch, timers and fix judging moved to the new lazy `src/state/locationWatch.ts`.
- `src/ui/location/lazy.tsx` renders `LocationCardSlot` and `LocationNoteSlot`. They render nothing until the rider asks for a location or one exists, and then load `LocationCard` on demand.
- `src/map/controller.ts` loads `mapLocation` dynamically, only when there is a location to show or ask for.
- `TripView` goes through the same slot. A static import from TripView had made rolldown emit a separate `rolldown-runtime` chunk that the entry imported.
- The entry CSS went from 7.52 kB to 6.90 kB, because `location.css` now travels with `mapLocation`.
- The location chunks, `Diag` and the PNG install icons are kept out of the service-worker precache. A runtime CacheFirst route (`parada-location`) serves the location chunks. Without this, cold visits regressed `data.cold_nofav` by 23 kB and 8 requests.

## Step 2: location adoption in "Como chegar"

The diffs are applied to `src/ui/trip`, and `TripView` uses the lazy `LocationNoteSlot`.
New e2e regression: `e2e/specs/regression-viagem-localizacao-aproximada.spec.ts`.
It scripts a ±600 m fix and opens a trip to a place.
It checks five things:
- the origin reads "Sua localização" with "Localização aproximada, ±600 m.";
- "Ajustar no mapa", then "Usar este local", gives "Local escolhido por você.";
- the origin's accessible name becomes "Partida: Local escolhido por você. Alterar partida.";
- no position is ever written to the URL;
- it passes in `pnpm e2e`.

## Step 3: domain root and subpath

- `index.html` icons use `/icons/...`, so Vite rewrites them for any `base`.
- Fonts, data, the map style and the service worker already resolve from `import.meta.env.BASE_URL`.
- A third e2e web server builds with `BASE_PATH=/sub/` into `e2e/.dist-sub` and previews on port 4182.
- `e2e/specs/subpath.spec.ts` checks four things:
  - fonts load from `/sub/fonts/`;
  - line search works, which proves the data loads;
  - the service-worker scope is `/sub/`;
  - a deep link survives a reload.
  It also checks that no request leaves `/sub/` and that none answers 4xx or 5xx.
- The Cloudflare Pages deploy uses the domain root, so no `BASE_PATH` is set there.

## Step 4: engine timing test

Measured on an idle machine, 30 runs of `views()` alone: min 0.322 ms, p50 0.336 ms, p90 0.348 ms, max 0.351 ms.
The baseline is 0.34 ms, so the code did not regress.
Inside the parallel `pnpm check`, 10 runs measured 0.849 to 0.931 ms, close to the 1 ms limit.
The network decode test behaved the same way: 16 to 20.5 ms alone, and 32.5 to 50.1 ms in parallel, with one failure at 50.07 ms.
Verdict: the failures were flaky, caused by CPU contention in the parallel gate.
Fix:
- Both wall-clock assertions run only when `PARADA_TIMING=1`: `src/engine/perf.test.ts` and the timing case in `src/data/network.test.ts`.
- `.perf/measure/engine.mjs` sets that variable and runs the tests alone, as part of `pnpm perf`.
- So the timing is still gated, but only where the machine is quiet.

## Step 5: perf ratchet

The first idle run on the pre-rename tree found 8 regressions.
The precache fix in step 1 removed all of them except 4 in the build group.
A second run on the renamed tree, idle (2 to 4% CPU), reproduced only those 4.
Only `--update --only build` was applied, with a dated row in `docs/EVIDENCIAS.md`.
Load, runtime, engine, the 14 invariants and data passed with no update.

| Metric                   | Old baseline | New value | Cause | Decision |
| ------------------------ | ------------ | --------- | ----- | -------- |
| `build.entry_gzip`       | 44,011       | 44,613    | Trip-planner hooks and location slots in the entry; still under the 45,000 budget | Accepted |
| `build.app_js`           | 44,731       | 83,014    | The planner (`plan` 21,489, `places` 4,021) and the lazy location chunks are new app code, all lazy | Accepted |
| `build.map`              | 447,709      | 455,160   | Map route and walk layers for "Como chegar" | Accepted |
| `build.css`              | 17,551       | 19,625    | Trip and location styles, both lazy | Accepted |
| `build.precache`         | 1,903,483    | 1,878,873 | Lazy chunks and install icons left out of precache | Improved |
| `build.precache_entries` | 15           | 12        | Same | Improved |
| `build.plan`, `build.places`, `build.places_json` | none | 21,489 / 4,021 / 70,656 | New metrics | Baselined |
| `load.interactive`       | baseline     | +35 ms (run 1), +14 ms (run 2), tolerance 15 | Machine contention (see below) | Passed, no update |
| `runtime.vehicles`       | baseline     | +77 ms / +26 ms, tolerance ±154 | Same | Passed, no update |
| `runtime.frame_gap`      | 33.4         | 33.4      | none | Passed |

The planner round's unexplained +138 ms interactive, +315 ms vehicles and the frame-gap numbers do not reproduce on an idle machine.
CPU profile from navigation to the interactive mark, 4× CPU throttle, 5 runs:
- the top self-time functions are `projectStops` (57 ms), `decodeNetwork` (18 ms) and `haversineM` (12 ms);
- no planner or location code appears near the top.
Cause: the earlier numbers were measured while other work loaded the machine.
`data.trip_warm` and `data.trip_follow` still have no baseline.

## Step 6: gates

See the table at the top.
Each command ran alone, in order, after steps 10 and 11.

### Last perf run: why it failed

The machine was not idle during the final `pnpm perf --check` (23:35 to 23:45).
The owner's Vite dev server on port 5180 (`node ... vite.js --port 5180`) used 164 to 172% of one core without pause. I sampled it six times over a minute after the run. Total CPU was 15 to 26% with nothing of mine running, and two browser connections were open to the server.
The brief forbids starting or stopping anything on that port, so I neither restarted nor stopped it.

Every one of the 8 regressions is a wall-clock timing. Every byte, request and accuracy metric passed:

| Metric | Baseline | This run | Tolerance |
| ---- | ---- | ---- | ---- |
| `load.unthrottled.shell_ms` | 185 | 240 | ±28 |
| `load.unthrottled.interactive_ms` | 416 | 556 | ±15 |
| `load.unthrottled.vehicles_ms` | 1,094 | 1,446 | ±154 |
| `load.10mbit.vehicles_ms` | 1,383 | 1,654 | ±60 |
| `load.1_6mbit.shell_ms` | 717 | 753 | ±10 |
| `load.1_6mbit.vehicles_ms` | 4,564 | 4,684 | ±106 |
| `runtime.frame_gap_p95_ms` | 33.4 | 50 | ±4 |
| `engine.views_450_ms` | 0.34 | 0.48 | ±0.05 |

`engine.views_450_ms` is the deciding piece of evidence.
It is pure CPU work on code that has not changed since the idle run of step 5, which measured a p50 of 0.336 ms.
Its +41% slowdown matches the +30% on `interactive` and `vehicles`. It also has the same shape as the planner round's unexplained +138 ms and +315 ms.
I made no `--update` for these metrics.
The engine group must pass without an update, and accepting load or runtime numbers measured under contention would lock in noise.
The previous `pnpm perf --check` run, at 2 to 4% CPU, passed load, runtime, engine and data.
To close this gate, rerun `pnpm perf --check` with the 5180 dev server stopped or quiet.

## Step 7: real feed on localhost:5180

Walked at about 23:30 on a Saturday with a headless Chromium script (390×844, pt-BR, America/Cuiaba). The script is kept in the git-ignored `.perf/runs/`.
The upstream feed had 255 vehicles, and every one had `routeId: null`.
No bus had a line, so the following could not be exercised: direction emphasis with live buses, and tapping two nearby buses of opposite directions. They need a daytime walk.

| Screenshot (`docs/design/r3/real/`) | What it shows |
| ---- | ---- |
| `01-inicio` | Início with no favourites: the map shows no fleet, as the data rules require |
| `02/03-linha-605`, `711`, `024` | Each line, then the other direction through the "Sentido" group (the URL gains `sentido=`). All say "nenhum ônibus em operação" and fall back to the timetable |
| `04-ponto` | Stop 204353837: "Nenhum ônibus a caminho", 605 Volta programado 00:03 |
| `05` to `07b` | Trip 1, Praça Ipiranga to Pantanal Shopping: line 302, 8 min a pé, chegada ~00:13, "programado", walk "caminho estimado" |
| `08`, `08b` | Trip 2, Terminal Rodoviário to UFMT: "Fim dos horários de hoje", tomorrow's options 503 › 103 and 206B › 525 |
| `09`, `10` | Location control: permission denied in headless, so the Chrome/app instructions show. Then "Ajustar no mapa" and "Usar este local" give "Local escolhido por você." with nearby stops (40 m, 60 m) |

Console errors: 0. Page errors: 0.

Findings:

1. Trip 2 shows a trip duration of "457–463 min" and "350–487 min".
   The range counts the overnight wait until tomorrow's first departure, so it reads as a 7-hour bus ride.
   The range rule holds, but the number misleads.
   It needs a planner decision: show the departure time instead of a duration when the first leg is tomorrow. Open, for the owner and planner.
2. Line 711's timetable lists "R. Jandaia Pedra, 90" twice (23:50 and 23:51). This comes from the source data, not a rendering bug.
3. Line 605 Ida says "Sem mais partidas hoje", while stop 204353837 shows 605 Volta at 23:28. These are different directions, so they are consistent.
4. With every vehicle unassigned, the trip detail says "Parte da frota circula sem linha informada, então o horário programado é a referência." The precision invariants hold: no inferred line is shown as `Eta`.

## Step 8: vidro screenshots, P3 items, README

- Deleted the 20 generated `docs/design/como-chegar/**/vidro-*.png` files.
- Kept `docs/design/review/vidro-implementation.md` and `r2-slop-vidro.md`, because they are reports, not generated evidence.
- P3 fixes:
  1. `ViewHeader` gets a `back` prop. Início's Favoritos and Perto no longer show a back arrow.
  2. On a stop's rows, the fleet count and the confidence bars sit in one `.meta-group`, so they wrap together.
  3. A terminal whose name lacks "Estação" or "Terminal" takes its "Estação …" alternate name. `places.json` was regenerated, renaming 5 stations, among them Estação Shopping Pantanal. Regression case: in `src/ui/trip/regression-search-rank.test.ts`, the query "shopping pantanal" ranks the mall first and the station in the top 3.
- `README.md` is rewritten for the current app, one sentence per line. It covers:
  - one style;
  - data economy;
  - "Como chegar";
  - location;
  - commands;
  - a step-by-step Cloudflare Pages deploy on a free account.

## Step 9: Cloudflare readiness (no deploy)

- `pnpm build` writes `dist/`, and `functions/api/vehicles.ts` sits at the repository root, where Pages looks for it.
- Pages treats every file under `functions/` as a route. So the Function's unit test moved to `src/realtime/pagesFunction.test.ts`, and `functions/` now holds only the route.
- Cloudflare turns a strong ETag into a weak `W/"…"` when it compresses. The proxy compared `If-None-Match` strictly, so behind Cloudflare it would never answer 304.
  - Fixed with `matchesEtag()` in `src/realtime/proxy.ts`, which accepts weak tags, `*` and lists.
  - Regression test: `src/realtime/regression-etag-fraco.test.ts`.
- Local run of the Function's handler against the real feed:
  - full fleet: 200, 31,943 B, 261 vehicles, `X-Cache: miss`, about 1 s;
  - subset `linhas=40761`: 60 B, `hit`, 0.75 ms;
  - both strong and weak `If-None-Match` got a 304.
- Wrangler is not installed. `npx` offered to download 4.171.0, and I declined, as the brief asked.
- README "Publicar no Cloudflare Pages (conta gratuita)":
  - Git integration with repository `YuukiFST/Parada` and project `parada`;
  - build `pnpm build`, output `dist`, root directory empty;
  - `NODE_VERSION=24` and `PNPM_VERSION=12.10.1`, because Pages defaults to Node 22 and does not read pnpm from the lockfile;
  - drag-and-drop upload does not compile `functions/`;
  - free limits: 100,000 Function requests per day and 10 ms CPU per request.
- The README's "O que conferir na primeira publicação real" lists what to check on the first deploy:
  - `X-Cache` hit and miss;
  - weak ETag and 304;
  - `Content-Encoding`;
  - service-worker scope;
  - geolocation over HTTPS;
  - Function CPU time.

## Step 10: rename Baú to Parada

Case-insensitive `ba[uú]` count: 868 occurrences in 149 files before, 270 in 32 files after.
The name changed in:

- **App identity:** title, meta, manifest (`Parada — ônibus ao vivo em Cuiabá e Várzea Grande`, short name `Parada`), `APP_NAME` and UI strings.
- **Project files:** `package.json` name `parada`, `AGENTS.md`, `README.md`, current docs and `abrir.cmd`.
- **Skills:** project texts in `.agents/skills`. The 13 `BAU-ADAPTER.md` files were renamed to `PARADA-ADAPTER.md` and their references updated. `pnpm skills:sync` and `pnpm skills:check` pass (162 files).

Keys that changed (no migration, as agreed):

- localStorage: `parada:favoritos`, `parada:modelo`, `parada:economia`, `parada:tema`, `parada:lugares`, `parada:destinos`, `parada:rota-a-pe`.
- Service-worker caches: `parada-trip`, `parada-data`, `parada-fonts`, `parada-map-style`, `parada-map-tiles`, `parada-location`.
- Perf marks `parada:shell-visible`, `parada:panel-interactive`, `parada:vehicles-drawn`; history-state marker `parada: 1`; map layer and source ids `parada-*`.
- Env vars `PARADA_*` and `VITE_PARADA_FAKES`; cookie `parada_perf`; `parada-cache.internal`; user agents `parada-*-builder` and `parada-walk-eval`.

Left on purpose:

- History: `docs/design/review/`, `docs/design/arquivo/`, `docs/design/r1/` and `r2/`, `docs/vercel/primeira-auditoria.md`, `evals/*/saida.md`.
- Data: in `public/data/`, `fixtures/` and `e2e/fixtures/`, Baú is a real neighbourhood, and "Embaúba" or "Embaúva" are street names.
- `pnpm-lock.yaml`: a hash that happens to contain the letters.
- The retired keys `bau:estilo` and `bau:vidro-blur` in `src/ui/theme.ts`, and the frozen regression spec that removes them. Old installs still carry those keys and need them cleaned.
- `'BAÚ Ação Coxipó'` in the geo normalisation test, which tests accent and case folding, not the product.

"parada" meaning a bus stop became "ponto":
- the simulated stop names in `src/engine/sim/network.ts` (`Ponto ${stopId}`);
- the labels in `scripts/places.ts`;
- `docs/como-chegar-dados.md`.

## Step 11: safe to publish

- `.gitignore` gained `coverage`, `*.tsbuildinfo`, `*.log`, `.vscode/`, `.idea/`, `.DS_Store`, `Thumbs.db`, `.claude/settings.local.json` and `e2e/.dist-sub`.
- Secrets and tokens: none found.
- Private e-mails: none. The only e-mail address is a package author's in `pnpm-lock.yaml`.
- Personal names: only the owner's public GitHub handle, in the repository URL.
- Absolute machine paths: two were found and replaced with relative wording, in `docs/design/review/CONTEXT.md` and `evals/fallow/saida.md`. None remain.
- Size that would be committed: about 1,264 files, 357.9 MB. `docs/design` alone holds 312.6 MB of screenshots.
- The ten largest files:

| File | Size | Recommendation |
| ---- | ---- | ---- |
| `fixtures/live/vehicles-2026-12-05.ndjson` | 21.87 MB | Keep (replay evals and invariant ratchet); Git LFS would suit it |
| `fixtures/live/vehicles-2026-12-05-b.ndjson` | 13.12 MB | Same |
| Eight `docs/design/before/*.png` | about 2.3 MB each | Under 5 MB; the folder as a whole is the problem |

- Recommendation: ignore `docs/design/**/*.png`, or move the screenshots out of the repository. Keep the reports.
- LICENSE: none exists. None was added.

## Open, and what needs the owner

0. `pnpm perf --check` needs one more run with the 5180 dev server quiet; the last run failed only on timings, under that server's ~170% CPU (step 6).
1. 313 MB of screenshots under `docs/design`: ignore, move or keep (step 11).
2. The two fixtures over 5 MB: keep as is or move to Git LFS.
3. No LICENSE file.
4. The trip duration that includes an overnight wait ("457–463 min"), step 7 finding 1: planner decision.
5. Daytime real-feed walk: no bus carried a line at 23:30, so direction emphasis and opposite-direction bus taps are unverified on the real feed.
6. `data.trip_warm` and `data.trip_follow` have no baseline yet.
7. The planner chunk is 21.5 kB gzip (lazy). It is the next target if the trip view's first open feels slow on low-end phones.
8. The first real Pages deploy. Not attempted:
   - the dashboard menu names in the README come from Cloudflare's docs and were not checked live;
   - work through the README checklist on that first deploy;
   - the free plan's 100,000 Function requests per day bound the number of riders at a 16 s poll.
9. `docs/design/review/vidro-implementation.md` and `r2-slop-vidro.md` stay as history unless the owner wants them gone.
10. The `conflict/favourite-undo` item from the earlier rounds is still open.
