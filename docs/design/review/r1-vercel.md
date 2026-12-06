# R1: Vercel review (Web Interface Guidelines, designer guidance, Geist)

Scope: the scope files and 17 components in `CONTEXT.md`, checked against the Web Interface Guidelines (`.agents/skills/web-design-guidelines/references/command.md` plus the full page `design_guidelines.raw`), the designer guidance (`design.md.raw`, product-applicable judgment only) and the Geist pages (colors, typography, materials, grid).
Evidence: source lines, plus screenshots in `docs/design/after/` (real-phone-light-3-line, real-desktop-light-3-line, real-phone-dark-5-stop, fake-narrow-light-4-vehicle, real-phone-light-7-offline, real-narrow-light-1-home). The preview was not opened.
Project docs read: `docs/DESIGN.md`. Severity follows "Evidence, not taste" and "Rank by user impact" (better-interface).
Owner decision received mid-review: Baú adopts Geist, and Vercel wins where references disagree. See "Geist adoption" below.

| Severity | Location | Before | After | Why (Vercel rule and source file) |
| --- | --- | --- | --- | --- |
| HIGH | `src/map/controller.ts:598-617`, `src/state/search.ts:5`, `src/map/layers.ts:76` | A bus with no line (`u=1`, grey, labelled by fleet number) opens only by tapping it on the map. Search returns only `line` and `stop`, and no list in the panel shows unlined buses. Keyboard and screen-reader users cannot reach that vehicle view. | Add a `vehicle` result kind to `search()` that matches `fix.prefixo` ("Carro 4125"), shown as a `.row` with `IconBus`. Every bus on the map is then reachable from the search field. | "Keyboard works everywhere" and "Gestures have alternatives" (design_guidelines, Interactions). Escalation trigger: a path reachable by pointer but not by keyboard. |
| HIGH | `src/map/layers.ts:81`, `src/map/controller.ts:294-298`, `src/map/controller.ts:60` (`LABEL_ZOOM = 12.5`) | On the home map, with no line selected, every bus is painted IDA blue or VOLTA orange and carries no label below zoom 12.5 (real-narrow-light-1-home, real-phone-light-7-offline). Blue and orange mean the direction of 100+ unrelated lines, and colour is the only cue. This also breaks DESIGN.md's thesis that the only saturated things are the rider's line and its buses. | `c: unassigned ? 'none' : lineId ? dirKey(vehicleSentido(net, v)) : 'unico'`: buses render in ink until a line is selected, and the direction hues appear only where that direction is on screen. | "Redundant status cues. Don't rely on color alone" (design_guidelines, Content). "Design in monochrome. Use color only when it adds significant meaning" (design.md, Color). Trigger: meaning carried by colour alone. |
| HIGH | `src/ui/styles/app.css:945-948` | `.tag-live` is `--color-live` `#1b7f45` on `--color-bg-hover` `#eef0f2`, which measures 4.41:1 (light) for 12 px text and fails 4.5:1. Dark measures 6.49:1 and passes. | `.tag-live { background: transparent; border: 1px solid var(--color-border); }` gives 5.04:1 on the surface. | "Minimum contrast" (design_guidelines, Design). Trigger: text contrast below its required ratio. |
| MEDIUM | `src/ui/App.tsx:183-200`, `src/ui/common.tsx:46-56`, `src/state/router.ts:126-143` | Activating a row calls `navigate()`, which swaps the whole view subtree. The focused button unmounts, so focus falls to `<body>`. Back does the same, and keyboard and switch users start again from the top. | Give the view `<h2>` `tabIndex={-1}` and focus it in a `useLayoutEffect` keyed on the route in `PanelContent`. On `popstate`, return focus to the row whose `data-id` matches the previous route when it exists. | "Manage focus. Move & return focus according to the WAI-ARIA Patterns" (design_guidelines, Interactions). |
| MEDIUM | `src/ui/common.tsx:234-241`, `src/ui/views/Home.tsx:66-87,112-124,165-178`, `src/ui/views/LineView.tsx:171-175,307-311`, `src/ui/views/StopView.tsx:419-426,506-511,544-548`, `src/ui/views/VehicleView.tsx:110-116,140-145`, `src/ui/App.tsx:293-303` | Every navigation to a line, stop, vehicle or tab is a `<button onClick={navigate}>`, though each route already has a URL (`?linha=`, stop, vehicle). On desktop, Ctrl or middle-click, "open in new tab" and "copy link" do nothing. | Export `href()` from `router.ts`, render rows and tabs as `<a class="row" href={href(r)} onClick={(e) => { if (e.metaKey \|\| e.ctrlKey \|\| e.shiftKey \|\| e.button) return; e.preventDefault(); navigate(r); }}>`. `.row` styles already reset the look; add `color: inherit; text-decoration: none`. | "Links are links. Never substitute with `<button>` for navigational links" (design_guidelines, Interactions). The anti-pattern "Inline onClick navigation without `<a>`". |
| MEDIUM | `src/map/basemap.ts:73-83` | Basemap labels render in English in a pt-BR app: "Marechal Rondon Airport", "Cuiabá River" (real-desktop-light-3-line). `muteStyle` rewrites only `paint`. | In `muteStyle`, also map every symbol layer's `layout['text-field']` to `['coalesce', ['get', 'name:pt'], ['get', 'name']]`. | "Locale-aware formats" (design_guidelines, Content), adapted here from formats to the map's language. Riders read place names to orient themselves. |
| MEDIUM | `src/ui/App.tsx:309-325`, `src/ui/views/Home.tsx:213-220`, `src/ui/Panel.tsx:367` | No `<h1>` anywhere and no skip link. Home's headings start at `<h3>` with no `<h2>` above them. On desktop, keyboard users tab through the status chip and theme switch before reaching the panel. | `<h1 class="sr-only">Baú: ônibus ao vivo</h1>` and `<a class="sr-only skip" href="#painel">Ir para o painel</a>` first in `App`. Add `id="painel" tabIndex={-1}` on the panel and `<h2 class="sr-only">Início</h2>` in `HomeView`. The skip link shows on `:focus` with `position: fixed; top: var(--edge)`. | "Headings & skip link. Hierarchical `<h1–h6>` & a 'Skip to content' link" (design_guidelines, Content). |
| MEDIUM | `src/ui/styles/app.css:416-425` | The sheet's drag and tap target `.grabber` is 24 px tall across the width. It is the only handle for the phone's main gesture (snap cycling). | `.grabber { height: var(--hit); }`, and drop `.search`'s 4 px top margin to recover part of the height. The visual pill stays 36x5. | "Match visual & hit targets… On mobile, the minimum size is 44px" (design_guidelines, Interactions). |
| LOW | `index.html:10`, `src/state/router.ts:126-137` | `<title>Baú</title>` never changes. Every history entry, shared tab and screen-reader page change reads "Baú". | In `navigate()` and `applyLocation()`, set `document.title` to "609B Altos do Pq / Estação Alencastro · Baú", the stop name or "Carro 4091". Leave it "Baú" on the tabs. | "Accurate page titles. `<title>` reflects the current context" (design_guidelines, Content). |
| LOW | `src/state/router.ts:81-93` | The Buscar, Perto and Favoritos tabs and the typed query encode as `{ kind: 'none' }`. A refresh or shared link in search loses the query and returns to Início. | Add `?busca=<q>` (replace on input) and `?aba=perto\|favoritos` to `toUrlRoute`/`fromUrlRoute`. | "URL as state" and "Deep-link everything… anytime useState is used" (design_guidelines, Interactions). |
| LOW | `src/state/format.ts:38-40,45-46,52,62`, `src/state/time.ts:40-50`, `src/ui/views/LineView.tsx:75` | Hand-rolled formats (`toFixed(1).replace('.', ',')`, `padStart` clock, `dd/mm/yyyy` slicing) and plain spaces in "12 s", "3 min", "1,2 km", "22 km/h", "~48 min". A wrap can split a number from its unit. | Module-level `new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })` and `Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' })` for the date. Join number and unit with `' '`. | "Locale-aware formats" and "Non-breaking spaces for glued terms" (design_guidelines, Content). "Separate numbers & units with a space… non-breaking" (Copywriting). |
| LOW | `src/ui/views/LineView.tsx:85-88`, `src/ui/styles/app.css:507-511` | `.facts-line` is `inline-flex; align-items: center`. When the facts wrap, the live dot centres against the whole two-line block and sits alone to its left (real-phone-light-3-line, real-desktop-light-3-line; builder weak point 4 confirmed). | `.facts-line { display: inline; }` and `.live-dot { display: inline-block; vertical-align: 0.1em; margin-right: var(--space-1); }`. The dot then sits on the first line. | "Deliberate alignment" and "Balance contrast in lockups" (design_guidelines, Layout). |
| LOW | `src/ui/views/LineView.tsx:164-168,192-199` | Each vehicle row repeats "para <headsign>" next to the DirTag, which the direction selector above already states. Peer rows wrap differently (Carro 4091 takes 3 lines, Carro 4104 takes 2; real-phone-light-3-line). | When `tj` is set, show `DirTag` and the age only, and keep `where` text for "Fora do trajeto" and "Trajeto não cadastrado". | "Keep one evidence home for each claim" and "Equivalent peers share… value positions" (design.md, Frame and Typography). |
| LOW | `src/ui/App.tsx:75,80` | The tracked-bus count and the meaning of the age exist only in `title` tooltips, which touch and keyboard users never see. | Move the count into the panel (Home "N ônibus ao vivo agora"), or drop it. Keep the visible age. | "Inline help first. Use tooltips as a last resort" (design_guidelines, Content). |
| LOW | `src/ui/styles/app.css:867-870`, `src/ui/styles/tokens.css:108,163` | `.btn:hover` moves the fill from ink to `--gray-700` (white text drops from 17.61:1 to 9.81:1). Dark goes mist to pale. Hover is less prominent than rest. | Light `--color-accent-solid-hover: var(--gray-1000)`. Dark `--color-accent-solid-hover: var(--gray-0)`. | "Interactions increase contrast. :hover, :active, :focus have more contrast than rest state" (design_guidelines, Design). |
| LOW | `src/ui/views/VehicleView.tsx:85` | "A MTU não informou a linha deste ônibus; estimamos pela rota que ele está fazendo." | "A MTU não informou a linha deste ônibus. A linha mostrada é estimada pela rota que ele faz." | "Write in second person. Avoid first person" (Copywriting). |
| LOW | `src/ui/views/Home.tsx:31` | `placeholder="Linha ou ponto"` | `placeholder="Ex.: 609B ou Alencastro…"` | "Placeholders signal emptiness. End with an ellipsis" and "Placeholder value… an example value or pattern" (design_guidelines, Forms). |
| LOW | `src/ui/styles/app.css:240,296-297,402-403` | Only top and bottom safe-area insets are applied. In landscape on a notched phone, the nav bar, sheet and map controls sit `--edge` from a screen side the notch covers. | `left: calc(var(--edge) + env(safe-area-inset-left))` and the matching `right:` on `.nav`, `.sheet` and `.map-controls`. | "Respect safe areas" (design_guidelines, Layout). |
| LOW | `index.html:3-11` | No `preconnect` for `https://tiles.openfreemap.org` or `https://zn5.sinopticoplus.com`. Both are fetched after JS boots. The static `theme-color` is `#ffffff` until `startTheme` runs, so dark-mode users see a white browser bar on first paint. | `<link rel="preconnect" href="https://tiles.openfreemap.org" crossorigin>` and the same for the API origin. A second `<meta name="theme-color" content="#1c1e21" media="(prefers-color-scheme: dark)">`. | "Preconnect to origins" (Performance). "Browser UI matches your background" (Design). |
| LOW | `src/ui/common.tsx:100-106`, `src/ui/views/LineView.tsx:184`, `src/ui/views/StopView.tsx:404` | Line numbers, fleet numbers ("Carro 4091") and upstream proper names (stops, headsigns) are open to browser auto-translate ("Papelaria Grafite", "Estação Alencastro"). | `translate="no"` on `.badge`, the fleet-number span, `view-title h2` for stops, and `row-main` names. | "Shield verbatim content from translation" (design_guidelines, Content). |
| LOW | `src/ui/views/LineView.tsx:196-198`, `src/ui/views/VehicleView.tsx:92` | Ticking ages ("posição há 35 s", Posição `dd`) render in proportional figures, so the row text shifts each second. | Wrap the age in `<span class="num">`. Add `class="num"` on the Posição `dd`. | "Tabular numbers for comparisons" (design_guidelines, Content). |
| LOW | `src/ui/styles/app.css:367-373` | The side panel (radius 24) holds the tab row at a 12 px inset with radius 16, which is not concentric (24 − 12 = 12). | `.panel.side .nav { border-radius: var(--radius-md); }` | "Nested radii. Child radius ≤ parent radius & concentric" (design_guidelines, Design). |

