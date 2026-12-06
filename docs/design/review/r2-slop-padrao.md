# Round 2, AI-design-slop audit: default style ("Padrão")

Rule set: `.agents/skills/audit-ai-design-slop/SKILL.md` and its `BAU-ADAPTER.md`, `.agents/skills/no-ai-design-slop/SKILL.md`, its `ARTICLE.md` (all ten sections and the clusters) and its `BAU-ADAPTER.md`.
Direction: `AGENTS.md`, `docs/DESIGN.md`, `product-design/references/interface-quality.md`, `surfaces.md`.
Severity: P0 to P3 by rider impact (`product-design/SKILL.md` → "Review output", via the audit adapter).
Read-only: this file is the only change.

Evidence used:

- All 42 screenshots `docs/design/r2/before/padrao-{phone|narrow|desktop}-{light|dark}-{1-home..7-offline}.png`, each opened and looked at.
- Sprite contact sheets `docs/design/r1/map/sprites-light.png` and `sprites-dark.png` (same date as `src/map/busIcon.ts`).
- Source: `index.html`, `src/ui/**` (except `src/ui/trip/`), `src/ui/styles/tokens.css`, `app.css`, `src/map/**`.
- The running app was **not** usable: `http://localhost:5180/?fake=1` answers 200 but renders the Vite overlay "Failed to resolve import "../ui/trip/plan" from "src/state/trip.ts"" (the trip-planning work in progress).
  States the screenshots lack were judged from source only; the coverage table says which.

The screenshots use `?fake=1`, so "N a bordo" and the bus counts there are simulated.
In production the real feed sets `passengers: null` (`src/realtime/feed.ts:281`) and the fakes are compiled out (`src/state/deps.ts:49-71`), so no rider sees simulated proof.

## Verdict

The default style no longer reads as a generic template on any rider-facing screen.
What makes it specific holds everywhere: the dark line plate with its direction stripe, the muted grey map where only the rider's line and buses carry colour, the bold live numeral against the dashed Mono timetable time, "Carro" in Mono, and state notes worded from the engine's display state.
The round-1 slop fixes still hold (no bus-chip tile, no notice stripe, frameless plate chips, the bus drawn as a bus).
What remains is not decoration but emphasis spent in the wrong place: the one filled button per view goes to a navigation shortcut ("Ver linha 101", "Ver pontos perto de mim"), counts and hints restate what sits next to them, and one dashed tag stands for four different things.
The highest-impact problem is not slop at all: in every captured line, stop and vehicle view the camera leaves the selected bus or stop under the panel edge or the sheet, so the map does not show the answer.
Fix that first; then give the filled button back to the view's own task.

## Coverage

Status per theme.
"Render" means seen in a screenshot; "source" means judged from code only because no screenshot shows it and the app did not load.

