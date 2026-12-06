# Conflicts between Vercel rules and Parada constraints

Load when a Vercel rule seems to fight a measured Parada constraint.
Each entry states both sides and the resolution; an entry marked **open** needs the owner or UI engineer.
A resolution here outranks the vendored skills and ranks below `docs/DESIGN.md` (`SKILL.md` → "Decision authority").

## conflict/title-case

- **Vercel:** headings and buttons use Title Case (Chicago) (`.agents/skills/web-design-guidelines/references/command.md` → "Content & Copy").
- **Parada:** pt-BR capitalises only the first word and proper nouns; DESIGN → "Type" fixes sentence case.
- **Resolution:** sentence case. The guidelines page itself lists Title Case under "Vercel-specific … They aren't universal guidelines", and Vercel's `design.md` and writing guidelines ask for sentence case headings.

## conflict/contrast-metric

- **Vercel:** "prefer APCA over WCAG 2" (`docs/vercel/web-interface-guidelines.md` → "Design"); `docs/vercel/design.md` → "Accessibility and responsive behavior" asks for WCAG AA.
- **Parada:** every pair in DESIGN is measured as a WCAG 2 ratio; WCAG 2 AA is the legal and audit standard.
- **Resolution:** WCAG 2 AA stays the pass/fail gate; APCA Lc is recorded beside it for new text pairs when the UI engineer measures them, and used to choose between two passing options. Neither metric alone covers glare (`coverage-gaps.md` → `gap/sunlight`).

## conflict/body-size

- **Vercel:** body 16/24 (`docs/vercel/design.md` → "Foundation values"); inputs at least 16 px (`web-interface-guidelines.md` → "Interactions").
- **Parada:** body 15 px (`--text-body`) to fit a 400 px panel and a 56 px row; the search input is 16 px.
- **Resolution (owner, 2026-12-05):** body text follows the Geist roles: copy-16 for body and input, label-16 for row titles, copy-14 for notices and hints, label-13 for meta lines, label-12 as the smallest size, all in `rem` (DESIGN → "Type"). Inputs stay at 16 px (`rule/input-16px`).

## conflict/geist-typeface — settled

- **Vercel:** Geist Sans for everything, Geist Mono for identifiers (`docs/vercel/design.md` → "Typography and rhythm"); preload critical fonts (`web-interface-guidelines.md` → "Performance").
- **Parada:** system font stack so no download competes with first load; entry chunk 35 411 B gzip, gated at 0 B tolerance (`.perf/README.md`).
- **Resolution (owner, 2026-12-05):** Geist is adopted. Geist Sans and Geist Mono are self-hosted variable woff2 files in `public/fonts/` with `OFL.txt`, `font-display: swap`, and a metric-matched local fallback face (`src/ui/styles/tokens.css`). Neither file is preloaded (checked 2026-12-05, r3): a `<link rel="preload">` downloads even when "Economia de dados" or Save-Data is on, and AGENTS.md → "Data rules" says the saver skips the web fonts (`startSaver` points the font tokens at system stacks, so an unused `@font-face` is never fetched). Mobile data (priority 3) beats the preload rule; the cost is a swap on the first visit, after which the service worker serves the fonts. Geist Mono carries timetable clock times, the fleet number and the stop id, never their sentence; line numbers stay in Sans, tabular. Map labels stay on the map style's Noto glyphs. Both are precached by the service worker. Bytes: Latin-subset variable files, 28 240 B (Sans) and 22 248 B (Mono), down from 69 488 B and 71 212 B unsubsetted; latin-ext is not needed for pt-BR (`geist-foundations.md` → "The Geist typefaces in Parada"). Fonts are not JS, so the 45 kB gzip entry budget is unaffected; `pnpm perf --check` measures the rest, and the accepted cost is in `docs/EVIDENCIAS.md`.

## conflict/theme-switch

- **Vercel:** "light and dark themes are implicit; do not add a visible switcher" (`docs/vercel/design.md` → "Color, surfaces, and boundaries").
- **Parada:** a theme switch sits top-right (DESIGN → "Layout"), because a rider in direct sun or a dark stop may need the other theme than the system's.
- **Resolution:** keep it. That `design.md` rule is written for documents and marketing pages read at a desk; Parada is a tool used outdoors. The default still follows the system.

## conflict/radii — settled

- **Vercel:** restrained radii, 6 for controls, 8 for surfaces (`docs/vercel/design.md` → "Foundation values"); Geist materials stop at 16 for fullscreen.
- **Parada:** up to 24 px for the sheet, side panel and tab bar, concentric with 12 px children (DESIGN → "Space, shape, elevation").
- **Resolution (owner, 2026-12-05):** radii follow Geist materials: 6 for controls, tags and the plate; 12 for surfaces (rows, cards) and floating chrome (status chip, control group, tab bar); 16 for the sheet and side panel. Pills are gone. Inner radii are concentric: outer radius minus inset minus border (`rule/nested-radii`).

## conflict/url-state-scope

