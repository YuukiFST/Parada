# Geist foundations, as guidance for Parada's tokens

Load when proposing or reviewing a token value: a colour step, a type size, a radius, a shadow.
Geist is Vercel's design system (`docs/vercel/FONTES.md` → source 3).
Since round 1 (2026-12-05) Parada adopts Geist: the Geist Sans and Geist Mono typefaces, the type roles, the 4 px spacing, the material radii and the colour-step jobs (`conflicts.md` → `conflict/geist-typeface`).
Parada keeps its own hues (cool neutral ramp, IDA blue, VOLTA orange) and its own measured contrast; the values are in `docs/DESIGN.md`, owned by the UI engineer.

## Colour: one step, one job

Geist teaching: each colour scale has ten steps, each with a fixed job: 100 default background, 200 hover background, 300 active background, 400 default border, 500 hover border, 600 active border, 700 high-contrast background, 800 hover high-contrast background, 900 secondary text and icons, 1000 primary text and icons.
Use solid gray for text, icons, fills, borders and dividers; gray-alpha only where the background must show through (shadows, overlays); keep shadows translucent; draw each border once.
Source: https://vercel.com/geist/colors.md → "Scales", "Choose gray or gray-alpha", "Colors 1–3" to "Colors 9–10".

In Parada: the same idea is already enforced by tier 2 roles in `tokens.css` (components read `--color-*` roles, never `--gray-*` primitives).
Use the Geist step logic as a test for a new role: a hover state is one step darker than its rest state, an active state one more, and the border of a control is a border step, not a text step.
Parada's ramp is cool (OKLCH hue ≈ 258) and Geist's is neutral; keep Parada's.

## Contrast targets

- Geist's colours page calls the system "high contrast, accessible" but states no numeric target.
- The Web Interface Guidelines say "Meet contrast—prefer APCA over WCAG 2" (`docs/vercel/web-interface-guidelines.md` → "Design").
- Vercel's `design.md` says "Meet WCAG AA" (`docs/vercel/design.md` → "Accessibility and responsive behavior").

Parada measures WCAG 2 ratios today (`docs/DESIGN.md` → "Direction colours", "Neutrals and roles"); the resolution is in `conflicts.md` → `conflict/contrast-metric`.

## Type roles

Geist teaching: type is a set of named roles, each a fixed size, line height, tracking and weight: headings 72 to 14, labels 20 to 12 (single line, room for icons; 13 tabular for numbers), copy 24 to 13 (multi-line), buttons 16/14/12.
Source: https://vercel.com/geist/typography.md → "Headings", "Label", "Copy", "Buttons".

`docs/vercel/design.md` → "Foundation values" gives the numbers: body 16/24, compact 14/20, labels 13/18; headings 24/32, 20/26, 16/24; weights 400 body, 450 headings, 500 labels, 600 sparingly; tracking −0.04em at 24 and 32 px, −0.02em below.

In Parada: the roles are tokens in `rem` (`--size-*` and `--lh-*` in `tokens.css`, weights 400/500/600 only); no font size outside them (`docs/DESIGN.md` → "Type").
Body is copy-16, the search input 16 px (no iOS zoom on focus); label-12 is the smallest size (`conflicts.md` → `conflict/body-size`).

## Materials: radius and shadow by elevation

Geist teaching: surfaces on the page use radius 6 (base, small) or 12 (medium, large); floating elements: tooltip 6, menu 12, modal 12, fullscreen 16; shadows grow with lift.
Source: https://vercel.com/geist/materials.md → "Surface", "Floating".
`docs/vercel/design.md` → "Foundation values": radius 6 for controls, 8 for surfaces, hairlines 1 px.

In Parada: `--radius-control` 6, `--radius-surface` 12, `--radius-floating` 12, `--radius-fullscreen` 16 (sheet, side panel), inner radii concentric (outer minus inset minus border) (`docs/DESIGN.md` → "Space, shape, elevation").
Radius and shadow encode elevation, and a child's radius never exceeds its parent's (also `web-interface-guidelines.md` → "Design": "Nested radii").

## Spacing and grid

Geist and `design.md` use a 4 px base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 (`docs/vercel/design.md` → "Foundation values"); pages use a 12/6/4-column grid (`design.md` → "Grid and alignment").
Parada's `--space-*` tokens are on the same 4 px base plus a 2 px step.
The column grid is for documents and marketing pages; Parada's panel is a single 400 px column over a map, so the grid does not apply, but "every element aligns to a shared edge" does.

## The Geist typefaces in Parada (adopted 2026-12-05)

- **Licence:** SIL Open Font License 1.1 (latest release `v1.9.2`, 2026-11-06); `public/fonts/OFL.txt` ships beside the files. OFL allows bundling and self-hosting; the font may not be sold alone, and a modified version may not use the reserved name (a subset keeps the name, as the OFL FAQ allows for subsetting by the user).
- **Files:** `public/fonts/Geist-Latin.woff2` (28 240 B) and `public/fonts/GeistMono-Latin.woff2` (22 248 B): the variable files of the `geist` 1.9.2 npm package, subset with `pyftsubset` (fontTools, run once through `uvx`, nothing added to `package.json`) to the Latin range (U+0000–00FF plus general punctuation, arrows U+2190–2193, U+2212, U+2248), every pt-BR letter, the `wght` axis 100–900 and the `tnum`/`case` features kept. The unsubsetted files were 69 488 B and 71 212 B. A new cut gets a new file name: `/fonts/*` is served `immutable` (`public/_headers`).
- **Loading:** `font-display: swap`; only Sans is preloaded (`index.html`); both are precached by the service worker (`vite.config.ts` `globPatterns` includes `woff2`), so offline keeps the typeface. Mono downloads only when a timetable time, fleet number or stop id is on screen.
- **No reflow on swap:** a local fallback face with Geist's measured width and vertical metrics (`size-adjust` 102 %, ascent 99 %, descent 29.4 % over Arial; Mono 100 % over Courier New) in `tokens.css`; measured in `docs/design/review/r1-integration.md` → step 2.
- **Map labels are separate:** bus and stop labels use the map style's Noto Sans glyphs; Geist is the panel's typeface only.
- **Budget:** fonts are not JS, so the 45 kB gzip entry budget does not move; the bytes show in `build.precache_bytes` and the load timings of `pnpm perf --check` (accepted in `docs/EVIDENCIAS.md`).
