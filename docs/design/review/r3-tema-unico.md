# R3: one style, one grid, planner and audit

Date: 2026-12-05.
Scope: the r3 brief (steps 1 to 9).
Evidence: `docs/design/r3/`, 96 screenshots.
They cover 16 screens at 390x844, 320x700 and 1280x800, in light and dark, on `?fake=1`.
Gates are in the "Gates" section below.
Nothing was committed.

## 1. Removals (glass style "Vidro")

Deleted:

- `src/ui/vidro.ts` and `src/ui/styles/vidro.css`;
- `e2e/specs/style.spec.ts`, the e2e spec;
- `src/state/theme.test.ts`, the storage-key tests;
- `docs/design/r2/**/vidro-*` (this emptied `before/fallback-opaque`), `docs/design/r2/compare/` and `docs/design/r2/compare.mjs`.

Removed from shared files:

- the `data-style` axis and its state, `StylePref`, `STYLE_KEY` and `GLASS_KEY` (`src/state/theme.ts`);
- the lazy press module and the CSS import (`src/main.tsx`);
- the "Estilo visual" switcher (`Home.tsx`);
- the glass tokens (`tokens.css`) and the glass block in `plan.css`;
- the 13 `runtime.vidro*` baselines and the glass scenario (`.perf/baselines.json`, `.perf/metrics.mjs`, `.perf/measure/browser.mjs`).

A stored preference is ignored.
`startTheme()` removes `bau:estilo` and `bau:vidro-blur` inside a try/catch.
Regression: `e2e/specs/regression-estilo-vidro.spec.ts` seeds `vidro` and checks four things:
- no `data-style` or `data-glass` attribute;
- both keys removed;
- no switcher and no backdrop-filter;
- no page error.

Docs rewritten for one style:
- AGENTS.md "One visual style";
- `product-design/SKILL.md` routing and precedence;
- `conflicts.md`, where the MengTo section now reads "retired";
- `VENDORED.md`, where the MengTo glass skills are marked not in use and why, and `no-ai-design-slop` and `audit-ai-design-slop` stay in use;
- both slop adapters;
- README.

`docs/DESIGN-TEMA-2.md` moved to `docs/design/arquivo/DESIGN-TEMA-2.md` with a one-line retirement note.
`pnpm skills:sync` and `pnpm skills:check` pass (162 files).

Not deleted, because step 1 does not name them:
- the `vidro-*` shots in `docs/design/como-chegar/`;
- `docs/design/review/vidro-implementation.md`.

## 2. Content grid and the measured proof

The rules live in `docs/DESIGN.md` → "Alignment", and the tokens in `tokens.css` → "Panel content grid":
- `--pad-x` 16, `--slot` 52, `--slot-gap` 12, `--text-col` 64;
- `--glyph` 24, `--press-fill` 32, `--row-bleed` 8, `--cap-nudge` −1 px.

- One leading and one trailing edge, `--pad-x` inside the panel.
- An icon button at an edge puts its glyph's ink on the edge and extends its hit area outward.
  The press fill and the focus ring are a 32 px `::before` on the glyph.
  `.edge-start` moves glyph, fill and ring together with `--shift`.
  Each button declares its ink inset in `--ink`.
- Glyphs are centred on the cap height of the text beside them.
- Leading slots are fixed at 52 px, and every text column starts at 64 px.
- Numbers at row ends are right-aligned on the trailing edge, in tabular figures.
- Every stacked gap is a spacing-scale step.

Measurement: `node scripts/align-check.ts` runs `scripts/align/measure.ts`.
It reads `getBoundingClientRect` for each element.
For icons it reads the ink box: `getBBox`, `getScreenCTM` and half the stroke width.
Cap centres come from a text Range plus canvas font metrics.
Any pair more than 0.5 px apart is reported, with its name.
The same check runs as the e2e regression `e2e/specs/alignment.spec.ts`, one test per screen.

Final table (pairs measured / pairs over 0.5 px):