| # | Screen-state or component | Evidence | Light | Dark |
| --- | --- | --- | --- | --- |
| 1 | Início, no favourites | render `*-1-home` | audited: findings F2, F4 | audited: findings F2, F4 |
| 2 | Início, with favourites | render `*-6-favorites` | audited: findings F2 | audited: findings F2 |
| 3 | Início, data-saver section off | render desktop `*-1-home` | audited: findings F5 | audited: findings F5 |
| 4 | Início, data-saver on (toggle pressed, saver notice) | source `Home.tsx:273-290`, `App.tsx:143-149` | audited: findings F5 | audited: findings F5 |
| 5 | Início, style picker | render desktop `*-1-home` | audited: clean | audited: clean |
| 6 | Search, empty query | source `Home.tsx:73-74` | audited: clean | audited: clean |
| 7 | Search, results (line, stop, bus rows) | render `*-2-search` | audited: findings F7 | audited: findings F7 |
| 8 | Search, no results | source `Home.tsx:80-86` | audited: clean | audited: clean |
| 9 | Perto view (idle, pending, denied, unavailable, list) | source `Home.tsx:173-252` | audited: clean | audited: clean |
| 10 | Favoritos view (list and empty) | source `Home.tsx:122-171` | audited: clean | audited: clean |
| 11 | Line view header and facts line (live) | render `*-3-line` | audited: findings F3 | audited: findings F3 |
| 12 | Line view header offline / stale wording | source `LineView.tsx:55-60` | audited: clean | audited: clean |
| 13 | Direction selector | render `*-3-line` | audited: clean | audited: clean |
| 14 | Vehicle rows "Em operação" (incl. stale, provável, off-route notes) | render `*-3-line`; states source `LineView.tsx:172-227` | audited: findings F3 | audited: findings F3 |
| 15 | Line view, no live bus: "Próximas partidas programadas" | source `LineView.tsx:286-321` | audited: findings F6 | audited: findings F6 |
| 16 | Line view stop list (timeline, ETA, planned, "—") | source `LineView.tsx:322-368` (below the fold in every shot) | audited: clean | audited: clean |
| 17 | Stop view, live arrivals | render `*-5-stop` | audited: clean | audited: clean |
| 18 | Stop view, planned section and "Mostrar mais" | source `StopView.tsx:252-295` | audited: findings F6 | audited: findings F6 |
| 19 | Stop view, offline / stale arrivals tag | source `StopView.tsx:184-191` | audited: findings F6 | audited: findings F6 |
| 20 | Stop view, end of day / no timetable / loading | source `StopView.tsx:296-312` | audited: clean | audited: clean |
| 21 | Stop view, "Linhas que passam aqui" | render desktop `*-5-stop` | audited: clean | audited: clean |
| 22 | Vehicle view, on route | render `*-4-vehicle` | audited: findings F2 | audited: findings F2 |
| 23 | Vehicle view, uncertain / off-route / unassigned / stale / corrected / provável | source `VehicleView.tsx:61-190`, `common.tsx:323-396` | audited: clean | audited: clean |
| 24 | Vehicle view, not found / searching / offline | source `VehicleView.tsx:39-59` | audited: clean | audited: clean |
| 25 | Offline (chip, notice, Início) | render `*-7-offline` | audited: clean | audited: clean |
| 26 | Stale-feed notice, expired-data notice | source `App.tsx:136-173` | audited: clean | audited: clean |
| 27 | Network error, loading lines | source `App.tsx:336-357` | audited: clean | audited: clean |
| 28 | Map failed to load (`.map-msg`) | source `App.tsx:213-219`, `app.css:123-134` | audited: clean | audited: clean |
| 29 | App shell, top bar, `index.html` | render all; source `index.html` | audited: clean | audited: clean |
| 30 | Status chip (live, idle, offline; reconnecting, atrasado from source) | render all; source `App.tsx:82-102` | audited: clean | audited: clean |
| 31 | Theme switch (button and icon swap) | render all; source `app.css:254-276` | audited: clean | audited: clean |
| 32 | Style switch (Padrão / Vidro radios) | render desktop `*-1-home` | audited: clean | audited: clean |
| 33 | Map controls (zoom, locate, recentre) | render all | audited: clean | audited: clean |
| 34 | Attribution control | render all | audited: clean | audited: clean |
| 35 | Tab bar, phone | render phone, narrow | audited: clean | audited: clean |
| 36 | Tab row, desktop side panel | render desktop | audited: clean | audited: clean |
| 37 | Bottom sheet and side panel surfaces, grabber | render all | audited: clean | audited: clean |
| 38 | Skip link | source `App.tsx:500-510`, `app.css:568-586` | audited: clean | audited: clean |
| 39 | Search field (rest and focus) | render `*-1-home`, `*-2-search` | audited: findings F7 | audited: findings F7 |
| 40 | Line plate (plain, direction stripe, provável, no line) | render; provável and neutral from source | audited: clean | audited: clean |
| 41 | Direction tag | render | audited: clean | audited: clean |
| 42 | Live ETA (value, "agora", low, "~") | render; low and "~" from source | audited: clean | audited: clean |
| 43 | Planned time, `tag-planned`, `tag-live`, `tag-probable` | render `tag-live`; rest source | audited: findings F6 | audited: findings F6 |
| 44 | Confidence bars | render `*-5-stop` | audited: clean (question Q1) | audited: clean (question Q1) |
| 45 | Passengers "a bordo" | render (fake data); source | audited: clean | audited: clean |
| 46 | Buttons (`.btn`, `.btn-quiet`, `.link-btn`, "Mostrar mais") | render; source | audited: findings F2 | audited: findings F2 |
| 47 | Notices | render `*-7-offline`; source | audited: clean | audited: clean |
| 48 | Empty and loading states, spinner | source `common.tsx:235-257`, `app.css:1089-1123` | audited: clean | audited: clean |
| 49 | Bus sprites, every shape × fill × direction × zoom | `sprites-light.png`, `sprites-dark.png`; render | audited: clean | audited: clean |
| 50 | Off-route ring, selected-bus halo, bus labels | render desktop `*-4-vehicle`; source `busIcon.ts:120-139` | audited: findings F1 | audited: findings F1 |
| 51 | Route lines, casing, chevrons, other direction | render `*-3-line`, `*-4-vehicle` | audited: clean | audited: clean |
| 52 | Route stops, selected stop | render `*-5-stop`, `*-4-vehicle` | audited: findings F1 | audited: findings F1 |
| 53 | My-location dot | source `controller.ts:276-290` | audited: clean | audited: clean |
| 54 | Basemap and place labels | render all | audited: clean | audited: findings F8 |
| 55 | Camera framing of the selection | render `*-3-line`, `*-4-vehicle`, `*-5-stop` | audited: findings F1 | audited: findings F1 |
| 56 | Long names and worst-case content | source (`overflow-wrap`, `.view-head` wrap) | audited: clean | audited: clean |
| 57 | Sheet drag, spring and snap motion | needs a live drag | not audited: the app does not load (Vite import error in `src/state/trip.ts`) | not audited: same |
| 58 | Keyboard focus order and visible focus in a live session | needs a live session | not audited: the app does not load | not audited: same |

