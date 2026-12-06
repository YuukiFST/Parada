# Round 1 applied: SYSTEM

Owner: SYSTEM (tokens, shared components, views, formatters, fonts, `docs/DESIGN.md`).
Files touched: `src/ui/styles/tokens.css`, my blocks of `src/ui/styles/app.css`, `src/ui/common.tsx`, `src/ui/icons.tsx`, `src/ui/views/{Home,LineView,StopView,VehicleView}.tsx`, `src/state/format.ts`, `src/state/time.ts`, `src/state/vehicles.ts` (direction resolution, by the lead's instruction), tests `src/state/{format,time,vehicles}.test.ts`, `public/fonts/*`, `docs/DESIGN.md`, `.agents/skills/product-design/references/conflicts.md` (plus its generated mirror), e2e `e2e/specs/{favorites,search}.spec.ts`.
References read: `AGENTS.md`, `R1-PLAN.md`, `CONTEXT.md`, all twelve `r1-*.md`, `docs/vercel/primeira-auditoria.md`, `product-design/SKILL.md`, `geist-foundations.md`, `conflicts.md`.

## Rows

### r1-vercel.md

- HIGH `layers.ts:81` home map in ink: map half to MAP; no SYSTEM half (tokens `--dir-*` unchanged).
- HIGH `search.ts` vehicle result: applied (view half) in `Home.tsx` (`asVehicle` guard renders `kind: 'vehicle'` as a row with `IconBus` and `Fleet`); data half is SHELL's. Search label and prompt still say "linha ou ponto" until the kind lands (follow-up: say "linha, ponto ou carro" then).
- HIGH `app.css:945` `.tag-live` contrast: applied in `app.css`, transparent with a 1 px border, 5.04:1 light.
- MEDIUM focus on navigation: split; applied `tabIndex={-1}` on the view `h2` in `common.tsx`; moving focus on route change is SHELL's (`PanelContent`).
- MEDIUM rows as links: follow-up, `href()` is not exported by `src/state/router.ts` yet; `a.row`/`a.chip` styles are ready in `app.css` (`color: inherit; text-decoration: none`, no text selection).
- MEDIUM basemap labels in pt: MAP.
- MEDIUM h1 and skip link: split; applied `<h2 class="sr-only">Início</h2>` in `Home.tsx`; h1, skip link and panel id are SHELL's.
- MEDIUM `.grabber` hit: SHELL.
- LOW `<title>`: SHELL.
- LOW URL state: SHELL.
- LOW Intl formats, nbsp: applied in `format.ts`, `time.ts` (`Intl.NumberFormat`, `Intl.PluralRules`, `Intl.DateTimeFormat`, U+00A0 between number and unit), `LineView.tsx`.
- LOW facts line dot: applied in `app.css` (`.facts-line { display: inline }`, inline dot) and `LineView.tsx` (facts as spans).
- LOW vehicle rows repeat headsign: applied in `LineView.tsx` (DirTag plus position note only).
- LOW count only in `title`: SHELL (`App.tsx`).
- LOW accent hover gains contrast: applied in `tokens.css` (light `--gray-1000`, dark `--gray-0`).
- LOW first person in probable hint: applied in `VehicleView.tsx`.
- LOW placeholder: applied in `Home.tsx`, "Ex.: 609B ou Alencastro…".
- LOW safe-area left/right: SHELL.
- LOW preconnect and theme-color: SHELL.
- LOW `translate="no"`: applied in `common.tsx` (plate, fleet number, line names), views (stop names, headsigns, stop id, view titles of upstream names).
- LOW tabular ages: applied in `LineView.tsx` (meta `num`), `VehicleView.tsx` (Posição `dd` `num`), header facts `num`.
- LOW side nav radius: SHELL (tokens now give 16/12; exact concentric values below).
- Geist adoption, fonts: applied in `public/fonts/`, `tokens.css` (`@font-face`, fallback faces); preload is SHELL's (diff below).
- Geist type roles: applied in `tokens.css` (rem roles, 400/500/600, `--weight-bold` removed, global leading removed) and every SYSTEM rule in `app.css`; plate letter-spacing removed.
- Geist Sans vs Mono: applied: Mono on `.planned-time`, "depois" times, fleet number (`Fleet`), stop id; line plate stays Sans 600 tabular.
- Geist spacing: applied in `tokens.css` (`--space-0` removed, `--space-7/8` added) and SYSTEM literals snapped (dir-tag, eta, seg-count, meta, segmented, row-main, planned, view-title p); SHELL literals (`.nav` 6, `.chip-status` 14, `.nav-tab` 2, `.notice` 10) listed below.
- Geist radii and materials: applied in `tokens.css` (`--radius-control` 6, `--radius-surface` 12, `--radius-floating` 12, `--radius-fullscreen` 16, legacy `--radius-md/lg/xl` aliased; `--shadow-menu`, `--shadow-fullscreen` with legacy aliases); SYSTEM uses in `app.css`.
- Geist colour steps: applied in `tokens.css` (hover/selected split, `--color-border-hover`, accent hover, role tokens); dark panel kept graphite (black is optional, not taken).
- Geist grid, one 16 px edge: applied for `.search` and `.segmented` (12 to 16); `.notices` is SHELL's.

### r1-writing.md

- HIGH `VehicleView.tsx:32,39`: applied in `VehicleView.tsx` (offline branch first; not-found points to search).
- MEDIUM `App.tsx:62` "Atrasado": SHELL.
- MEDIUM `App.tsx:89-92` "é de há": SHELL.
- MEDIUM MTU vs operadora: applied in `positionNote` (`common.tsx`) and `common.tsx` (plate `title` removed per conflict/tooltips-on-touch, so the comma splice is gone).
- MEDIUM "ao vivo" counts: applied in `LineView.tsx` ("N ônibus em operação", selector sr text "em operação neste sentido", `title` removed).
- MEDIUM offline wording x3: applied in `LineView.tsx`, `StopView.tsx`: "Sem conexão: as posições/previsões ao vivo voltam com a internet".
- MEDIUM "Fora do trajeto": applied via `positionNote` ("a 240 m do trajeto cadastrado" / "fora do trajeto cadastrado").
- MEDIUM no-results: applied in `Home.tsx`.
- MEDIUM location unavailable: applied in `Home.tsx`.
- MEDIUM `layers.ts:76` "Carro 4091" map label: MAP.
- LOW chip age noun: SHELL.
- LOW plural rules, "1 hora e 0 minutos": applied in `format.ts` ("em 1 hora"), tested.
- LOW km / date via Intl: applied in `format.ts`, `time.ts`, tested against `Intl`.
- LOW final periods on one-sentence captions: applied in `Home.tsx`, `LineView.tsx`, `StopView.tsx`, `VehicleView.tsx`; multi-sentence messages keep them.
- LOW "Ver pontos perto de mim": applied in `Home.tsx`.
- LOW "Marque a estrela": applied in `Home.tsx`.
- LOW placeholder: applied (see Vercel row).
- LOW "Itinerários": SHELL.
- LOW tag "programado" vs feminine headings: applied differently in `LineView.tsx`, `StopView.tsx`: "programadas" (agrees, and keeps the "programado" root the precision invariant asks for); "da tabela" rejected for that reason.
- LOW "Para Estação…" capital: applied in `VehicleView.tsx`.
- LOW chip `title` wording: SHELL.

### r1-typography.md

- MEDIUM px scale to rem: applied in `tokens.css`; `.search input` 1rem; raw 11/12/16/18 px in SYSTEM blocks replaced; `.maplibregl-ctrl-attrib` 11 px is SHELL's.
- MEDIUM tabular ages and count: applied (see Vercel row).
- MEDIUM facts wrap: applied (inline facts, nbsp keeps "~48 min" whole, dot flows with the first fact).
- LOW nbsp between number and unit: applied in `format.ts`, `LineView.tsx`.
- LOW map text sizes: MAP.
- LOW "agora" one step down: applied in `common.tsx` (`eta-word`), `app.css`.
- LOW `text-wrap: pretty`: applied on `.hint`, `.empty p`, `.state-note`; `.notice` is SHELL's.
- LOW tags `nowrap`: applied in `app.css`.
- LOW `text-align: start`: applied on `.row`, `.segmented button`.
- LOW `-moz-osx-font-smoothing`: applied in `tokens.css`.

### r1-worst-case.md

- HIGH "ao vivo" while stale or offline: applied in `LineView.tsx` (dot only when live and current; "N ônibus na última atualização" offline, "N ônibus, posições atrasadas" stale) and `StopView.tsx` (tag "sem conexão" / "dados atrasados"); render-verified offline in both themes.
- MEDIUM long names in header: applied in `app.css` (`.view-head` wraps, title full width on its own row).
- MEDIUM vehicle offline deep link: applied (see writing HIGH).
- MEDIUM silent caps 20/12: applied in `StopView.tsx` ("Mostrar mais N ônibus/linhas").
- LOW search query on refresh: SHELL (router).

### r1-slop.md

- HIGH bus marker: MAP.
- MEDIUM timetable cue stacked five times: applied in `StopView.tsx` (leading time `compact`, "depois" as plain Mono text, hint removed) and `LineView.tsx` (footnote removed).
- MEDIUM bus-chip tile: applied in `LineView.tsx`, `app.css` (tile and `.bus-chip` removed).
- MEDIUM tabs duplicate Início: rejected for SYSTEM (IA change in `App.tsx`, SHELL's; Vercel keeps four tabs in its grid section).
- LOW notice stripe: SHELL (`.notice*`).
- LOW live dot removal: rejected; Vercel's row (fix the alignment) wins by precedence, and the dot now carries a fact the words no longer say (data is live and current).
- LOW chip frame: applied in `app.css` (`.chip` frameless, 44 px hit kept).

### r1-colors.md

- HIGH sprite shape cue, other direction opacity, stale fade: MAP.
- HIGH `.tag-live`: applied (see Vercel row).
- LOW text tokens borrowed for other roles: applied in `tokens.css` (`--color-bg-indicator`, `--color-bg-track`, `--map-selected`) and SYSTEM uses (`.conf`, `.spinner`, `.search:focus-within` to `--color-focus`); `.chip-status .dot`, `.grabber`, `.notice` are SHELL's, `--map-selected` use is MAP's.
- LOW near-duplicate primitives: applied in `tokens.css` (`pale` to `--gray-300`, `mist` to `--gray-100`, `steel` to `--gray-400`, `dim` to `--gray-575`, `--map-glass` on primitives); `--gray-ink` kept (the report proposed no collapse for it).

### r1-polish.md

- MEDIUM bus proportions, no-heading token, label offset: MAP.
- MEDIUM tab bar strip: SHELL.
- MEDIUM icon stroke: applied in `icons.tsx` (`stroke` prop), `app.css` (`vector-effect: non-scaling-stroke`), 1.5 on stop and bus row icons; seg-kicker is 600 now, so 2.
- MEDIUM attribution control: SHELL.
- MEDIUM shadow-only edges: applied for `.map-msg` and `.badge`/`.badge-neutral`/planned badge (borders); the selected desktop tab is SHELL's.
- LOW nested radii: applied for `.search .icon-btn` (3 px); the rest are SHELL's blocks (values below).
- LOW label offset: MAP.
- LOW icon cross-fade (star, theme): follow-up; not done this round to keep the diff to the reviewed rows that change meaning first.
- LOW filled active tab glyph: split; applied `filled` on `IconHome`, `IconStop` in `icons.tsx`; passing it is SHELL's (`App.tsx`).
- LOW `.btn` optical padding: applied in `app.css`.
- LOW nested ternary class: applied in `common.tsx` (`LineBadge` joins a filtered list; no dependency).

### r1-layout.md

- HIGH notices above search: SHELL.
- MEDIUM facts dot: applied (see Vercel row).
- LOW meta wraps as one chunk: applied in `LineView.tsx`, `app.css` (`.meta-prose`).
- LOW leading slot width: applied in `app.css` (52 px for `.row-icon` and row plates; the bus chip is gone).

### r1-accessibility.md

- HIGH vehicle path: view half applied (see Vercel HIGH 1).
- HIGH `Eta`/`Planned` names: applied in `common.tsx` (sr-only text in the tree, no `aria-label` on spans) and `StopView.tsx` (planned row names carry both times).
- HIGH continuous pan: MAP.
- HIGH scroll padding: SHELL.
- MEDIUM focus and title: split (see Vercel MEDIUM).
- MEDIUM stable status region: split; applied the safe part (redundant `aria-live` dropped from `Loading`); dropping `role="status"` from `Empty`/`Loading` waits for SHELL's region (follow-up).
- MEDIUM `disabled` drops focus: applied in `Home.tsx` (`LocateButton` with `aria-disabled`), `app.css`.
- LOW spinner under reduced motion: applied in `app.css`.
- LOW forced colors: applied for `.conf`; `.grabber`, `.chip-status .dot` are SHELL's.
- LOW FavButton name: applied in `common.tsx` ("Favoritar …" plus `aria-pressed`); e2e updated.
- LOW label in name for chips: applied in `StopView.tsx` (name from content: plate number, destination line, sr-only line name).
- LOW count in `title`: SHELL.
- LOW main landmark: SHELL.

### r1-mobile.md

- MEDIUM safe-area snap math: SHELL; `--safe-top` token added in `tokens.css` for it.
- MEDIUM `interactive-widget`: SHELL.
- MEDIUM `:active` feedback: applied for `.icon-btn`, `.segmented button`, `.chip`, `.link-btn`, `.row` (selected step); `.nav-tab`, `.grabber` are SHELL's.
- LOW `user-select` on controls: applied in `app.css`.
- LOW theme-color: SHELL.
- LOW `html` text-size-adjust and overscroll: applied in `app.css`.

### docs/vercel/primeira-auditoria.md (added mid-round)

- P1 #1 "ao vivo" tag in every state: applied in `StopView.tsx` (tag only over live rows, and only "ao vivo" when current).
- P2 #2 dead end after last departure: applied in `StopView.tsx` and `LineView.tsx` (first departure of the next day from the timetable, labelled as estimated by the table; otherwise "Sem … programados … hoje").
- P2 #3 links: follow-up (`href()`).
- P2 #4 long duplicated plate: applied in `StopView.tsx` (plate keeps the number; destination on a clamped second line).
- P2 #5 silent caps: applied (see worst-case).
- P2 #6 tags below the smallest size: applied; 11 px removed; every tag is label-12, the smallest Geist role.
- P3 #7 polite region for the stop outcome: follow-up with SHELL's status region.
- P3 #8 one offline predicate and sentence: applied (`offlineNow()` only).
- P3 #9 offline note about planned times: applied.
- P3 #10 duplicate `title`s: applied in `common.tsx`, `StopView.tsx`, `LineView.tsx`.
- P3 #11 `translate="no"`, nbsp "Carro": applied (`Fleet`).
- P3 #12 internal stop id: follow-up (needs a field fact); the id is now Mono and untranslated.
- P3 #13 toggle name: applied.
- P3 #14 `formatClock` test against Intl: applied in `src/state/time.test.ts` (every minute of the day).
- P3 #15 document title: SHELL.

### Lead instruction: direction from the engine

- Applied in `src/state/vehicles.ts`: `vehicleTrajetoId` (match, else inferred, else feed), `vehicleSentido` (through the network, never `fix.sentido`), `directionCorrected`, `displayStateOf`; tests in `vehicles.test.ts` (volta-labelled fix with an inferred ida sibling reads ida).
- Views now import these from `state/vehicles`, and the selector counts use `vehicleTrajetoId`; `VehicleView` shows "Sentido corrigido pelo movimento do ônibus." when a reported-line bus was corrected.
- Speed still comes from `fix.speedKmh`: `VehicleView` (the type) has no speed field; heading is not shown as text.

## Contrast (WCAG 2 gate, APCA Lc recorded)

| Theme | Pair | Fg | Bg | WCAG 2 | APCA Lc | Need | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| light | text-primary on surface | `#17191c` | `#ffffff` | 17.61:1 | 104.4 | 4.5:1 | pass |
| light | text-primary on hover (gray-100) | `#17191c` | `#eef0f2` | 15.42:1 | 95.4 | 4.5:1 | pass |
| light | text-primary on selected (gray-200, new) | `#17191c` | `#e2e5e9` | 13.94:1 | 88.9 | 4.5:1 | pass |
| light | text-secondary on surface | `#5b636e` | `#ffffff` | 6.08:1 | 80.4 | 4.5:1 | pass |
| light | text-secondary on sunken | `#5b636e` | `#f6f7f8` | 5.67:1 | 75.5 | 4.5:1 | pass |
| light | text-secondary on hover | `#5b636e` | `#eef0f2` | 5.32:1 | 71.3 | 4.5:1 | pass |
| light | text-secondary on selected (new) | `#5b636e` | `#e2e5e9` | 4.81:1 | 64.8 | 4.5:1 | pass |
| light | tag-live (live) on surface, tint removed | `#1b7f45` | `#ffffff` | 5.04:1 | 74.4 | 4.5:1 | pass |
| light | warn-text on surface (state note) | `#9a5b00` | `#ffffff` | 5.43:1 | 76.7 | 4.5:1 | pass |
| light | on-accent on accent rest (ink) | `#ffffff` | `#17191c` | 17.61:1 | -106.7 | 4.5:1 | pass |
| light | on-accent on accent hover (gray-1000, new) | `#ffffff` | `#0d0e10` | 19.31:1 | -107.6 | 4.5:1 | pass |
| light | plate digits on plate | `#ffffff` | `#17191c` | 17.61:1 | -106.7 | 4.5:1 | pass |
| light | dir-ida-text on surface | `#1a56c4` | `#ffffff` | 6.62:1 | 82.1 | 4.5:1 | pass |
| light | dir-volta-text on surface | `#a84300` | `#ffffff` | 6.06:1 | 79.4 | 4.5:1 | pass |
| light | dir-unico-text on surface | `#3d4450` | `#ffffff` | 9.81:1 | 92.8 | 4.5:1 | pass |
| light | indicator (filled conf bar, spinner) on surface | `#5b636e` | `#ffffff` | 6.08:1 | 80.4 | 3:1 | pass |
| light | indicator on track (filled vs empty bar) | `#5b636e` | `#c9ced4` | 3.84:1 | 51.6 | 3:1 | pass |
| light | border-strong (input, dashed planned box) on sunken | `#767c85` | `#f6f7f8` | 3.92:1 | 64.2 | 3:1 | pass |
| light | border-hover (new) on surface | `#858b94` | `#ffffff` | 3.43:1 | 61.9 | 3:1 | pass |
| light | focus (search border) on sunken | `#17191c` | `#f6f7f8` | 16.42:1 | 99.6 | 3:1 | pass |
| light | live dot on surface | `#1b7f45` | `#ffffff` | 5.04:1 | 74.4 | 3:1 | pass |
| dark | text-primary (gray-100, was mist) on surface | `#eef0f2` | `#1c1e21` | 14.62:1 | -96.1 | 4.5:1 | pass |
| dark | text-primary on raised | `#eef0f2` | `#232528` | 13.45:1 | -95.0 | 4.5:1 | pass |
| dark | text-primary on hover (gray-800) | `#eef0f2` | `#2e3135` | 11.44:1 | -92.6 | 4.5:1 | pass |
| dark | text-primary on selected (gray-750, new) | `#eef0f2` | `#3a3e44` | 9.41:1 | -88.8 | 4.5:1 | pass |
| dark | text-secondary (gray-350, new) on surface | `#a3aab4` | `#1c1e21` | 7.13:1 | -54.0 | 4.5:1 | pass |
| dark | text-secondary on raised | `#a3aab4` | `#232528` | 6.56:1 | -53.0 | 4.5:1 | pass |
| dark | text-secondary on sunken | `#a3aab4` | `#151618` | 7.73:1 | -54.9 | 4.5:1 | pass |
| dark | text-secondary on hover | `#a3aab4` | `#2e3135` | 5.58:1 | -50.6 | 4.5:1 | pass |
| dark | text-secondary on selected (new) | `#a3aab4` | `#3a3e44` | 4.59:1 | -46.8 | 4.5:1 | pass |
| dark | tag-live on surface | `#3ccf7f` | `#1c1e21` | 8.29:1 | -61.9 | 4.5:1 | pass |
| dark | warn-text on surface | `#f2b449` | `#1c1e21` | 9.07:1 | -66.3 | 4.5:1 | pass |
| dark | on-accent on accent rest (gray-100) | `#1c1e21` | `#eef0f2` | 14.62:1 | 94.6 | 4.5:1 | pass |
| dark | on-accent on accent hover (gray-0, new) | `#1c1e21` | `#ffffff` | 16.71:1 | 103.7 | 4.5:1 | pass |
| dark | plate digits on plate | `#ffffff` | `#0d0e10` | 19.31:1 | -107.6 | 4.5:1 | pass |
| dark | dir-unico-text (gray-300, was pale) on surface | `#c9ced4` | `#1c1e21` | 10.55:1 | -74.7 | 4.5:1 | pass |
| dark | dir-unico-text on unico-subtle | `#c9ced4` | `#2e3135` | 8.25:1 | -71.2 | 4.5:1 | pass |
| dark | indicator (gray-400) on surface | `#9aa1ab` | `#1c1e21` | 6.41:1 | -49.2 | 3:1 | pass |
| dark | indicator on track (gray-750) | `#9aa1ab` | `#3a3e44` | 4.13:1 | -42.0 | 3:1 | pass |
| dark | border-strong (gray-575) on surface | `#6b7078` | `#1c1e21` | 3.35:1 | -25.4 | 3:1 | pass |
| dark | border-strong on sunken | `#6b7078` | `#151618` | 3.63:1 | -26.3 | 3:1 | pass |
| dark | border-hover (gray-575) on surface | `#6b7078` | `#1c1e21` | 3.35:1 | -25.4 | 3:1 | pass |
| dark | focus on sunken | `#eef0f2` | `#151618` | 15.85:1 | -97.0 | 3:1 | pass |
| dark | live dot on surface | `#3ccf7f` | `#1c1e21` | 8.29:1 | -61.9 | 3:1 | pass |

The first measurement failed one pair: dark secondary text (`#9aa1ab`) on the new selected step, 4.13:1.
It was fixed by a new primitive `--gray-350: #a3aab4` for dark secondary text only, before shipping.

## Fonts and byte cost

- Source: `npm pack geist` (geist 1.9.2) in the scratchpad; only `Geist-Variable.woff2` and `GeistMono-Variable.woff2` copied, plus `LICENSE.txt` as `OFL.txt`. No dependency added.
- Subsetting: not done. No subsetting tool is installed (no `pyftsubset`/fontTools, `glyphhanger` or harfbuzz package found). The files ship whole: Sans 69 488 B, Mono 71 212 B.
- First load: +69 488 B (Sans, used on every screen) once SHELL adds the preload. Mono (+71 212 B) loads only when a Mono identifier or timetable time is on screen (line, stop and vehicle views, not Início).
  With a Latin subset these would be 29 400 B and 23 128 B (knowledge-base measurement): a 40 088 B and 48 084 B saving left as a follow-up.
- Not precached: `vite.config.ts` `globPatterns` has no `woff2`, so offline the panel falls back to the metric-matched local face (diff below).
- Fallback metrics measured in Chromium on a pt-BR sample: Geist is 2.0 % wider than Arial (`size-adjust: 102%`, ascent 99 %, descent 29.4 %); Geist Mono matches Courier New's width (100 %, ascent 101 %, descent 30 %).

## For another owner

SHELL, `index.html` (head):

```diff
+    <link rel="preload" href="/fonts/Geist-Variable.woff2" as="font" type="font/woff2" crossorigin />
```

SHELL or integration, `vite.config.ts` (workbox) and `public/_headers`:

```diff
-        globPatterns: ['**/*.{js,mjs,css,html,svg,png}'],
+        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
...
+/fonts/*
+  Cache-Control: public, max-age=31536000, immutable
```

SHELL, `app.css` shell blocks (token values already changed their look; these finish the Geist targets):

```diff
 .chip-status {
-  padding: 0 var(--space-4) 0 14px;
-  border-radius: 999px;
+  padding: 0 var(--space-4) 0 var(--space-3);
+  border-radius: var(--radius-floating);
 ...
 .chip-status .dot {
-  background: var(--color-text-secondary);
+  background: var(--color-bg-indicator);
 ...
 .ctrl {
-  border-radius: var(--radius-md);
+  border-radius: calc(var(--radius-floating) - var(--space-1) - 1px); /* 7 */
 ...
 .nav {
-  padding: 6px;
-  border-radius: var(--radius-xl);
+  padding: var(--space-1);
+  border-radius: var(--radius-floating);
 ...
 .nav-tab {
-  gap: 2px;
-  border-radius: calc(var(--radius-xl) - 6px);
-  font-size: 12px;
-  font-weight: var(--weight-strong);
-  line-height: 1.2;
+  gap: var(--space-1);
+  border-radius: calc(var(--radius-floating) - var(--space-1) - 1px); /* 7 */
+  font-size: var(--size-label-12);
+  line-height: var(--lh-label-12);
+  font-weight: var(--weight-medium);
 ...
+.nav-tab:active { background: var(--color-bg-selected); }
 .panel.side .nav {
-  border-radius: var(--radius-lg);
+  margin: var(--space-2) var(--space-2) var(--space-2);
+  border-radius: calc(var(--radius-fullscreen) - var(--space-2) - 1px); /* 7 */
 ...
 .panel.side .nav-tab {
-  border-radius: var(--radius-md);
+  border-radius: calc(var(--radius-fullscreen) - var(--space-2) - 1px - var(--space-1) - 1px); /* 1, or --radius-control if 1 looks square */
 ...
 .grabber span {
-  background: var(--color-border);
+  background: var(--color-bg-track);
 ...
-.grabber:focus-visible span { background: var(--color-text-secondary); }
+.grabber:focus-visible span, .grabber:active span { background: var(--color-bg-indicator); }
 .notice {
-  padding: 10px var(--space-3);
-  border-left: 4px solid var(--color-text-secondary);
-  font-size: var(--text-label);
-  line-height: var(--leading-body);
+  padding: var(--space-2) var(--space-3);
+  font-size: var(--size-copy-14);
+  line-height: var(--lh-copy-14);
+  text-wrap: pretty;
 .notice-warn {
-  border-left-color: var(--color-warn-solid);
 .map .maplibregl-ctrl-attrib {
-  font-size: 11px;
+  font-size: var(--size-label-12);
+@media (forced-colors: active) {
+  .chip-status .dot, .grabber span { background: CanvasText; forced-color-adjust: none; }
+}
```

After that, `--text-label` and `--leading-body` aliases in `tokens.css` can go.

SHELL, `App.tsx`: pass `filled={current === t.view}` to `IconHome`, `IconStop`, `IconStar` in the tabs; focus `.view-title h2` (already `tabIndex={-1}`) on route change; once a stable `role="status"` region exists, tell SYSTEM to drop `role` from `Empty`/`Loading`; export `href(route)` from `router.ts` so SYSTEM can turn rows into links.

MAP, `src/map/layers.ts`: use the shared direction and state rules (the current `vehicleSentido` ignores `inferredTrajetoId` and falls back to `fix.sentido`):

```diff
-export function vehicleSentido(net: Network, v: VehicleView): Sentido | null {
-  const tid = v.match?.trajetoId ?? v.fix.trajetoId;
-  return (tid ? net.trajetoById.get(tid)?.sentido : undefined) ?? v.fix.sentido;
-}
-export function displayStateOf(v: VehicleView): DisplayState { ... }
+export { displayStateOf, vehicleSentido } from '../state/vehicles';
```

MAP, `src/map/palette.ts`: read `--map-selected` (new) for the selected-stop target instead of `--map-text`.

## Gates

- `pnpm typecheck`: pass (94 and 28 files).
- `pnpm lint`: pass (137 files).
- `pnpm format:check`: fails only on `test-results/.last-run.json`, an e2e run artifact outside every owner's files; all SYSTEM files formatted.
- `pnpm test`: 227 of 229 pass. Two failures are timing thresholds outside SYSTEM, run while three agents loaded the machine: `src/data/network.test.ts` "expected 98.79320000000007 to be less than 50"; `src/engine/perf.test.ts` "expected 2.5222606000000005 to be less than 1".
- `pnpm skills:sync` then `pnpm skills:check`: pass (120 files).
- e2e selectors updated: `favorites.spec.ts` (constant "Favoritar …" name with `pressed: true`, new empty hint), `search.spec.ts` (no-results text). `pnpm e2e` not run (integration pass).

## Evidence

- `docs/design/r1/system/fake-{phone,narrow,desktop}-{light,dark}-{1-home,2-search,3-line,4-vehicle,5-stop,6-favorites,7-offline}.png` (42 shots, `node scripts/design-shots.mjs docs/design/r1/system fake`).
- `docs/design/r1/system/fake-phone-{light,dark}-{8-line-offline,9-stop-offline}.png`: offline line header reads "8 ônibus na última atualização" with no live dot; the stop heading shows "sem conexão" and no "ao vivo" tag (read from the DOM in the same run).

## Not verified

- Stale-feed (newest fix over 150 s) wording at render; `uncertain`, `off-route` with `offsetM`, and corrected-direction lines at render (the fake fleet does not produce them; code and unit tests only).
- The day's-end message at render (needs a clock after the last departure).
- The vehicle search row at render (the kind is not in `search.ts` yet).
- Fallback metrics on Android (Roboto) and iOS; first-load timing and bytes under `pnpm perf --check`.
- Real devices, 200 % zoom, forced-colours emulation, a screen-reader pass.
- `.agents/skills/product-design/references/geist-foundations.md` still says "Baú does not adopt Geist"; it needs the same update as `conflicts.md` (not in this assignment).