| View | 390 light | 390 dark | 320 light | 320 dark | 1280 light | 1280 dark |
| --- | --- | --- | --- | --- | --- | --- |
| inicio-vazio | 46 / 0 | 46 / 0 | 46 / 0 | 46 / 0 | 51 / 0 | 51 / 0 |
| inicio-favoritos | 51 / 0 | 51 / 0 | 51 / 0 | 51 / 0 | 56 / 0 | 56 / 0 |
| inicio-offline | 55 / 0 | 55 / 0 | 55 / 0 | 55 / 0 | 60 / 0 | 60 / 0 |
| buscar | 98 / 0 | 98 / 0 | 98 / 0 | 98 / 0 | 43 / 0 | 43 / 0 |
| buscar-sem-resultado | 23 / 0 | 23 / 0 | 23 / 0 | 23 / 0 | 28 / 0 | 28 / 0 |
| perto | 44 / 0 | 44 / 0 | 44 / 0 | 44 / 0 | 49 / 0 | 49 / 0 |
| perto-destino | 43 / 0 | 43 / 0 | 43 / 0 | 43 / 0 | 48 / 0 | 48 / 0 |
| favoritos | 26 / 0 | 26 / 0 | 26 / 0 | 26 / 0 | 31 / 0 | 31 / 0 |
| favoritos-vazio | 21 / 0 | 21 / 0 | 21 / 0 | 21 / 0 | 26 / 0 | 26 / 0 |
| linha | 95 / 0 | 95 / 0 | 95 / 0 | 95 / 0 | 84 / 0 | 84 / 0 |
| ponto | 58 / 0 | 58 / 0 | 58 / 0 | 58 / 0 | 65 / 0 | 65 / 0 |
| linha-so-horario | 74 / 0 | 74 / 0 | 74 / 0 | 74 / 0 | 81 / 0 | 81 / 0 |
| veiculo-posicao-antiga | 59 / 0 | 59 / 0 | 59 / 0 | 59 / 0 | 70 / 0 | 70 / 0 |
| veiculo-linha-provavel | 59 / 0 | 59 / 0 | 59 / 0 | 59 / 0 | 66 / 0 | 66 / 0 |
| carregando | 23 / 0 | 23 / 0 | 23 / 0 | 23 / 0 | 28 / 0 | 28 / 0 |
| veiculo | 54 / 0 | 54 / 0 | 54 / 0 | 54 / 0 | 61 / 0 | 61 / 0 |
| como-chegar-lista | 28 / 0 | 28 / 0 | 28 / 0 | 28 / 0 | 33 / 0 | 33 / 0 |
| como-chegar-detalhe | 40 / 0 | 40 / 0 | 40 / 0 | 40 / 0 | 45 / 0 | 45 / 0 |
| destino-busca | 27 / 0 | 27 / 0 | 27 / 0 | 27 / 0 | 32 / 0 | 32 / 0 |

Total: 5610 pairs measured, 0 over 0.5 px.

## 3. Slop findings applied (`r2-slop-padrao.md`)

| Finding | Change |
| --- | --- |
| F1, selection framed outside the visible map | Already fixed in como-chegar §8.4; verified in `r3/*-09-como-chegar-detalhe` and `*-04-veiculo`: the itinerary and bus sit in the visible map. |
| F2, filled button spent on navigation | "Ver linha" is now `link-btn` (`VehicleView.tsx`). Início's locate button is `btn-quiet`. Each view keeps its filled weight for its own task. |
| F3, count restated | Line view: the "Em operação" count is removed (`line.spec` updated). |
| F4, hint restates the tab bar | Shorter hint (`Home.tsx`). |
| F5, toggle read as an action | "Economia de dados" is a `fieldset` with a two-radio segmented switch, Desligada/Ligada. |
| F6, one dashed tag, four meanings | Dashed box = "programado" only. "sem conexão" is `tag-offline`: solid outline with a grey dot. "dados atrasados" is `tag-stale`: amber dot, amber text. "linha provável" is `tag-probable`: no box, "~" prefix. The rule is in DESIGN.md → Honesty. |
| F7, two focus rings | `.search:focus-within` removed; a single ring sits on `.search:has(input:focus-visible)`. |
| F8, dark basemap | `basemap.ts` keeps names lower-case (`text-transform: none`) and lifts aeroway fills darker than the road casing up to the casing colour. |

