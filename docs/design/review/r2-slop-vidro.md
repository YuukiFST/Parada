# R2 AI-design-slop audit: Vidro

Date: 2026-12-05.
Style audited: Vidro (`data-style="vidro"`), light and dark. Padrão is out of scope except as the comparison in `docs/design/r2/compare/`.
Rule set: `.agents/skills/audit-ai-design-slop/SKILL.md` and its `BAU-ADAPTER.md`; `.agents/skills/no-ai-design-slop/SKILL.md`, `ARTICLE.md` (all ten sections and the clusters) and its `BAU-ADAPTER.md`.
Direction taken as convention: `AGENTS.md`, `docs/design/arquivo/DESIGN-TEMA-2.md`, `docs/design/review/vidro-implementation.md`.
Priorities follow `product-design` "Review output" through the audit adapter: P0 misleading truth, P1 material harm to comprehension, P2 repeated slop or inconsistency, P3 minor.
This is an audit: no file other than this one was changed.

## Verdict

Vidro reads as a designed material, not a generic glassmorphism coat, on the floating chrome in both themes and on the panes in dark.
In those places every glass layer has a job: the clamped backdrop carries text, the lit top-left rim and dark bottom-right band give the edge, and the map, the route line and the buses stay legible through the grab zone and the gaps.
None of the generic cluster is present: no purple or cyan gradients, no radial lights, no gradient text, no decorative grid, no glows on hover, no fake live cues.
Where it drifts is the frost-plate system.
`vidro.css:121` turns every direct child of `.panel-body` into a 24 px-radius plate by selector, not by content, so a wrapper around one button, a fieldset with a legend, a one-line hint and a data row each become a card inside the pane.
That catch-all is the root of six of the twelve findings: text flush with a plate edge, a legend outside its plate, a card around a single button, plates sliced flat at the scroll edges, a narrower text column, and plates that survive when the pane is opaque and have nothing left to protect text from.
In light, the pane over the pale basemap reads as a white sheet and the plates as faint boxes, so light Vidro shows mostly capsules plus nested containers: that is where it comes closest to a coat.
Remove first: exempt the non-text wrappers from the plate selector and drop the plate fill and edge whenever the pane is opaque.

## Coverage