Conflicts:
- "Desktop rubber-banding: `overscroll-behavior: none` on `<html>` inside `@media (pointer: fine)`; keep coarse-pointer defaults for pull-to-refresh" (`app.css:13` sets `overscroll-behavior: none` on `body` for every pointer) versus map-first layout: on a full-screen map, pull-to-refresh would fight a downward pan. Keep the product choice.
- "Headings & buttons use Title Case (Chicago)" (Vercel-specific copywriting) versus pt-BR, where sentence case is the norm and DESIGN.md mandates it. Keep sentence case.
- "On pages, light and dark themes are implicit; do not add a visible switcher" (design.md, Color) versus riders outdoors in sun and at night stops (DESIGN.md thesis). That rule is written for Vercel documents. Keep the theme switch.
- "Preload fonts / Subset fonts" now applies with Geist, versus DESIGN.md "no font download, first load on mobile data". The owner has decided for Geist. Residual cost: woff2 bytes on first load, to be measured by `pnpm perf --check`. The entry JS budget (45 kB gzip) is unaffected because fonts are not JS.
- Geist on the map versus MapLibre: map labels (bus line numbers, stop names) use OpenFreeMap's Noto glyph PBFs. Geist on the map needs self-hosted SDF glyph ranges, which means extra bytes and a separate build step. Keep Noto on the map unless the owner wants that cost.
- "Large lists (>50): virtualize" versus Preact re-rendering every clock tick: `content-visibility: auto` on `.timeline li` would help the frame budget, but see Not verified for whether any list exceeds 50.