## 4. Vercel Web Interface Guidelines

Source: `.agents/skills/web-design-guidelines/references/command.md`, 90 rules plus 14 anti-patterns.
Checked against the current UI, including the trip planner, the data-saver control and the Início empty state.
Method: source greps, renders, and browser probes for focus, live regions and tab-bar overlap.

| Result | Count | Rules |
| --- | --- | --- |
| Checked | 90 | all sections |
| Passing as found | 60 | |
| Fixed | 4 | Async updates: result counts for search with places, the endpoint chooser and the trip options now go through the app's one polite live region (`listAnnounce`, `useResultCount`). Inputs need `name`: `name="busca"`. Large lists: `content-visibility: auto` on the line's stop timeline (25 trajetos pass 50 stops, the longest has 83). Second person: "Sem isso, mostramos…" became "Sem isso, o caminho aparece como estimativa em linha reta." (`src/plan/walk.ts`). |
| Conflicting (in `conflicts.md`) | 8 | Font preload, new: a preload downloads even under Save-Data, so mobile data wins. URL reflects state and deep-linking: list expansions stay out, new. Destructive confirmation: favourite-undo, open. Page rubber-band. Intl dates and numbers (2). Title Case. |
| Not applicable | 18 | Images (3), media (4), SVG transforms, `<select>`, hydration (2), language detection, `&`, submit/errors/unsaved (3), heading anchors, video loops |

Anti-patterns: all 14 checked, none found.
The two touching conflicts (hardcoded formats, large arrays) are covered by `conflict/intl-format` and `conflict/virtualization`.

## 5. Trip planner

| Item | Before | After |
| --- | --- | --- |
| No live bus | A wide window around the timetable time. | Anchored on the first timetable pass the rider can reach. Departure is a `Planned` clock time; arrival is "chegada ~HH:MM"; the range is only as wide as the ride-time error. With nothing in the next 3 h: "não está rodando agora · próxima saída [amanhã] às HH:MM". Code: `router-live.ts` (`plannedFor`, `NOT_RUNNING_H`, `arriveEstMs`), `shared.tsx` (`arrivalOf`), `TripDetail.tsx`. Regression: `src/plan/regression-timetable-anchor.test.ts`. |
| "rodoviária" | Lines 007 and 503 came first, then Rodoviária Coxipó; the main terminal was not in the top 5. | The main terminal comes first. |
| Doubled words | "do ponto Ponto próx. BR-163" | `stopRest()` drops the leading "Ponto"; used in the option row, the board line and the detail steps. |
| Stop group head | "Av. Mato Grosso, 550· 10 m" (an `inline-flex` link trimmed the space) | One text run: "550 · 10 m". |
| Detail views | All three chunks fetched at idle on every cold start. | Fetched on pointer-down or focus of a link to them (`prefetchViews`, `App.tsx`), else on open, with a "Carregando…" that appears after 300 ms. Verified: 5 s idle, no view chunk; pointer-down on a line row fetched `LineView`. |
| Cold start +11.5 kB, +3 requests | Cause: `preloadViews()` in `App.tsx` fetched LineView, StopView and VehicleView at idle (`data.cold_nofav`). | Removed. |
| Planner chunk | 21,453 B gzip | 21,472 B gzip, not ≤18 kB. Of that, `src/ui/trip` is 11,268 B (TripDetail 11.5 kB minified, TripView 9.4 kB, Choose 4.9 kB, StopFirst 4.2 kB), the router 5,582 B, `index-build` 1,338 B and `walk` 1,107 B. 18 kB would mean splitting TripDetail into its own chunk, which costs one more request when an option opens. Not done. |