Statuses: `audited: clean`, `audited: findings <ids>`, `not audited: <reason>`.
"Render" means a screenshot or a live render I looked at; "source" means read from CSS or TSX only.
Live renders came from a read-only Playwright probe against `http://localhost:5180/?fake=1` (no-results search, step-down levels 1 and 2, the filled button's hover rim, measured plate and text edges).

### Screens and states

| # | Screen or state | Theme | Evidence | Status |
| --- | --- | --- | --- | --- |
| 1 | Início, no favourites (peek) | light | render: `vidro-{phone,narrow,desktop}-light-1-home.png` | audited: findings V2, V6 |
| 2 | Início, no favourites (peek) | dark | render: `vidro-{phone,narrow,desktop}-dark-1-home.png` | audited: findings V2, V6, V7 |
| 3 | Início with favourites | light | render: `*-light-6-favorites.png`, `compare/phone-light-6-favorites.png` | audited: findings V2, V6, V12 |
| 4 | Início with favourites | dark | render: `*-dark-6-favorites.png` | audited: findings V2, V6, V7, V12 |
| 5 | Search with results, field focused | light | render: `*-light-2-search.png` | audited: findings V2, V6, V9 |
| 6 | Search with results, field focused | dark | render: `*-dark-2-search.png` | audited: findings V2, V6, V7, V9 |
| 7 | Search, no results | light | live render (probe) | audited: clean |
| 8 | Search, no results | dark | live render (probe) | audited: clean |
| 9 | Line view (direction selector, buses in operation) | light | render: `*-light-3-line.png`, `compare/edge-2x-sheet-corner-light.png` | audited: findings V2 |
| 10 | Line view | dark | render: `*-dark-3-line.png` | audited: findings V2, V8 |
| 11 | Vehicle view | light | render: `*-light-4-vehicle.png`; probe measurement | audited: findings V2, V3, V4, V6 |
| 12 | Vehicle view | dark | render: `*-dark-4-vehicle.png`; probe measurement | audited: findings V2, V3, V4, V6 |
| 13 | Stop view (arrivals, lines here) | light | render: `*-light-5-stop.png`, `compare/desktop-light-5-stop.png` | audited: findings V2, V6 |
| 14 | Stop view | dark | render: `*-dark-5-stop.png` | audited: findings V2, V6 |
| 15 | Offline | light | render: `*-light-7-offline.png` | audited: findings V1, V2 |
| 16 | Offline | dark | render: `*-dark-7-offline.png`, `compare/phone-dark-7-offline.png` | audited: findings V1, V2, V7 |
| 17 | Stale position ("posição antiga", "sem sinal há") | light | none | not audited: the fake fleet at the frozen 10:00 clock has no stale bus and I did not force one |
| 18 | Stale position | dark | none | not audited: same reason |
| 19 | Loading (first load, data pending) | light | none | not audited: no screenshot, and the dev server loads too fast to catch it without throttling |
| 20 | Loading | dark | none | not audited: same reason |
| 21 | Map failed to load (`.map-msg`) | light | source: `vidro.css:106-108`, `App.tsx:216` | audited: clean (opaque by design, card radius) |
| 22 | Map failed to load | dark | source: same | audited: clean |
| 23 | Timetable-only line ("programado", `Planned`) | light | none | not audited: every fake line is live at the frozen clock; not rendered |
| 24 | Timetable-only line | dark | none | not audited: same reason |
| 25 | Inferred line ("linha provável", "~") | light | none | not audited: no inferred bus in the fake fleet at the frozen clock |
| 26 | Inferred line | dark | none | not audited: same reason |

### Components

| # | Component | Theme | Evidence | Status |
| --- | --- | --- | --- | --- |
| 27 | Map layer read through and beside the glass | light | render: all 21 light shots, edge crop | audited: clean (see question 1) |
| 28 | Map layer read through and beside the glass | dark | render: all 21 dark shots | audited: clean |
| 29 | Status chip | light | render; `vidro.css:15-47`, `tokens.css:337-410` | audited: findings V10 |
| 30 | Status chip | dark | render; same | audited: findings V10 |
| 31 | Light/dark button | light | render; `vidro.css:97-103` | audited: findings V10 |
| 32 | Light/dark button | dark | render | audited: findings V10 |
| 33 | Style switch ("Estilo visual") | light | render: `desktop-light-1/6/7`; probe | audited: findings V4 |
| 34 | Style switch | dark | render: `desktop-dark-1/6/7` | audited: findings V4, V7 |
| 35 | Map controls (capsules, wells) | light | render; `compare/edge-2x-controls-light.png` | audited: findings V10, V11 |
| 36 | Map controls | dark | render; `compare/edge-2x-controls-dark.png` | audited: findings V10, V11 |
| 37 | Map attribution button | light | render | audited: findings V9 |
| 38 | Map attribution button | dark | render; corner crop | audited: findings V9 |
| 39 | Phone tab bar dock | light | render (phone, narrow) | audited: findings V10 |
| 40 | Phone tab bar dock | dark | render | audited: findings V7, V10 |
| 41 | Desktop tab row dock | light | render (desktop) | audited: clean |
| 42 | Desktop tab row dock | dark | render | audited: findings V7 |
| 43 | Sheet pane with grabber (phone, narrow) | light | render; edge crop | audited: findings V2 |
| 44 | Sheet pane with grabber | dark | render; edge crop | audited: findings V2 |
| 45 | Side panel (desktop) | light | render | audited: findings V2 |
| 46 | Side panel | dark | render | audited: findings V2 |
| 47 | Frost plates | light | render; probe; `vidro.css:121-164` | audited: findings V2, V3, V5, V6 |
| 48 | Frost plates | dark | render; probe | audited: findings V2, V3, V5, V6 |
| 49 | Search field | light | render; `vidro.css:169-174` | audited: clean |
| 50 | Search field | dark | render | audited: clean |
| 51 | Search result rows | light | render; `padrao-narrow-light-2-search.png` | audited: findings V6 |
| 52 | Search result rows | dark | render | audited: findings V6 |
| 53 | Data-saver controls ("Uso de dados") | light | render: `desktop-light-1/6/7` | audited: clean |
| 54 | Data-saver controls | dark | render | audited: clean |
| 55 | Filled button ("Ver pontos perto de mim", "Ver linha") | light | render | audited: clean |
| 56 | Filled button | dark | render; probe hover | audited: findings V7 |
| 57 | Direction selector dock | light | render | audited: clean |
| 58 | Direction selector dock | dark | render | audited: findings V8 |
| 59 | Vehicle rows ("Em operação") | light | render | audited: clean |
| 60 | Vehicle rows | dark | render | audited: clean |
| 61 | Stop list ("Próximos pontos" timeline) | light | render: `desktop-light-4-vehicle.png` | audited: clean |
| 62 | Stop list | dark | render | audited: clean |
| 63 | Arrival rows with confidence bars | light | render; `compare/desktop-light-5-stop.png` | audited: findings V6 |
| 64 | Arrival rows | dark | render | audited: findings V6 |
| 65 | Line plate badge | light | render | audited: clean |
| 66 | Line plate badge | dark | render | audited: clean |
| 67 | Tags (rendered: "ao vivo"; "programado" and "linha provável" by source only) | light | render; `vidro.css:152-154` | audited: clean |
| 68 | Tags | dark | render | audited: clean |
| 69 | Warning text and state notes | light | render (offline) | audited: findings V1 |
| 70 | Warning text and state notes | dark | render | audited: findings V1 |
| 71 | "Seguir no mapa" follow button | light | render; probe | audited: findings V4 |
| 72 | "Seguir no mapa" follow button | dark | render; probe | audited: findings V4 |
| 73 | Vehicle facts row (Posição, Velocidade, Lotação) | light | render; probe | audited: findings V3 |
| 74 | Vehicle facts row | dark | render; probe | audited: findings V3 |
| 75 | Press module (scale, contact highlight, release wave, travelling rim) | light | source: `vidro.css:244-333`, `src/ui/vidro.ts` | audited: clean |
| 76 | Press module | dark | source; probe hover render of the rim | audited: clean |
| 77 | Hint paragraphs | light | render | audited: findings V12 |
| 78 | Hint paragraphs | dark | render | audited: findings V12 |
| 79 | Map message (`.map-msg`) | light | source | audited: clean |
| 80 | Map message | dark | source | audited: clean |

### Fallback states

| # | Fallback | Theme | Evidence | Status |
| --- | --- | --- | --- | --- |
| 81 | Reduced transparency | light | render: `before/fallback-opaque/vidro-phone-light-*.png` (7) | audited: findings V5 |
| 82 | Reduced transparency | dark | render: `fallback-opaque/vidro-phone-dark-*.png` (7) | audited: findings V5 |
| 83 | More contrast | light | source: same token block as row 81 (`tokens.css:526-537`) | audited: findings V5 |
| 84 | More contrast | dark | source | audited: findings V5 |
| 85 | Forced colours | light | source: `vidro.css:338-353`, `tokens.css:526`; `r2/a11y-modes.txt` | audited: clean (box shadows are dropped in forced colours, so plates draw no edge) |
| 86 | Forced colours | dark | source; `a11y-modes.txt` | audited: clean |
| 87 | No `backdrop-filter` support | light | source: `tokens.css:538-549` | audited: findings V5 |
| 88 | No `backdrop-filter` support | dark | source | audited: findings V5 |
| 89 | Step-down level 1 (slow phone) | light | live render (probe, `data-glass="1"`); `vidro.css:55-59`, `tokens.css:550-560` | audited: findings V5, V11 |
| 90 | Step-down level 1 | dark | live render (probe) | audited: findings V5, V11 |
| 91 | Step-down level 2 | light | live render (probe, `data-glass="2"`) | audited: findings V5 |
| 92 | Step-down level 2 | dark | live render (probe) | audited: findings V5 |
| 93 | Reduced motion | light | source: `app.css:1164-1170`, `tokens.css:566-570`, `vidro.ts`; `a11y-modes.txt` | audited: clean |
| 94 | Reduced motion | dark | source; `a11y-modes.txt` | audited: clean |

### Totals

- Rows listed: 94. Rows audited: 86. Coverage: **91.5 %** (86 / 94).
- Not audited (8): stale position, loading, timetable-only line and inferred line, each in light and dark. All four are honesty-cue states, so they are the gap that matters most (see "Not verified").
- Of the 86 audited rows, 13 were judged from source only or source plus a text log (map error, map message, forced colours, more contrast, no-backdrop-filter, reduced motion, press module in light); the other 73 were rendered.
- So for Vidro the answer to "did the anti-slop skill run on 100 % of the UI" is no: 91.5 % of the listed surface, with every main screen covered in both themes and the four honesty states not.

## Catalog walk (`ARTICLE.md`)

1. **Product and direction:** applies. Vidro has one thesis (glass over the moving map) and inherits Padrão's type, colour and honesty cues. No unrelated style lanes. Found: light Vidro barely shows its own direction (verdict, question 2).
2. **Composition, layout, space:** applies. Found: content sliced at the scroll edges (V2), text flush with its container (V3), narrower measure and lost peek height (V6), a ghosted control through the pane (V9). No accidental overlap of text and controls.
3. **Containers, cards, shape:** applies, and is the main source of findings. Cards nested without hierarchy: plate around one button, dock inside plate inside pane (V4), plates on an opaque pane (V5), one-line hint in its own container (V12). Radii stay in one family; plate radius 24 inside a 24 px pane at a 12 px inset is not concentric (`rule/nested-radii`), folded into V5/V6 as low impact. No accent stripe, no border plus diffuse shadow on the same edge except the chrome (V10).
4. **Typography and hierarchy:** applies lightly; type is unchanged from Padrão by spec. Found: the "Estilo visual" legend detached from its group (V4). No eyebrows, gradient text, tracking or monospace decoration added by Vidro.
5. **Colour, lighting, material:** applies in full. Glass has a real foreground/background relationship everywhere it is used. Neutral hues only, no purple/cyan, no radial lights, no glow on hover. Found: stacking beyond the adapter's layer list on chrome (V10), a white glow added to the selected direction's ring (V8), the dark accent face used for both selection and primary action (V7). Dark is a tonal system, not black plus neon. Status is never colour-only.
6. **Imagery, illustration, icons:** mostly does not apply (no imagery). Icons unchanged; wells are documented. Nothing found beyond V10.
7. **Components, states, interaction:** applies. Found: selected state looks like the primary action in dark (V7). Active tab, focus ring, selected direction and pressed states all exist. No fake live dot. Focus ring unchanged (3 px `--color-focus`) and distinct from the blue direction ring.
8. **Motion and scroll:** applies. Press scale, contact highlight and release wave explain the press; the travelling rim runs only under fine-pointer hover or keyboard focus on one button, and everything stops under reduced motion (global `animation: none`). Nothing found.
9. **Copy, proof, page structure:** mostly does not apply (Vidro changes no copy). "Fake proof" in Baú's sense (live cues without live data): none added. Nothing found.
10. **Quality, accessibility, production:** applies. Found: the offline explanation clipped at the default peek (V1). Contrast was measured by the builder (`r2/contrast.txt`) and not re-measured here.
- **High-signal clusters:** "Card apocalypse" is partly present (plates on every block, a dock in a plate, a plate around a button), from one selector. "Generic AI SaaS", "Motion theater", "Fake sophistication" and "Polish before truth" are absent.

## Findings

Ranked by rider impact. Each was run through the removal test; candidates that passed it are listed after the table.

| Severity | Pattern | Location | Evidence | Job it claims | Removal or smallest correction |
| --- | --- | --- | --- | --- | --- |
| P1 | **Honesty note clipped by plate spacing** (V1). The offline note's last line, "as posições ao vivo precisam de internet", is cut mid-glyph at the default peek in Vidro only; Padrão shows it whole. | `src/ui/styles/vidro.css:121-128` (plate `margin-block`, `padding-block`) applied to the note | `compare/phone-dark-7-offline.png`; `vidro-{phone,narrow}-{light,dark}-7-offline.png` (render) | None of its own: the note already has its own fill and radius (`vidro.css:160-164`), the plate rule only adds spacing and an edge | Exempt notes that carry their own fill from the plate selector: add `.state-note` to the `:not()` list at `vidro.css:121`. The note keeps its inner-glass face and returns to Padrão's position. |
| P2 | **Plate measure tax** (V6). Plates add a 12 px inset on both sides on top of each block's own 16 px margin, so every text column loses about 24 px and every block gains about 12 px of height. | `vidro.css:121-128` | `before/vidro-narrow-*-2-search.png` vs `padrao-narrow-light-2-search.png` ("Av. Fernando Corrêa, 1000" wraps only in Vidro); `compare/desktop-light-5-stop.png` ("12 a bordo" drops to its own line, five arrivals take about 25 % more height); `compare/phone-light-6-favorites.png` (the favourites list is pushed under the tab bar at peek) (render) | Frames the plate so text never sits on bare glass | Keep the plate, give back the width: inside a plate, let the block's own inline margin become `--space-3` (one scoped rule, e.g. `.panel-body > * > :is(.section-title, .row, .facts)`), so text sits about 24 px from the pane edge instead of 28 to 40. Measure the peek again after. |
| P2 | **Plates sliced flat at the scroll edges** (V2). The scroll area cuts plates with a straight line, leaving square plate corners and half-visible controls (back-button arcs, the top of the line plate). | `.panel-body` overflow (`app.css:458-464`) with plates from `vidro.css:121` | `vidro-phone-*-5-stop.png` (top arcs at y≈780), `vidro-narrow-*-4-vehicle.png` (half line plate), the bottom edge of every phone and narrow shot (render) | None: an artefact of a container meeting a scroll clip | Removal is not possible without losing the scroll. Smallest correction: a `--space-3` mask fade on the Vidro scroll area's top and bottom edges, which reads as the plate passing under glass instead of being cut. This adds an effect, so it is question 3 for the owner. |
| P2 | **Selected state wears the primary-action face in dark** (V7). The selected tab, the chosen style and the view's filled button are the same white raised pill (`--color-accent-solid` with `--pill-glow`), so three equal pills compete and the current tab reads as a button to press. | `vidro.css:184-190` with `--pale: initial` at `tokens.css:453` and its `[data-theme=dark]` twin; filled button `vidro.css:215-223` | `vidro-desktop-dark-1-home.png`, `-6-favorites.png`, `-7-offline.png`; `vidro-phone-dark-1-home.png` (render) | Selected: "this is where you are". Filled button: "the one action" | Keep the pale pill for the filled button only. Give dark selected segments a quieter raised face from the existing scale (e.g. `--opaque-selected` with primary text and `--pill-glow`) and re-run `r2/contrast.mjs` on the pair. The builder chose the accent plate for 14.62:1, so this is also question 4. |
| P2 | **Text flush with the plate edge** (V3). The vehicle facts row sits at 0 px from its plate's left edge: plate left 21 px, "Posição" left 21 px, `padding-inline: 0`. Other plates put text 24 px in, the hint `<p>` 12 px in, so insets drift between plates. | `vidro.css:121-128` overrides `.facts` margin (`app.css:1065-1070`) and adds no inline padding; hint padding `vidro.css:141-143` | `vidro-desktop-*-4-vehicle.png` ("Posição" at x≈39 against the plate at x≈40), `vidro-phone-*-4-vehicle.png` (render); probe measurement (live) | None: a missing inset | Add `padding-inline: var(--space-3)` to `.facts` under Vidro, and give the hint plate the same inset as section plates so all plate text aligns on one line. |
| P2 | **Plate rule applied by selector, not by content** (V4). The `.follow` wrapper becomes a plate whose only content is a capsule button (a card around a button). The `.style-pick` fieldset becomes a plate whose `<legend>` "Estilo visual" renders above the plate's fill, on bare glass, with the sunken dock nested inside (dock in plate in pane). | `vidro.css:121`; `src/ui/views/VehicleView.tsx:200-210` (`.follow`); `src/ui/views/Home.tsx:325-342` (`.style-pick`) | `vidro-*-4-vehicle.png` ("Seguir no mapa" inside a plate); `vidro-desktop-*-1-home.png`, `-6-`, `-7-` (legend at y≈1010 above the plate) (render); probe: `.follow` background is the frost fill | Plate: put text on a lighter face. Neither wrapper has text of its own outside a control that already has a face | Add `.follow` to the `:not()` list and extend the quiet-button frost rule (`vidro.css:134-140`) to `.follow > .btn-quiet`. For `.style-pick`, make the legend part of the plate's content box (`float: inline-start; inline-size: 100%` on the legend) so the label sits on the plate it names. |
| P2 | **Plates survive when the pane turns opaque** (V5). Under reduced transparency, more contrast, no `backdrop-filter`, and step-down levels 1 and 2, the pane is opaque but every plate keeps its fill, hairline and contact shadow: cards inside a card, with no glass left to protect text from. | `tokens.css:526-537`, `:538-549`, `:550-563` (fallbacks set the pane opaque but not `--frost` / `--frost-edge`) | `before/fallback-opaque/vidro-phone-*-3-line.png`, `-4-vehicle.png` (render); probe `data-glass` 1 and 2 (live) | Legibility over bare glass, which no longer exists here | In the same three blocks, set `--frost: transparent` and `--frost-edge: none`. The plates' spacing stays, so the layout does not jump; the nested edges go. |
| P3 | **Glow on the selected direction duplicates its ring** (V8). The chosen direction carries the 2 px direction ring plus `--pill-glow` (a white top line, a 10 px inner white glow and a drop shadow); in dark this reads as a halo. | `vidro.css:207-213` | `vidro-phone-dark-3-line.png`, `vidro-narrow-dark-3-line.png`, `vidro-desktop-dark-3-line.png` (render) | Selected state | Remove `var(--pill-glow)` from `.segmented button[aria-pressed='true']`; the direction ring and kicker already carry the selection, as in Padrão. |
| P3 | **Map attribution ghosts through the pane** (V9). With the sheet expanded, the MapLibre "i" button under it shows through the glass as a blurred disc at the sheet's top-right; beside the glass chrome it is also the one solid, non-glass control. | `app.css:150-155` (attribution control) under `.sheet` glass | `vidro-phone-{light,dark}-2-search.png` (crop of x 620-780, y 110-250) (render) | None: the pane shows the map, but this is a control, not map content | Hide the attribution control while the sheet covers it, or place it above the sheet; it then stays reachable and stops ghosting. |
| P3 | **Chrome stacks more layers than the adapter allows** (V10). The adapter allows a floating control fill, blur, one rim, one top highlight, one shadow. Chrome carries fill plus sheen (light), a three-part inset highlight (top line, inner glow, bottom line), a ring with its own filter and a five-layer shadow; each map button adds a well with its own hairline ring inside the ringed capsule. | `tokens.css:356` (`--glass-sheen`), `:367-369` (`--glass-highlight`), `:386-391` (`--well` hairline stop), `:407-411` (`--shadow-menu`) | `compare/edge-2x-controls-{light,dark}.png`, every shot's top bar (render) | Thickness and float | Drop the well's hairline stop (67-71 %) and the light highlight's `inset 0 -1px 0` bottom line: both repeat the capsule ring's edge. Low impact; leave the rest. |
| P3 | **Step-down level 1 splits the chrome** (V11). The comment and spec say level 1 keeps an 8 px blur on the chrome, but `vidro.css` makes only the map controls opaque at level 1 while the chip and tab bar stay glass. | `vidro.css:54-59` vs `tokens.css:550-551` and `docs/design/arquivo/DESIGN-TEMA-2.md` line 295 | Source; probe `data-glass="1"` render | Save frame time on the control that moves with the sheet | Make code and spec say the same thing: either the controls keep the 8 px blur at level 1 like the rest of the chrome, or the spec records that they go opaque first. |
| P3 | **One-line hint in its own container** (V12). "No mapa: os ônibus das suas linhas favoritas." gets a full plate; at one line and 24 px radius it reads as a field or a pill. | `vidro.css:121`, `vidro.css:141-143`; `src/ui/views/Home.tsx:261`, `:283` | `vidro-{phone,desktop}-*-6-favorites.png`, `vidro-desktop-*-7-offline.png` (render) | Legibility over glass | Render the hint as the first line of the next plate ("Favoritos") instead of its own; removing the plate alone would leave text on bare glass. |

Candidates that passed the removal test and stay: the clamped chrome body; the pane's lit ring and depth; the bare glass in the grab zone and gaps (it is the material's stated job); the inner glass under tags and warning text (contrast); the search field's sunken dock; the pale icon wells' fill; the filled button's raised face and its hover/focus rim; press scale, contact highlight and release wave; the opaque map message; capsule shapes.