Not verified:
- Whether a focused row in the phone sheet (peek or half snap) scrolls into a part of `.panel-body`'s scrollport that sits off-screen or under the fixed nav bar ("Sticky… overlays never cover the focused element"). This needs a keyboard walk in the preview at http://127.0.0.1:5180/, which was not run.
- Loading flicker ("Minimum loading-state duration"): `Loading` has no show-delay (`common.tsx:220-227`), but no flicker was observed.
- Stop lists over 50 items (virtualization rule): only a 48-stop line was seen. `SEARCH_LIMIT` was not checked.
- Scroll position persisting on Back, 200% zoom, iOS Low Power Mode and Safari, Windows scrollbars, real devices.
- APCA contrast (the guidelines prefer APCA over WCAG 2): only WCAG 2 ratios were computed (tag-live, btn hover).
- The MapLibre attribution (i) button's hit size (a library control).

Components:
1. App shell and floating chrome: `src/ui/App.tsx:183-200` (focus), `src/ui/App.tsx:309-325` (h1/skip), `index.html:10` (title), `index.html:3-11` (preconnect/theme-color)
2. Status chip: `src/ui/App.tsx:75,80`
3. Theme switch: clean (conflict noted)
4. Map controls: `src/ui/styles/app.css:240,296-297,402-403`
5. Tab bar / segmented navigation: `src/ui/App.tsx:293-303` (links), `src/state/router.ts:81-93` (URL), `src/ui/styles/app.css:367-373` (radii)
6. Panel: `src/ui/styles/app.css:416-425` (grabber), `src/ui/styles/app.css:240,296-297,402-403` (safe areas)
7. Search field and results: `src/ui/views/Home.tsx:31`, `src/state/router.ts:81-93`, `src/state/search.ts:5`
8. Home: `src/ui/views/Home.tsx:213-220`, `src/ui/views/Home.tsx:66-87,112-124,165-178`
9. Line header and plate: `src/ui/views/LineView.tsx:85-88`, `src/ui/common.tsx:100-106`
10. Direction selector: clean
11. Vehicles in operation list: `src/ui/views/LineView.tsx:164-168,192-199`, `src/ui/views/LineView.tsx:196-198`, `src/ui/views/LineView.tsx:171-175`
12. Stop list with ETAs and scheduled times: `src/ui/views/LineView.tsx:307-311`, `src/state/format.ts:38-40,45-46,52,62`
13. Stop view: `src/ui/styles/app.css:945-948`, `src/ui/views/StopView.tsx:419-426,506-511,544-548`, `src/ui/views/StopView.tsx:404`
14. Vehicle view: `src/ui/views/VehicleView.tsx:85`, `src/ui/views/VehicleView.tsx:92`, `src/ui/views/VehicleView.tsx:110-116,140-145`
15. Shared rows, badges, states: `src/ui/common.tsx:46-56`, `src/ui/common.tsx:234-241`, `src/ui/styles/tokens.css:108,163`
16. Bus marker and map layers: `src/map/layers.ts:81`, `src/map/controller.ts:598-617`
17. Base map restyle and route/stop drawing: `src/map/basemap.ts:73-83`