Search root cause.
`mergePlaces` re-ranked places by a word-prefix test on the main name only.
So a match on an alternative name ("Rodoviária de Cuiabá", "UFMT") fell to the weakest score.
On top of that, the 0.97 alt-name weight dropped those places a whole quality step.
The fix:
- `findPlaces` now returns the index quality;
- a place the query names scores 9, ahead of lines whose name only contains the words (10);
- a bare number query keeps lines first;
- `step()` gets `ALT_SLACK`.

Regression: `src/ui/trip/regression-search-rank.test.ts`.

The 20 destinations searched, with the top result after the fix:

| Query | First result |
| --- | --- |
| rodoviária | Terminal Rodoviário Engenheiro Cássio Veiga de Sá (before: line 007) |
| ufmt | Universidade Federal de Mato Grosso (before: line 017; the campus was missing) |
| shopping pantanal | Shopping Pantanal, the station at the mall, then Pantanal Shopping (before: line 024) |
| terminal andré maggi | Terminal André Maggi (before: line 017) |
| cpa | Centro Político Administrativo (before: line 330) |
| arena pantanal | Arena Pantanal (before: line 008B) |
| pronto socorro | Hospital e Pronto Socorro Municipal de VG, then Cuiabá's (before: line 615) |
| goiabeiras | Goiabeiras Shopping |
| três américas | Shopping Três Américas |
| várzea grande shopping | Várzea Grande Shopping |
| júlio müller | Hospital Universitário Júlio Müller |
| santa casa | Santa Casa de Misericórdia de Cuiabá |
| praça alencastro | Praça Alencastro |
| prefeitura de várzea grande | Prefeitura Municipal de Várzea Grande |
| mãe bonifácia | Parque Estadual Mãe Bonifácia |
| morro da luz | Morro da Luz (before: line 024B) |
| hospital do câncer | Hospital de Câncer |
| assembleia legislativa | Assembleia Legislativa do Estado de Mato Grosso |
| aeroporto | Aeroporto Internacional de Cuiabá - Marechal Rondon |
| shopping estação | Shopping Estação Cuiabá |

`docs/localizacao.md` existed by step 5, and its diff is applied:
- `TripDetail` follows through `watchLocation`, `locStatus` and `userPos`;
- `TripView` shows `LocationNote` under the endpoints;
- `planner.ts` uses "Local escolhido por você" for a position the rider set by hand.

A cold `?busca=` link never loaded places, so search stayed on "Buscando lugares…".
Fixed in `SearchView`; regression: `e2e/specs/regression-busca-fria.spec.ts`.

## 6. Bug hunt: "after selecting a bus, the bus-chooser screen still shows"

Found and fixed.
A map tap took the first bus in a 32 px box, not the one under the finger.
Reproduced on line 9100 at 1280 px.
Tapping squarely on bus v1000 (ida, highlighted), with dim bus v1001 (volta) 17 px away, gave `?linha=9100&sentido=9100-V`.
The line view and its "Em operação" list stayed on screen.
Fix in `src/map/controller.ts`: the nearest bus by projected distance wins, and a dim bus carries a 4 px penalty.
After the fix, the same tap opens `?veiculo=v1000`.
Regression: `e2e/specs/regression-toque-onibus.spec.ts`, desktop project.

Matrix, on the fake feed.
The real feed was not tried: the private dev server has no `/api/vehicles`.

| Dimension | Values |
| --- | --- |
| Viewport | 390x844 phone (touch), 899x800, 901x800 (each side of the 900 px breakpoint), 1280x800 |
| Economia de dados | off, on |
| PWA display mode | browser; standalone on the phone (`matchMedia` stub) |
| Path | line list row; map tap in a line view; map tap on Início (favourites); search `busca=10100`; stop arrivals `ponto=5003` |
| Sheet snap (phone map paths) | recolhido, pela metade, expandido |
| After selection | URL has `veiculo`, `.facts` shown, one view heading, no "Em operação"; then Back (previous view), then Forward (checked again) |

