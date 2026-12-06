# Round 1 applied: SHELL

Owner: SHELL (`src/ui/App.tsx`, `src/ui/Panel.tsx`, `src/state/layout.ts`, `src/state/router.ts`, `src/state/search.ts`, `index.html`, `vite.config.ts` manifest, the shell blocks of `src/ui/styles/app.css`).
New files, used only by SHELL: `src/ui/sheetPhysics.ts` (+ `.test.ts`), `src/state/router.test.ts`.
Also touched, outside the ownership table but owned by no other agent: `src/state/url.ts` and `url.test.ts` (the router's URL codec, needed for `?busca=`/`?aba=`), and one loop in `src/state/theme.ts` (both `theme-color` tags).
References loaded: `AGENTS.md`, `R1-PLAN.md`, `CONTEXT.md`, all twelve `r1-*.md`, `.agents/skills/product-design/SKILL.md`, `references/patterns.md` (Sheet gestures, Row that opens another view), `references/surfaces.md` (Bottom sheet, Home and the tab bar), `references/conflicts.md` (`conflict/url-state-scope`).
Evidence: `docs/design/r1/shell/` (32 PNG: `{phone|narrow|desktop}-{light|dark}-{1-home|2-search|3-line|7-offline}.png`, `walk-phone-*.png`, `walk-phone-snap-{peek|half|full}.png`).

## Rows

| Report | Location | Outcome |
| --- | --- | --- |
| r1-gesture | MEDIUM `Panel.tsx:76-87,97` drag starts from the logical snap | applied, `Panel.tsx`: press reads the computed transform and starts there. Verified: grabbed 120 ms into a tap transition at 317 px, an 8 px move gave 325 (no jump). |
| r1-gesture | MEDIUM `Panel.tsx:99-115` release ignores velocity | applied, `Panel.tsx` + `sheetPhysics.ts`: rAF spring (period 500 ms, damping 0.8 = duration 0.5, bounce 0.2) seeded with release velocity, drag release only; taps and keys keep the CSS transition; reduced motion snaps. Verified: fast flick down overshot 25 px past peek and settled. |
| r1-gesture | MEDIUM `Panel.tsx:94-95,105-107` average velocity, ad-hoc projection | applied, `sheetPhysics.ts`: last-sample velocity, zero after a 100 ms rest, projection `v·0.998/0.002`, nearest snap. Verified: a 300 px drag held 200 ms landed on the nearest snap (half). |
| r1-gesture | MEDIUM `Panel.tsx:137-143` no abort path | applied, `Panel.tsx`: one `abort` for `pointercancel`, `lostpointercapture`, window `blur` and a mouse move with no button; returns to the committed snap. Verified: blur mid-drag returned to 528, later moves ignored; cancel returned to half. |
| r1-gesture | MEDIUM `app.css:411-425` 24 px grab strip | applied, `app.css` `.grabber { height: var(--hit) }`; `layout.ts` `PEEK_PX` 160 → 176 so the peek keeps its content. |
| r1-gesture | LOW `Panel.tsx:96-97` hard clamp | applied, `sheetPhysics.ts` `clampRubber` (0.55). Verified: a 315 px pull below peek moved 108 px. Sheet extends 160 px below the screen (`OVERSCAN`) so a pull or spring past full never shows a gap. |
| r1-gesture | LOW `App.tsx:204-208` controls lag the drag | applied, `Panel.tsx` `bindMapControls` + `App.tsx`: the stack takes the same transform and transition in the same write. Verified: controls bottom = sheet top − 12 px during the drag. |
| r1-gesture | LOW `Panel.tsx:76-98` second finger | applied, `Panel.tsx`: pointer id kept, a second pointer ignored. Verified with pointer ids 7 and 8. |
| r1-gesture | LOW `app.css:408` permanent `will-change` | applied, `app.css` `.sheet`. |
| r1-gesture | MEDIUM `controller.ts:445-459` follow cuts zoom | not SHELL (MAP, excluded by the brief). |
| r1-motion | MEDIUM `Panel.tsx:76-87,97` interruptibility | applied (same change as the gesture row). |
| r1-motion | LOW `App.tsx:203-208` controls follow snap, unmount at once | applied, `App.tsx`: follow as above; at full the stack stays (inert) for 320 ms, then unmounts. |
| r1-motion | MEDIUM `controller.ts:516-526` padding jump | not SHELL (MAP). |
| r1-mobile | MEDIUM `layout.ts:8,11` safe areas ignored by snap math | applied, `layout.ts` (`safeTop`, `safeBottom` measured from `env()` by a probe at start and on resize; `navSpacePx`; `sheetHeightPx` and `snapPx` subtract them) and `Panel.tsx`. Method differs from the row (JS px, not `calc()` height) because the offset math needs numbers. Inset values other than 0 not observed (no notched device). |
| r1-mobile | MEDIUM `index.html:5` keyboard covers results | applied, `index.html` `interactive-widget=resizes-content`. Not verified on Android. |
| r1-mobile | MEDIUM `app.css:164…` no `:active` | applied for my blocks: `.nav-tab:active`, `.ctrl:active` (selected step), `.grabber:active span`. `.icon-btn`, `.segmented`, `.chip`, `.link-btn` are SYSTEM's. |
| r1-mobile | LOW `app.css:24` selectable control labels | SYSTEM's `button` rule (already applied there); I added `user-select: none` on `.sheet-grab`. |
| r1-mobile | LOW `index.html:6`, `vite.config.ts:33-34` theme-color | applied, `index.html` (light and dark tags), `vite.config.ts` manifest `#1c1e21`, `theme.ts` writes both tags. |
| r1-mobile | LOW `app.css:7,13` `html` overscroll | SYSTEM's `html` block (already applied there). |
| r1-layout | HIGH `App.tsx:170-171` notice before search | applied, `App.tsx`: field first. Screens `*-7-offline.png`. |
| r1-accessibility | HIGH 1 no keyboard path to unlined buses (data side) | applied, `search.ts`: `vehicle` kind (`id`, `prefixo`), fleet number exact = 3, prefix = 14, "Carro 4125" accepted, ≥ 2 digits; only when the fleet is passed (overload keeps today's callers typed). Tests in `search.test.ts`. Rendering: SYSTEM, diff below. |
| r1-accessibility | HIGH 4 focused row under the sheet edge or bar | applied by construction, `Panel.tsx`: the scroll area now ends above the bar at every snap (margin = offset + bar band), so no `scroll-padding` is needed. Verified: 14 Tab stops in a line view at peek, half and full, all on screen above the bar. |
| r1-accessibility | MEDIUM route focus and title | applied, `App.tsx` + `router.ts` (`lastNav`, `setFocusCapture`): focus to the view heading, Back refocuses the activated control, title names the view. Walk below. |
| r1-accessibility | MEDIUM status messages | applied, `App.tsx` `StatusRegion` (one `role=status`, present from first paint: result counts, loading, connection); `role` removed from notices and the chip. `Empty`/`Loading` roles: SYSTEM, diff below. |
| r1-accessibility | LOW forced colors | applied for `.grabber span`, `.chip-status .dot`; `.conf` is SYSTEM's. Not emulated. |
| r1-accessibility | LOW `App.tsx:56-60` count only in `title` | applied, `App.tsx`: sr-only ", N ônibus acompanhados em toda a frota". |
| r1-accessibility | LOW landmarks | applied, `Panel.tsx` `<main id="painel" aria-label="Painel">` in both forms, desktop `aside` → `div`; `App.tsx` sr-only `<h1>` (views keep `h2`, per Vercel). |
| r1-vercel | MEDIUM focus on navigate and Back | applied (as above). |
| r1-vercel | MEDIUM links are links | applied for tabs, `App.tsx` (`<a href>`, modifier and middle clicks pass through); `router.ts` exports `hrefFor` for SYSTEM's rows. |
| r1-vercel | MEDIUM `<h1>` and skip link | applied, `App.tsx`, `app.css` `.skip` (fixed, shown on focus; moves focus by hand, since a hash navigation fires `popstate`). Home `<h2>` is SYSTEM's (present). |
| r1-vercel | MEDIUM grabber hit size | applied (gesture row). |
| r1-vercel | LOW page title | applied, `App.tsx`: "407 Boa Esperança / Porto · Baú", stop name, "Carro 10289 · Baú"; tabs keep "Baú". |
| r1-vercel | LOW URL state for tabs and query | applied, `url.ts`, `router.ts`: `?busca=<texto>` (replaced on input) and `?aba=perto\|favoritos`; existing params unchanged and ranked above them. Tests in `url.test.ts`, `router.test.ts`. |
| r1-vercel | LOW tooltip-only information | applied: both `title`s removed; the age's meaning is visible ("atualizado há …"). |
| r1-vercel | LOW side safe areas | applied, `.nav`, `.sheet`, `.map-controls`, `.panel.side`, `.skip`. Landscape notch not observed. |
| r1-vercel | LOW preconnect and dark theme-color | applied in part: `preconnect` to `https://tiles.openfreemap.org` only. Rejected for `https://zn5.sinopticoplus.com`: the page never contacts it (`REST_BASE`/`SOCKET_URL` in `config.ts` are unused; the feed is same-origin `/api/vehicles`). |
| r1-vercel | LOW `app.css:367-373` side nav radius | applied: side panel 16, side nav 6, tabs concentric. |
| r1-vercel | HIGH `search.ts:5` vehicle results | data side applied (see a11y HIGH 1). |
| r1-polish | MEDIUM row 2 tab bar strip | applied, `app.css` (spread shadows deleted) + `Panel.tsx` (scroll area ends above the bar). |
| r1-polish | MEDIUM row 5 attribution control | applied, `app.css`: raised surface, `--shadow-menu`, (i) repainted from `currentColor` with a mask, our focus ring. Hit size still 24 px (library control, not changed). |
| r1-polish | MEDIUM row 6 shadow-only edges | applied for `.panel.side .nav-tab[aria-current]`; `.map-msg`, `.badge` are SYSTEM's. |
| r1-polish | LOW row 7 nested radii | applied: `.ctrl` and `.nav-tab` = 12 − 4 − 1, side tabs = 6 − 4 − 1, controls 12, sheet and side panel 16. `.search .icon-btn` is SYSTEM's. |
| r1-polish | LOW `App.tsx:256-261` active tab glyph | applied, `App.tsx`: `filled` on home, stop and star. |
| r1-polish | LOW `App.tsx:115` theme icon pop | follow-up: needs a CSS rule in SYSTEM's `.theme-btn` block; diff below. |
| r1-slop | MEDIUM `App.tsx:256-261` remove Buscar tab | rejected: an IA change for the owner; `references/surfaces.md` names four tabs and Vercel's URL-state row (applied) treats them as navigation. |
| r1-slop | LOW notice stripe | applied, `app.css` `.notice`. |
| r1-typography | MEDIUM px sizes in my blocks | applied: `.nav-tab` label-12, `.chip-status` label-14 (500), attribution 0.75rem. |
| r1-typography | LOW `text-wrap: pretty` on `.notice` | applied. |
| r1-writing | MEDIUM `App.tsx:62` "Atrasado" | applied: "Dados atrasados". |
| r1-writing | MEDIUM `App.tsx:89-92` "é de há" | applied: "a posição mais recente chegou há 3 min." |
| r1-writing | LOW `App.tsx:63-65` age without noun | applied with two limits seen at 320 px: "Ao vivo · atualizado há 23 s"; below 360 px the noun drops before "há" (never before "agora"); off the live state an age under 5 s is not shown, so "Sem conexão agora" cannot occur. |
| r1-writing | LOW `App.tsx:98` "Itinerários" | applied: "Trajetos". |
| r1-writing | LOW `App.tsx:59` parenthetical title | applied (now sr-only text, see a11y LOW). |
| r1-colors | LOW text tokens as fills (status dot, grabber, notice edge) | applied in my blocks: dot and grabber on `--color-bg-indicator`/`--color-bg-track`, notice edge removed. |
| r1-worst-case | LOW `router.ts:23` query lost on refresh or second tab | applied, `router.ts`. Verified: reload and a second tab on `?busca=Getúlio` keep the text and its 4 results; Back from that deep link lands on Início. |

Counts: 49 applied (some in part, as stated in the row), 1 rejected, 1 follow-up; 4 rows are another owner's.

## Keyboard walk

`http://127.0.0.1:5180/?fake=1`, Chromium via Playwright, real `Tab`/`Enter`, browser Back. "Visible" = on screen, topmost at its centre, not under the tab bar. Same results at 1280x800 and 390x844 except where noted.

| Step | Key | Focus target | Visible |
| --- | --- | --- | --- |
| Home | Tab | skip link "Ir para o painel" | yes |
| Home | Tab | map canvas (MapLibre) | no: its centre is covered by markers (MAP's) |
| Home | Tab | attribution (i), then theme button | yes |
| Home | Tab | desktop: tabs "Início", "Buscar" (links); phone: sheet handle | yes |
| Search | Tab | search field | yes |
| Search | type "407" | stays in field; live region "1 resultado." | yes |
| Search | Tab | result row "407 Boa Esperança / Porto" | yes |
| Open line | Enter | view heading `h2` "Boa Esperança / Porto"; title "407 Boa Esperança / Porto · Baú" | yes |
| Switch direction | Tab, Enter | stays on the direction card; URL gains `sentido` | yes |
| Open stop | Tab, Enter | `h2` "Rua Estevão de Mendonça, 1550"; title = stop name | yes |
| Follow a bus | Tab, Enter | `h2` of the vehicle view; title "Carro 10289 · Baú" | yes |
| Back | Back | the arrival row that opened the bus | yes |
| Back | Back | the stop row that opened the stop | yes |
| Back | Back | the search result row; URL `?busca=407`, field "407" | yes |
| Phone, sheet at peek | Tab ×14 in a line view | every row | yes, above the bar |
| Phone, sheet at half | Tab ×14 | every row | yes |
| Phone, sheet at full | Tab ×14 | every row | yes |

Focus rings showed on every stop (`:focus-visible`).
Back restore needs a stable description: links use `href`, buttons their `aria-label` or leading text. The arrival row's `aria-label` contains the ETA ("em 7 minutos"), so once that minute changes Back falls back to the heading; SYSTEM's row links fix this.

## For another owner

MAP, `src/map/controller.ts` (padding ignores the bottom and top safe areas):

```diff
-import { ..., NAV_SPACE, ..., SHEET_TOP_GAP, ... } from '../state/layout';
+import { ..., navSpacePx, safeTop, ..., SHEET_TOP_GAP, ... } from '../state/layout';
 ...
-        top: wide ? 16 : SHEET_TOP_GAP,
-        bottom: wide ? 16 : bottom + NAV_SPACE,
+        top: wide ? 16 : SHEET_TOP_GAP + safeTop.value,
+        bottom: wide ? 16 : bottom + navSpacePx.value,
```

SYSTEM, `src/ui/views/Home.tsx` (render the vehicle kind; the live-region count in `App.tsx` already passes the fleet the same way):

```diff
-import { favorites, network, searchIndex } from '../../state/app';
+import { clock, favorites, getEngine, network, searchIndex } from '../../state/app';
 ...
-  const results = search(idx, q);
+  const fleet = (getEngine()?.views(clock.peek()) ?? []).map((v) => v.fix);
+  const results = search(idx, q, undefined, fleet);
 ...
-        r.kind === 'line' ? (
+        r.kind === 'vehicle' ? (
+          <li key={`v${r.id}`}>
+            <a class="row" href={hrefFor({ view: 'vehicle', vehicleId: r.id })} onClick={...}>
+              <span class="row-icon" aria-hidden="true"><IconBus size={20} /></span>
+              <span class="row-main">Carro <span class="id">{r.prefixo}</span></span>
+            </a>
+          </li>
+        ) : r.kind === 'line' ? (
```

SYSTEM, `src/ui/common.tsx`:

```diff
-        <h2 tabIndex={-1} translate={...}>
+        <h2 tabIndex={-1} data-view-heading translate={...}>
 ...
-    <div class="empty" role="status">
+    <div class="empty">
 ...
-    <div class="empty loading" role="status">
+    <div class="empty loading">
```

(`App.tsx` already matches `.view-head h2`, so the attribute is a stable hook, not a blocker. The one live region is `StatusRegion` in `App.tsx`.)

SYSTEM, rows as links: import `hrefFor` from `src/state/router.ts`; Back restore then works by `href`, ETA changes included.

SYSTEM, `.search` (optional): `margin-top: 0` gives back 4 of the 16 px the 44 px handle added at peek.

SYSTEM, theme icon cross-fade (polish LOW): with `App.tsx` rendering both icons, `<span class="swap" data-on={!dark}><IconMoon /></span><span class="swap" data-on={dark}><IconSun /></span>`, the CSS goes in `.theme-btn`:

```diff
+.theme-btn { display: inline-grid; }
+.theme-btn .swap { grid-area: 1 / 1; transition-property: opacity, filter, scale; transition-duration: 300ms; transition-timing-function: cubic-bezier(0.2, 0, 0, 1); }
+.theme-btn .swap[data-on='false'] { opacity: 0; scale: 0.25; filter: blur(4px); }
```

e2e: no selector changed. `panel(page)` now resolves to the `main` landmark; `getByRole('status')` resolves to the one sr-only region, which Playwright treats as visible (checked). The `home-panel.png` snapshot will differ (tab bar, notices, handle height).

## Gates

- `pnpm typecheck`: pass (94 + 28 files), after SYSTEM's `translate` fixes landed; earlier runs failed only in `common.tsx:47`, `Home.tsx:110`, `LineView.tsx:155`, `StopView.tsx:75`.
- `pnpm lint`: pass (137 files).
- Format: my 15 files pass `bun fmt --check`. `pnpm check` exits 1 on `test-results/.last-run.json`, a generated e2e artifact, not a source file.
- `vitest run`: 228/229 pass; `src/engine/perf.test.ts` "views() averages under 1 ms" failed under the parallel run and passed alone. Earlier, `src/state/vehicles.test.ts:82` failed on SYSTEM's non-breaking space, since fixed. New: `sheetPhysics.test.ts` (6), `router.test.ts` (4), new cases in `url.test.ts` and `search.test.ts`.
- `pnpm build`, `pnpm e2e`, `pnpm perf --check`: not run (integration pass).

## Not verified

- Real touch: every drag, flick, cancel and second-finger result above comes from mouse or synthetic `PointerEvent`s in headless Chromium. Native touch cancellation, scrolling at full and panning next to the sheet edge were not run.
- Safe-area insets other than 0, landscape notch, the Android keyboard with `interactive-widget`, iOS Safari, an installed PWA's splash colour.
- Screen readers: the live region and landmarks were checked by role and text, not heard.
- Forced-colors mode was not emulated.
- Spring feel on a low-end phone (frame pacing) was not measured; the spring writes one transform per frame on the sheet and the control stack only.