Compliance summary (Web Interface Guidelines page, 120 general rules + 14 copywriting, each checked once):
- Rules checked: 134.
- Passing: 66.
- Failing: 24 (Interactions 6, Content 10, Layout 2, Design 3, Forms 2, Performance 1). Copywriting adds 2 that overlap with Content.
- Not applicable: 38. Forms beyond the one search field, media and video, hydration, textarea, password and OTP, currency, keyboard shortcuts, tooltips timing, and React-specific rules have no surface in this Preact client-only app.
- Not verified: 6 (listed above).

## Geist adoption

Target: Geist Sans and Geist Mono (SIL OFL 1.1), with Geist's type roles, colour-step logic and materials.
Baú keeps its own direction hues (`--dir-ida*`, `--dir-volta*`), its status hues and its dark map. No Vercel mark, wordmark or brand asset is used.
Values below come from the downloaded pages (`geist_typography.md` role names; `design.md.raw` "Foundation values" for sizes, line heights, weights, tracking, spacing and shape; `geist_colors.md`, `geist_materials.md`).
Geist's own shadow values and its 10-step colour values were not in the downloaded pages, so none are invented here. Baú's measured values stay, renamed to Geist's levels.

### Font loading (tokens.css head plus index.html)

- `@font-face` for self-hosted `Geist` (variable woff2), subset to Latin and Latin-1 Supplement (pt-BR accents: á â ã à ç é ê í ó ô õ ú) via `unicode-range`, with `font-display: swap`.
  Preload only the Sans file (`<link rel="preload" as="font" type="font/woff2" crossorigin>`).
  Load `Geist Mono` without preload: it is used only on detail views.