Result: 66 runs, 62 pass and 4 skipped.
The skips are the "expandido" map taps, where the sheet covers the map.
Before the fix, the map tap in a line view switched direction at 901 and 1280 px.

## 7. Self-audit (`audit-ai-design-slop`, Baú adapter)

The fake feed can now show four new states (`src/dev/fakes.ts`):
- a stale position: slot 13, `v1013`, whose only fix is already 200 s old;
- an inferred line: slot 15, `v1015`, no line in the feed and the trajeto recovered by the engine;
- a timetable-only line: line 620, `TIMETABLE_ONLY_LINE`, with no bus and no Sunday service;
- loading: `&lento=<s>`.

Every fake trajeto now has a timetable.
`loadSchedules` is wired through `src/state/deps.ts`, because the real `schedules.json` does not know the fake ids.
The new states are in `scripts/align/views.ts`, so they are both measured and shot.

Findings, all fixed:

| Priority | Class | Evidence | Fix |
| --- | --- | --- | --- |
| P2 | Slop pattern | The selected "Economia de dados" segment used the menu shadow (`--shadow-menu`), a floating halo in both themes (`r3/*-12-inicio-vazio`) | A 1 px border, no shadow |
| P2 | Quality defect | Line 620 on Saturday night said only "Sem mais partidas programadas hoje"; Sunday has none | Looks ahead 7 days: "Sem partidas hoje nem amanhã. A próxima sai de … segunda-feira às 05:30." |
| P2 | Quality defect | First person in the walk-routing consent ("mostramos") | Second-person rewrite |
| P2 | Quality defect (introduced and caught here) | After the ranking change, a number query could rank places above stops | Line-like queries keep the old order |
| P3 | Quality defect | Search placeholder clipped mid-word at 320 px | `text-overflow: ellipsis` |
| P3 | Quality defect | "vê-las" broke at the clitic hyphen | U+2011 |
| P3 | Slop pattern | Duplicate live regions (found while adding counts) | One region (`App.tsx`) |

Coverage: 47 rows, each audited in light and dark.