- **Vercel:** "URL reflects state … anytime `useState` is used" (`web-interface-guidelines.md` → "State & Navigation"; guidelines page → "Deep-link everything").
- **Parada:** line, direction, stop and bus are in the URL (`src/state/url.ts`). Map camera and sheet snap are not: writing them on every pan would flood history and the camera follows the selection anyway. The four tabs (Início, Buscar, Perto, Favoritos) are not in the URL today.
- **Resolution (owner, 2026-12-05):** selection state in the URL, gesture state out. The tabs (`?aba=perto|favoritos`) and the typed search query (`?busca=`) live in the URL too, replaced on input so typing does not flood history. Map camera and sheet snap stay out.
- **Also out (r3, 2026-12-05):** list expansions ("Mostrar mais" partidas in a stop, "Ver todas as opções" and "Pontos perto do destino" in Como chegar). They are a longer view of the same selection, reset when the selection changes, and a shared link should open the short list a rider scans first; in the URL they would also make Back undo an expansion instead of leaving the view.

## conflict/intl-format

- **Vercel:** dates, times and numbers through `Intl.*` (`web-interface-guidelines.md` → "Content & Accessibility").
- **Parada:** the UI is pt-BR only; `formatClock` (`src/state/time.ts`) builds "HH:MM" by hand and runs for every row on every tick.
- **Resolution:** a hand-written formatter is allowed when it is pure, pt-BR only, and its output is tested to match `Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })` for the hours it handles. New formats use `Intl` with a cached formatter instance.

## conflict/favourite-undo — open

- **Vercel:** destructive actions need confirmation or an undo window (`web-interface-guidelines.md` → "Feedback").
- **Parada:** removing a favourite is one tap on the star (`FavButton`); a confirmation dialog would add a step to a reversible action.
- **Resolution proposed:** no confirmation; an undo affordance in the favourites list when a favourite is removed there. Needs a decision, because Parada has no toast or snackbar component yet.

## conflict/virtualization

- **Vercel:** virtualize lists over 50 items, e.g. with `virtua` (`web-interface-guidelines.md` → "Performance").
- **Parada:** a new dependency costs bytes against a 0 B-tolerance gate and needs the owner's approval.
- **Resolution:** use `content-visibility: auto` (zero bytes) first, and measure with `pnpm perf --check`; a library only with the owner's approval and a measured win.
- **Measured (r3, 2026-12-05):** the longest list is a line's stops: 25 of 270 trajetos pass 50 stops, the longest has 83 (`public/data/network.json`). Both long lists use `content-visibility: auto` with a remembered intrinsic size: the line view's `.timeline li` (`app.css`) and the Como chegar ridden-stops list (`plan.css`, `.ridden.long-list`). The row focus ring is drawn inside the row (`outline-offset: -3px`), so the paint containment does not clip it. No library.

## conflict/page-overscroll

- **Vercel:** suppress rubber-band bounce only on `<html>` inside `@media (pointer: fine)`, keeping pull-to-refresh on touch (`web-interface-guidelines.md` → "Touch & Drag").
- **Parada:** `body` sets `overscroll-behavior: none` everywhere (`src/ui/styles/app.css`), because the page is a full-screen map where pull-to-refresh would fight a pan.
- **Resolution:** keep Parada's. A map application has no page scroll to refresh; the feed refreshes itself.

## conflict/tooltips-on-touch

- **Vercel:** inline help first, tooltips last; delay the first tooltip (`web-interface-guidelines.md` → "Content & Accessibility", "Touch & Drag").
- **Parada:** several elements carry a `title` attribute (plates, confidence bars), which touch devices never show.
- **Resolution:** a `title` is never the only place information lives; the same text must be visible or in the accessible name. Remove a `title` that duplicates an `aria-label`.

## conflict/view-transitions-scope

- **Vercel:** the `react-view-transitions` skill says to implement every applicable pattern.
- **Parada:** DESIGN → "Motion" keeps motion to the sheet, press feedback and camera eases; the map's frame budget is measured.
- **Resolution:** DESIGN wins; see `.agents/skills/react-view-transitions/PARADA-ADAPTER.md`.

## conflict/skip-link — settled

- **Vercel:** a "Skip to content" link (`web-interface-guidelines.md` → "Content & Accessibility").
- **Parada:** the page is a map and a panel; there is no long header to skip; whether the map controls come before the panel in tab order has not been checked for this file.
- **Resolution (owner, 2026-12-05):** a skip link exists: "Ir para o painel", first in the tab order, visible on focus, targeting the panel. Verify tab order in `e2e/specs/keyboard.spec.ts`.

# MengTo skills versus Vercel rules: retired

The second style these entries governed, Vidro, was removed on 2026-12-05 at the owner's request (`docs/design/glass-t3code.md`; spec archived in `docs/design/arquivo/DESIGN-TEMA-2.md`).
Vercel's side now holds everywhere: opaque surfaces, flat 1 px edges, no rim motion, radii 6 / 12 / 16 (`conflict/radii`), monochrome chrome, no style switch.
The former entries (`conflict/glass-material`, `conflict/gradient-rim`, `conflict/perimeter-motion`, `conflict/capsule-radii`, `conflict/chrome-hue`, `conflict/style-switch`) are kept in the archived spec's history only; do not reopen them without an owner request.
`no-ai-design-slop` and `audit-ai-design-slop` do not conflict with Vercel's rules and stay in force.