- A fallback face with `size-adjust` and ascent/descent overrides over `system-ui`, so the swap does not shift rows ("No image-caused CLS" logic applied to text).
- `--font-sans: 'Geist', 'Geist Fallback', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;`
- New `--font-mono: 'Geist Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace;`
- `body { -webkit-font-smoothing: antialiased; }` stays.
- Map labels stay on OpenFreeMap's Noto glyphs (see Conflicts).

### Type roles (replace `--text-*`, `--leading-*`, `--weight-*`)

| New token (Geist role) | Size / line height | Weight | Tracking | Replaces | Used by |
| --- | --- | --- | --- | --- | --- |
| `--type-heading-20` (heading-20) | 20 / 26 px | 600 | -0.02em | `--text-heading` 18, 700 | view title `h2` |
| `--type-heading-16` (heading-16) | 16 / 24 px | 600 | -0.02em | `.section-title` 15, 700 | section titles |
| `--type-label-16` (label-16) | 16 / 24 px | 500 | 0 | `--text-body` 15 for row primaries | row title (stop name, headsign, "Carro N"), `.seg-main`, buttons (button-16 at 600 for `.btn`) |
| `--type-copy-14` (copy-14) | 14 / 20 px | 400 | 0 | `--text-label` 14 / `.notice`, `.hint` 15 | notices, hints, empty states |
| `--type-label-14` (label-14) | 14 / 20 px | 500 | 0 | `.chip-status` 14, 600 | status chip, DirTag in headers |
| `--type-label-13` (label-13) | 13 / 18 px | 400, tabular | 0 | `--text-caption` 13 | meta lines, counts, facts `dt`, ETA unit |
| `--type-label-12` (label-12) | 12 / 16 px | 500 | 0 | nav-tab 12, `.tag-*` 12, `.planned-tag` 11 | tab labels, tags (11 px removed: off-scale) |
| `--type-eta` (heading-24 size) | 24 / 32 px; value `line-height: 1` | 600, tabular | -0.02em (large numerals stay open) | `--text-eta` 26, 700 | live minutes |
| `--type-plate` / `--type-plate-big` | 16 / 20 and 20 / 24 px | 600, tabular | -0.02em on big | `--text-badge` 15 / 19, 700, +0.01em | line plate |