| Screen-state or component | Target audited |
| --- | --- |
| Início with favourites, map, chip | render `r3/*-01-inicio` |
| Início empty (no favourites) | render `*-12-inicio-vazio` |
| Início offline | render `*-07-offline` |
| Loading (network) | render `*-13-estado-carregando` |
| Search results (line, places) | render `*-02-busca` |
| Search, no results | measured `buscar-sem-resultado`, source `Home.tsx` |
| Search, places pending | source `Home.tsx` (muted row) |
| Line view, live | render `*-03-linha` |
| Line view, timetable only | render `*-14-estado-linha-so-horario` |
| Line view, direction selector | render `*-03`, `*-14` |
| Line timeline: live minutes vs planned clock | render `*-03-linha` |
| Vehicle view, live | render `*-04-veiculo` |
| Vehicle view, stale position | render `*-15-estado-posicao-antiga` |
| Vehicle view, inferred line | render `*-16-estado-linha-provavel` |
| Stop view, live arrivals | render `*-05-ponto` |
| Stop view, offline and stale tags | source `StopView.tsx`, `app.css` (`tag-offline`, `tag-stale`) |
| Stop view, planned section | source `StopView.tsx` |
| Favoritos, list | render `*-06-favoritos` |
| Favoritos, empty | measured `favoritos-vazio` |
| Perto, list | measured `perto` |
| Perto with a destination | render `*-11-perto-destino` |
| Perto, denied / unavailable | source (location engineer's `copy.ts`; not changed) |
| Como chegar, list | render `*-08-como-chegar-lista` |
| Como chegar, detail and walk consent | render `*-09-como-chegar-detalhe` |
| Como chegar, "não está rodando agora" | source `TripDetail.tsx`, regression test |
| Destination search | render `*-10-destino-busca` |
| Status chip (live, offline, nothing on map) | renders `*-01`, `*-07`, `*-10` |
| Theme button | all renders |
| Tab bar (phone) and tab row (desktop) | all renders |
| Map controls | renders `*-01`, `*-04`, `*-09` |
| Sheet grabber and snaps | renders (half and full) |
| Search field, rest and focus | renders; focus from source |
| Destination bar | render `*-11` |
| Line plate: plain, stripe, provável | renders `*-03`, `*-16` |
| Direction tag | renders `*-03`, `*-04` |
| Eta (live, "agora", "~") | renders `*-05`, `*-15`, `*-16` |
| Planned clock (dashed) | renders `*-03`, `*-11` |
| Tags: ao vivo, programadas, linha provável | renders `*-05`, `*-14`, `*-16` |
| Confidence bars | render `*-05` |
| Passengers | renders `*-03`, `*-05` |
| Buttons (quiet, filled) | renders `*-08`, `*-09`, `*-12` |
| Segmented switch (Economia de dados) | render `*-12` |
| Empty and Loading blocks | renders `*-13`, `*-14` |
| Notices (offline) | render `*-07` |
| Location note | source (location engineer's) |
| Map bus markers (live, stale, provável) | renders `*-01`, `*-15`, `*-16` |
| Trip itinerary on the map | render `*-09` |

Of the 47 rows, 38 were audited in a render in both themes (81 %).
The other 9 (19 %) were read from source.
So 100 % of rows were audited, and 81 % were rendered.

## 8. Gates

| Gate | Result |
| --- | --- |
| `pnpm check` | pass: typecheck, lint, format, 43 test files and 369 tests |
| `pnpm test` | pass: 369 tests |
| `pnpm build` | pass |
| `pnpm e2e` | pass: 115 passed, 1 skipped (the tap regression on the phone project, by design) |
| `pnpm perf --check --only build` | 6 regressions against the old baseline, listed below |
| `pnpm perf --update` | not run, as the brief says |

The 6 regressions:
- entry JS 46,723 B gzip (baseline 44,011);
- `app_js` 80,132;
- `map_js` 455,514;
- CSS 19,185;
- precache entries 16;
- new metrics: plan 21,472, places 4,013, `places.json` 70,647.

The entry is over the 45,000 B budget.
The location feature accounts for 2,867 B gzip of it (`src/state/location*.ts` and `src/ui/location/**`, in progress by the location engineer).
Without that feature the entry is 43,856 B (measured by removing its source-mapped segments and gzipping again).
The rest of the regressions are the Como chegar work recorded in `docs/como-chegar-implementacao.md`.

e2e changes:
- `home-panel.png` and `home-panel-dark.png` were re-recorded on both projects (segmented switch, hint copy);
- `alignment.spec` opens a fresh page per size and theme, because Chromium's emulated geolocation stalled on a reused page;
- the `tabWalk` ring check in `e2e/support/app.ts` also reads `::before`, where the panel icon buttons now draw their ring.

## Open items

- The entry is over the 45,000 B budget, but only because of the location feature (2,867 B).
  Making `LocationCard` and its copy lazy is the location engineer's call.
- The planner chunk is 21.5 kB, not 18 kB.
  Splitting TripDetail would save about 4 kB on the list path, at the cost of one more request when an option opens.
- Leftover glass files, outside step 1's scope:
  - the `vidro-*` shots in `docs/design/como-chegar/`;
  - `docs/design/review/vidro-implementation.md`.
- "shopping pantanal" ranks the station (Estação Shopping Pantanal) above the mall; both are at the same spot.
- At 320 px the confidence bars in stop arrivals can wrap alone onto a second line (`r3/narrow-*-05-ponto`).
- Favoritos and Perto are tabs but show a back chevron; this predates r3.
- Step 6 was not tried on the real feed; it needs `/api/vehicles`.
- `conflict/favourite-undo` stays open for the owner.