The single change with the largest effect: narrow the plate selector at `vidro.css:121` to blocks that actually hold text (exempt `.state-note`, `.follow`, `.style-pick`), and turn plates off when the pane is opaque. That clears V1, V4 and V5 and most of the nesting the verdict describes.

## Questions for the owner

1. **Route bleed in the grab zone.** Through the pane, the route line becomes soft blue and orange patches (`compare/edge-2x-sheet-corner-light.png`, `vidro-narrow-dark-3-line.png`). It is the map showing through, as specified, but on the sheet it reads more like a coloured glow than a road. Keep as is?
2. **Light Vidro.** Over the pale basemap the light pane reads as a white sheet and the plates as faint boxes (`compare/phone-light-6-favorites.png`). Is "frosted white with capsules" the intended light reading, or should light Vidro show more of the material? This audit does not prescribe a direction change.
3. **Scroll-edge fade (V2).** The smallest fix for sliced plates adds an edge fade. Acceptable as part of the glass direction, or would you rather accept the cut?
4. **Dark selected segments (V7).** Accept a quieter face for selected tab and style in dark, given the builder picked the white accent plate for contrast?
5. **Selected stop and bus half under the side panel** (`compare/desktop-light-5-stop.png`, `vidro-desktop-*-4-vehicle.png`). Seen in both styles, so not a Vidro finding; it is camera padding. Worth a separate ticket?

## Not verified

- Stale position, loading, timetable-only and inferred-line states in Vidro (8 coverage rows). These carry the honesty cues `AGENTS.md` ranks first, so a P0 there cannot be ruled out by this audit.
- Contrast: not re-measured; I relied on `docs/design/r2/contrast.txt` and saw no text that looked under target.
- Forced colours, more contrast and no-`backdrop-filter` were judged from source and `a11y-modes.txt`, not rendered.
- The press module's contact highlight and release wave were read from source; only the hover rim was rendered.
- Safari, a real low-end phone, a screen reader and sunlight glare (the same gaps `vidro-implementation.md` lists).
- The narrow (320 × 640) and desktop fallback-opaque renders: only the phone fallback set exists.
- The app was mid-change by another engineer (trip planning under `src/ui/trip/`, `src/plan/`, `plan.css`); those files were left out and nothing in this report depends on them.