- Weights: `--weight-regular: 400; --weight-medium: 500; --weight-strong: 600;`. Remove `--weight-bold: 700`. design.md: "600 sparingly"; 700 is outside the Geist foundation.
- Leading: drop the global `--leading-body: 1.4` and `--leading-tight: 1.2`; each role carries its px line height.
- Remove `letter-spacing: 0.01em` on `.badge`.

### Geist Sans vs Geist Mono (design.md: Mono only for "timestamps and short operational identifiers", the identifier only, never its sentence)

- Live ETA minutes ("5 min", "agora"): Geist Sans, tabular. A duration is not a timestamp.
- Timetable clock times (`.planned-time`, "15:40"): Geist Mono, regular, at 14 / 20. This is a timestamp, and the face change becomes a further non-colour cue that a time is scheduled, not live (DESIGN.md already wants the two visibly distinct). Keep the dashed outline.
- Fleet number ("4091" in "Carro 4091") and stop id ("204356464" in "Ponto 204356464"): Geist Mono on the number span only, label-13-mono in meta lines and label-14-mono in headers.
- Line number on the plate: Geist Sans 600 tabular (recommended). It is the product's signature sign, read at a glance outdoors. Mono is the alternative design.md would also allow for an identifier; pick one and hold it everywhere the number appears.
- Counts, ages, speed, distance: Geist Sans tabular (`.num`), not Mono.

### Spacing (Geist 4 px base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64)