Totals: 116 rows listed (58 items × 2 themes); 112 audited, 4 not audited: **96.6 %**.
Of the 112 audited rows, 40 rest on source only (20 items × 2), so the rendered share is 72 of 116 (62.1 %).

## Catalog walk (`ARTICLE.md`)

Every candidate below went through the removal test; only those that failed it are findings.

| Section | Applies | What was found |
| --- | --- | --- |
| 1. Product and direction | yes | Clear product and job; one style lane (Geist, monochrome chrome, colour only for line and status). Clean. |
| 2. Composition, layout and space | yes | The selection sits under the panel or sheet (F1). Long Início hint and offline notice are cut at peek on narrow (`narrow-*-1-home`, `narrow-*-7-offline`); the sheet scrolls, so this folds into F4. |
| 3. Containers, cards and shape | yes | No nested cards, no stripe, chips frameless, radii follow the 6/12/16 family. Selected direction card uses border + inset ring + tint for one state; it is the one place colour marks a selection, kept. Clean. |
| 4. Typography and hierarchy | yes | No eyebrows, no tracked caps in chrome, Mono limited to ids and times. The bus count is said three times in the line view (F3). |
| 5. Colour, lighting and material | yes | No gradients, glows or glass; opaque surfaces by measured reason. Dark basemap paints runways as black bars and labels in caps (F8, dark only). |
| 6. Imagery and icons | yes | One icon family, stroke normalised; bus sprite drawn for its subject (r1 fix holds). The phone-signal glyph for confidence stays a question (Q1). |
| 7. Components, states and interaction | yes | Filled button spent on navigation (F2). Data-saver toggle shows its state mainly in the sentence under it (F5). Search field draws two focus rings (F7). Live dot is static and gated on current data (documented). |
| 8. Motion and scroll | yes | Theme icon cross-fade explains a state change and is off under reduced motion; spinner kept on purpose. No entrance animations, marquee or pulsing. Sheet motion not audited live. Clean as far as checked. |
| 9. Copy, proof and page structure | partly (no landing page) | No invented proof in production (see Evidence). Início hint repeats the tab bar and the favourites empty hint (F4). Empty states name a next step. |
| 10. Quality, accessibility and production | yes | The dev build currently fails to load (outside this scope, other engineer's work). Selection off screen (F1). |
| Clusters | checked | No "Generic AI SaaS", "Card apocalypse", "Motion theater" or "Fake sophistication" cluster. Closest cluster is a small "labels that restate nearby information" pattern (F3, F4). |

## Findings

Ranked by rider impact.
Every location was read from source; "Render" names the screenshot that shows it.

| Severity | Pattern | Location | Evidence | Job it claims | Removal or smallest correction |
| --- | --- | --- | --- | --- | --- |
| P1 (F1, quality defect) | Selection framed outside the visible map | `src/map/controller.ts:648-692` (padding effect and `frameSelection`), `controller.ts:552-570` (follow) | Render: `desktop-light-4-vehicle`, `desktop-dark-4-vehicle`: the followed bus and its halo sit on the panel edge, label clipped to "o 10100". `desktop-*-5-stop`: the selected-stop dot is half under the panel. `desktop-*-3-line`: the route runs on under the panel. `phone-*-4-vehicle`, `phone-*-5-stop`, `narrow-*-3-line`, `narrow-*-4-vehicle`, `narrow-*-5-stop`: no bus, stop or route visible above the sheet. Static captures 2.5 s after load, so the 600–700 ms eases had ended. | Show where the bus or stop is: the map's job ("where is my bus", `surfaces.md` → Map). | Nothing to remove. The code sets padding for the panel (left 424) and sheet, yet the selection lands at the padded edge rather than its middle; the map engineer should trace why. Acceptance: in all three views the selected object sits inside the visible map area in each viewport and theme. |
| P2 (F2, slop pattern) | The one filled button spent on a navigation shortcut | `src/ui/views/VehicleView.tsx:143-151` ("Ver linha", `class="btn"`) against `VehicleView.tsx:194-215` ("Seguir no mapa", `btn-quiet`); `src/ui/views/Home.tsx:219-234`, `Home.tsx:307` (LocateButton on Início) | Render: `*-4-vehicle`: "Ver linha 101" is the heaviest mark in the vehicle panel, heavier than position and speed; in dark it is a near-white slab (`phone-dark-4-vehicle`, `desktop-dark-4-vehicle`). `desktop-*-1-home`, `desktop-*-6-favorites`: "Ver pontos perto de mim" outweighs the search field and the favourite line; brightest object in `desktop-dark-1-home`. | "The one filled button per view" (`docs/DESIGN.md` → Neutrals) marks the primary action. | Give the fill back to the view's task. Vehicle view: `class="link-btn"` on the "Ver linha" `RouteLink` (the existing underlined link style). Início: `class="btn btn-quiet"` on `LocateButton` when it renders inside `HomeView` (keep `btn` on the Perto view, where locating is the only action). No new token. |
| P2 (F6, slop pattern) | One dashed tag for four meanings | `src/ui/views/StopView.tsx:184-191` (`tag-planned` with "sem conexão" / "dados atrasados" over live rows), `LineView.tsx:289`, `StopView.tsx:256` ("programadas"), `src/ui/styles/app.css:1233-1247`, `app.css:1302-1305` (`tag-probable` identical) | Source only (no screenshot has a stale, offline or provável stop). The dashed box is the timetable cue (`docs/DESIGN.md` → "Honesty before polish"); here it also labels delayed live rows and inferred lines. Words still differ, so this is not a P0. | Mark the kind of evidence beside a section or row. | Keep the dashed tag for "programadas". Give the offline / stale live tag the live tag's shape in the warning colour: in `StopView.tsx:186-188` use `class="tag-live tag-warn"` and add `.tag-warn { color: var(--color-warn-text); }` (existing token). Leave `tag-probable` dashed; it sits next to the "~" and the dashed plate, which carry it. |
| P2 (F3, slop pattern) | Count restated in the next block | `src/ui/views/LineView.tsx:92-117` (facts "8 ônibus em operação"), `LineView.tsx:146-152` (per-direction counts), `LineView.tsx:178-180` (section title "Em operação 8") | Render: every `*-3-line`: "8 ônibus em operação", then "4" and "4", then "Em operação 8" within about 200 px. | Say how many buses the line has running. | Delete the `<span class="count">` in the "Em operação" title (`LineView.tsx:179`). The header already gives the total (and its offline / stale wording); the cards give the split. |
| P3 (F4, slop pattern) | Hint that restates the tab bar and the empty favourites line | `src/ui/views/Home.tsx:258-267` (MapScopeHint), `Home.tsx:128-131` (FavList empty hint) | Render: `*-1-home`: "Busque uma linha ou ponto, toque em Perto, ou marque linhas favoritas" sits above tabs named Buscar, Perto, Favoritos; on desktop the favourites section repeats "Marque a estrela…". On narrow the sentence fills the peek and is cut (`narrow-light-1-home`, `narrow-dark-1-home`). | Explain why the map is empty and how to fill it (documented in `surfaces.md` → Home). | Keep the documented hint and its first sentence. Cut the second sentence to "Ou marque linhas favoritas para vê-las aqui." (the tabs already name search and Perto). Copy change only; confirm with the owner since `surfaces.md` names all three paths. |
| P3 (F5, quality defect) | Toggle that reads as a plain action button | `src/ui/views/Home.tsx:273-290`, `src/ui/styles/app.css:310-319` | Render: `desktop-*-1-home`: "Economia de dados" is an outlined button like any other; its state is the word "Desligada." in the sentence below. Pressed state is the same grey as press feedback (`--color-bg-selected`). | Switch data saving on and off and show which it is. | Smallest correction in the existing system: render it with the `.seg-switch` pattern already used for "Estilo visual" (two radios "Desligada" / "Ligada") under the same "Uso de dados" title, and keep the hint for the cost. If the constant-name toggle rule (`rule/toggle-name`) must stay, question Q3. |
| P3 (F7, slop pattern) | Two focus rings on one field | `src/ui/styles/app.css:601-613` | Render: `*-2-search`: the field's border turns ink and a 3 px ink outline sits 2 px outside it, a heavy double frame in both themes. | Show that the field has focus. | Remove `.search:focus-within { border-color: var(--color-focus); }`; the project-wide 3 px ring (`app.css:610-613`) already marks focus. |
| P3 (F8, quality defect) | Dark basemap breaks the "quiet grey sheet" | `src/core/config.ts:18-19` (two upstream styles), `src/map/basemap.ts:83-100` (mutes colours and names only) | Render: dark only. Runways and taxiways draw as solid black bars darker than the ground (`phone-dark-3-line`, `phone-dark-7-offline`, `desktop-dark-1-home`, `desktop-dark-2-search`); place and street names switch to uppercase ("RUA IRAQUE", "CUIABÁ") while light shows "Rua Catar", "Cuiabá". | Background geography that recedes behind the line and buses. | In `muteStyle`, for named layers also set `'text-transform': 'none'` in `layout`; lift the dark aeroway fill to the road-casing grey (map engineer, `docs/DESIGN.md` → Map). No new token. |

Checked against round 1 (`r1-slop.md`, `r1-applied-*.md`):

- Bus marker reads as a car: applied, holds (`sprites-*.png`, every map render).
- Timetable cue stacked five times: applied in code (`StopView.tsx:269-281`, `LineView.tsx:306-317`); no render to confirm.
- Bus-chip tile in vehicle rows: applied, holds (`*-3-line`).
- Notice accent stripe: applied, holds (`*-7-offline`).
- Frame around line plates at a stop: applied, holds (`desktop-*-5-stop`).
- Buscar tab duplicates Início, and the live dot: rejected in round 1 with documented reasons (`surfaces.md` names four tabs; the dot now marks live and current data). Not re-raised.

## Questions for the owner

- Q1. The confidence bars (`src/ui/common.tsx:213-222`) still use the phone-signal glyph (round-1 question, unanswered). Riders may read it as the bus's signal strength. Keep, or say the level in words?
- Q2. "Lotação" and "N a bordo" render only with simulated data: the real feed sets `passengers: null` (`src/realtime/feed.ts:281`). Is a real source planned, or should the UI for it go until there is one? Not a removal; provenance is known and nothing fake ships.
- Q3. F5: does `rule/toggle-name` (constant name, state in `aria-pressed`) bind "Economia de dados" to a single button, or may it become the two-option switch "Estilo visual" already uses?
- Q4. F4 touches copy that `surfaces.md` fixes ("how to put buses on it (search, Perto, favourites)"). Shorten it, or keep the three paths?

## Not verified

- The running app: it does not load (Vite import error from `src/state/trip.ts`, outside this audit). Rows 57 and 58 are not audited; 20 items (40 rows) rest on source only.
- F1's cause: seen in 14 static captures across all three viewports and both themes, not reproduced live and not traced in code. It may be a timing effect of the capture script, but each shot waited 2.5 s after the eases.
- States with no screenshot: data saver on, stale feed, expired data, network error, Perto list, search empty and no-result, line with no live bus, the line stop list, the stop's planned section, every non-on-route vehicle state, provável and no-line plates, the off-route ring.
- `docs/design/r1/map/state-*.png` were not opened; the sprite sheets cover every sprite variant they draw.
- Contrast was not re-measured; `docs/design/review/r1-applied-system.md` measured 44 pairs and the tokens have not changed since.
- `src/ui/trip/`, `src/plan/`, `src/ui/styles/plan.css` and `vidro.css` are out of scope.

Single largest improvement: make the camera put the selected bus, stop or line inside the visible map (F1); after that, take the fill off "Ver linha" and off the locate button on Início, keeping it on the Perto view (F2).