- Remove `--space-0: 2px`. Add `--space-7: 32px` and `--space-8: 40px`.
- Snap off-scale literals in `app.css` to tokens: `gap: 3px` (`.dir-tag`, `.eta`, `.seg-count`) to 4; `padding: 6px` (`.nav`) to 4 or 8; `10px` (`.segmented button`, `.meta` gap, `.notice`) to 8 or 12; `14px` (`.chip-status`) to 12 or 16; `gap: 2px` (`.nav-tab`, `.row-main`, `.planned`) to 4.

### Radius and materials (`geist_materials.md`: surface base and small 6 px, medium and large 12 px; floating tooltip 6, menu and modal 12, fullscreen 16)

| Baú element | Geist material | Radius now | Radius target |
| --- | --- | --- | --- |
| tags, `.planned-time`, plate | material-base | 6 / 8 | `--radius-xs: 6px` (plate moves 8 to 6) |
| buttons, input, rows, `.ctrl`, chips, segmented cards | control (design.md "6px for controls") / material-small | 12 | 6 px for buttons and input. Rows and segmented cards take 12 (material-medium) because they are surfaces. |
| status chip, theme button, `.ctrl-group`, `.map-msg`, phone nav bar | material-menu (floating) | 999 / 16 / 24 | 12 px. Pills go: design.md keeps pill radius for marketing actions only. |
| sheet, side panel | material-fullscreen | 24 | 16 px; tab row inside at 12 px inset gets 6 px (concentric, see the radii finding) |

- New shadow roles named by level, with Baú's current measured values kept until Geist's are sourced: `--shadow-menu` (today's `--shadow-float`) and `--shadow-fullscreen` (today's `--shadow-sheet`). Both are already multi-layer and translucent, as Geist asks ("Keep material shadows translucent").
- Keep `border: 1px solid transparent` for forced colours.

### Colour (keep direction hues; adopt Geist's step semantics)

- Map neutrals onto Geist's 10 roles (`geist_colors.md`):
  - 100 default background, 200 hover, 300 active.
  - 400 border, 500 hover border, 600 active border.
  - 700 and 800 high-contrast backgrounds (`--color-accent-solid` and its hover).
  - 900 secondary text, 1000 primary text.
- Concrete changes:
  - Split `--color-bg-hover` and `--color-bg-selected`, today both `--gray-100`, into hover = step 200 and active/selected = step 300. In light: hover `--gray-100`, selected `--gray-200`. Today the selected tab and a hovered tab are the same colour.
  - `--color-border-subtle` (hairline) and `--color-border` follow steps 400 and 500. `--color-border-strong` stays for the input (measured 4.21:1).
  - Accent hover goes darker, not lighter (see the btn hover finding): step 800 in Geist's terms.
  - Text stays on step 1000 / 900 equivalents: Baú's `#17191c` / `#5b636e` are close to Geist's foundation `#171717` / `#4D4D4D` and already measured. Keep them, or move to the Geist values and re-measure.
- Dark: keep Baú's graphite surfaces over the dark map. Geist's foundation dark background is `#000000`. Moving the panel to black is optional and needs a screenshot pass against the dark basemap first.
- Contrast: re-measure every text pair with APCA (the guidelines prefer it), keeping WCAG 2 AA as the floor. Fix `.tag-live` first (see the findings table).
- Unchanged: `--dir-ida*`, `--dir-volta*`, `--dir-unico*`, `--dir-none`, `--color-live`, `--color-warn-*`, all `--map-*` roles.

### Grid

- Panel content aligns to one inset. Today the inset varies: `.section-title`, `.hint`, `.facts`, `.btn` at 16; `.segmented`, `.search`, `.notices` at 12; rows at 8 + 8 padding.
  Geist's grid logic ("Every object must align to a shared edge") asks for one content edge of 16 px, with rows bleeding to 8 for their hover fill only.
- The desktop panel stays 400 px. Geist's 12/6/4-column page grid targets documents and has no panel-level equivalent to adopt.
