> Retired on 2026-12-05 at the owner's request: Baú keeps one Vercel-aligned style; glass over a moving map cost legibility and frame time for no gain in the rider's task (`docs/design/glass-t3code.md`).

# Baú: second visual style, "Vidro"

Specification of the second, rider-switchable visual style, as it ships.
Status: specified 2026-12-05; built 2026-12-05; reworked twice the same day: after the owner's review ("the corners got rounder, only that; I saw nothing else different"), then after the planner's review that the material itself was still invisible.
Review, measurements and gates: `docs/design/review/vidro-implementation.md`.
The builder is the UI engineer (`AGENTS.md` → "Ownership").

The owner asked for it in these words (translated): "If these skills end up hurting Vercel's design system, add a theme the user can switch to and follow the skills there: the main, default theme follows Vercel's design system 100 %, and another theme is based on these skills."
After the first build, the owner added: Vidro must read as glass at first glance, and Padrão stays untouched.
The skills are the MengTo skills vendored in `.agents/skills/` (`.agents/skills/VENDORED.md` → "Source 2: MengTo").
Every place they contradict a Vercel rule is in `.agents/skills/product-design/references/conflicts.md` → "MengTo skills versus Vercel rules".

## What changed in the rework

The first build followed the accepted spec: a 0.90 fill, blur on four small floating controls, opaque panes.
At 0.90 the map barely showed through, so the only visible change was the rounder corners.
The rework keeps every honesty cue, the map, the sprites, the direction colours and the type sizes, and changes the material:

1. **The backdrop is clamped, then the fill is lowered.** A filter chain after the blur maps any map pixel into a narrow luminance band per theme ("Glass material"). The fill alpha is then chosen against that band, not against pure black and white: 0.40 in light and 0.30 in dark, against 0.90 before.
2. **The panes are glass too.** The sheet and the side panel use the same material, so the map moves behind the largest surface a rider sees.
3. **Material cues from the skills:** a specular top edge, a gradient rim, an inner glow for thickness, a layered drop shadow, a sheen on light panes, capsules, inset docks with a pale selected segment, pale icon wells, and a fingertip press with a release wave.
4. **Inner glass.** Tags, timetable times and status-coloured text sit on a lighter inner glass, because green and amber text need a lighter face than the pane gives.
5. **No sheen in dark.** Any white over dark glass lowers blue-400 text (IDA) under 4.5:1.

## What changed in the third pass (material only)

The second pass still clamped the panes so hard that a light sheet read as plain white and a dark sheet as a slightly darker panel: what differed was the radii, a dock and the icon wells.
The third pass changes the material only; Padrão stays pixel-identical.

1. **Three layers instead of one glass.** Chrome (chip, map controls, phone tab bar) keeps a hard clamp, because text sits right on it.
   Panes (sheet, side panel) are bare glass with a soft clamp and an 8 px blur, so roads, the route line and buses show through the margins, the grab zone, the header strip and the gaps.
   Every block of text in a pane sits on a **frost plate**: a second, more opaque glass plate inset in the pane with its own hairline, whose fill is chosen against the pane's worst face.
2. **Edge optics.** A 2 px ring (3 px on the panes) is a `::before` with its own `backdrop-filter` (stronger brightness and saturation than the body), masked to the edge, so the rim visibly lifts and saturates what is behind it.
   Its gradient runs from a bright specular top-left lip to a darker refracted band at the bottom-right.
3. **Thickness and float.** Panes get an inner shadow at the foot and a specular top edge; both themes get a sheen across the panes; drop shadows are larger, softer and layered.
4. **Tone.** Light is cool frosted glass (`#f0f4f9`, `#dae2ec` tints), not paper white; dark is smoky glass lighter than Padrão's graphite, with a bright rim.
   The selected segment, the filled button and the active tab are raised glass pills with an inner glow.
5. **Backdrop roots.** In Chromium an element with `backdrop-filter` becomes the backdrop root of its descendants, so a ring inside a filtered pane would only see the pane.
   The surface element therefore carries no filter: its `::after` (z-index −1) is the glass body and its `::before` (z-index 1) the ring, and both sample the real map.

## Name and key

| | Default style | Second style |
| --- | --- | --- |
| Rider sees, in the switcher | Padrão | Vidro |
| Internal key | `padrao` | `vidro` |
| Root attribute | none (`data-style` absent) | `data-style="vidro"` |
| Design source | Vercel/Geist, `docs/DESIGN.md` | this file, built on the MengTo skills |

"Vidro" names what the rider sees (glass over the map) in one plain pt-BR word, without a brand or a technique name.
Neither style uses Vercel's or MengTo's name, logo or brand assets.

## Switch

- The style is an axis independent of light and dark: `data-style` sits on `<html>` next to `data-theme`, and the four combinations (Padrão claro, Padrão escuro, Vidro claro, Vidro escuro) all exist.
- State: a signal `stylePref` (`'padrao' | 'vidro'`) beside `themePref` in `src/state/theme.ts`, persisted in `localStorage` under `bau:estilo` through `safeLocalStorage()`, with the same try/catch as `bau:tema`.
- Default: `padrao`. A missing, unreadable or unknown stored value means `padrao`, and choosing Padrão removes the key, so the default style needs no storage.
- The attribute is written synchronously in `startTheme()` before the first render, so a Vidro rider never sees a Padrão frame first. The stored glass step-down (`bau:vidro-blur`) is copied to `data-glass` at the same time.
- The light/dark button keeps its behaviour and accessible names ("Usar tema claro", "Usar tema escuro") in both styles.
- The map style URL, the map palette (`src/map/palette.ts`) and every `--map-*` and `--dir-*` token do not read `data-style`.

## Switcher

- Place: the last section of the Início view (`src/ui/views/Home.tsx`), after everything a rider opens Início for, so it never pushes a favourite or a nearby stop down.
  It is not a new floating control: the top bar keeps the status chip and the light/dark button only.
- Markup: a `<fieldset>` whose `<legend>` reads "Estilo visual", holding two native radio inputs labelled "Padrão" and "Vidro", drawn as a two-segment control.
  The group's accessible name is "Estilo visual"; arrow keys move between the two options, as native radios do.
- Changing the style applies at once, with no confirmation and no reload.
- E2E: `e2e/specs/style.spec.ts` checks the name, keyboard selection, persistence across a reload with a theme change, and that Padrão removes the key.

## What changes and what stays identical

Identical in both styles, value for value:

- The map: basemap, muting, routes, chevrons, stops, labels, my-location dot, camera motion.
- The bus marker (`src/map/busIcon.ts`) and every state it draws: 0 of 37 sprite images differ per theme (`docs/design/r2/before/sprites.png`).
- Direction colours and their second cues, status hues, and the 3 px focus ring.
- Typeface, every type role and size, weights, tabular figures.
- Every honesty cue: `Eta`, `Planned` with "programado", "linha provável" and "~", the "ao vivo" tag and live dot, confidence bars, position notes, "posição antiga", offline and stale wording.
- The line plate (dark plate, 6 px radius, direction stripe) keeps its shape and fill: the plate is Baú's destination-sign signature.
- Spacing, layout, hit areas (`--hit` 44 px, `--control` 48 px), sheet motion and its spring.

Changes shape or material in Vidro:

| Component | Material | Shape |
| --- | --- | --- |
| Status chip (`.chip-status`) | chrome glass, refracting ring, highlight, sheen in light | capsule |
| Light/dark button (`.theme-btn`) | chrome glass with a pale icon well, gradient ring | circle |
| Map control group (`.ctrl-group`, `.ctrl`) | chrome glass, refracting ring; each button a pale icon well | capsule, circular buttons |
| Phone tab bar (`body > #app > .nav`) | chrome glass dock, refracting ring; selected tab a raised pill | capsule, capsule segments |
| Desktop tab row (`.panel .nav`) | frost dock inside the pane; selected tab a raised pill | capsule, capsule segments |
| Sheet and side panel (`.sheet`, `.panel`) | pane glass, ring (refracting on the sheet only), depth, sheen | 24 px |
| Text blocks in a pane (sections, lists, notes) | frost plate with a hairline | 24 px |
| Direction selector (`.segmented`) | frost dock; chosen direction a raised pill with its direction ring | 16 px cards |
| Tags, timetable times, warning text | lighter inner glass | 6 px tags, 16 px notes |
| Filled button (`.btn`) | unchanged colours, raised pill with inner glow; travelling rim on hover or focus | capsule |
| Quiet buttons in a pane (`.btn-quiet`) | frost plate | capsule |
| Icon buttons (`.icon-btn`) | pale icon well | circle |
| Search field (`.search`) | frost with an inset shade | capsule |
| Rows | unchanged colours over a frost plate | 16 px hover and selected shapes |
| Style switcher | inset dock; selected a pale segment | capsule |
| Map message (`.map-msg`) | opaque, as in Padrão | 16 px |

## Token delta

Values against `src/ui/styles/tokens.css`.
New tokens get a default equal to the old value, so the default style renders pixel-identical.

### New tokens (both styles)

| Token | Default | Vidro | Why |
| --- | --- | --- | --- |
| `--radius-plate` | `6px` | `6px` | the plate stops reading `--radius-control`, so Vidro can round controls without touching it |
| `--radius-tag` | `6px` | `6px` | same, for tags and timetable times |
| `--press-scale` | `0.97` | `0.96` (`1` under reduced motion) | `moss-glass-controls/SKILL.md`: "a small scale change" |
| `--dur-press-in` | `var(--dur-press)` (120 ms) | `85ms` | `moss-glass-controls/SKILL.md`: "over roughly 85ms" |
| `--dur-press-out` | `var(--dur-press)` (120 ms) | `180ms` | `moss-glass-controls/SKILL.md`: "a softer 150–220ms release" |

The glass tokens below exist only under `[data-style='vidro']`.
No `backdrop-filter`, not even `blur(0)`, is declared for the default style: any non-`none` value creates a backdrop root and a compositing pass.

### Shape

| Token | Default | Vidro | Source |
| --- | --- | --- | --- |
| `--radius-control` | 6 | `999px` (capsule, circle when square) | `moss-glass-controls/SKILL.md` (description): "glass action pills" |
| `--radius-surface` | 12 | `16px` | `moss-glass-controls/SKILL.md`: "Let a card inherit the same radii" |
| `--radius-floating` | 12 | `999px` | floating chrome becomes capsules |
| `--radius-fullscreen` | 16 | `24px` | `glass-dark-ui/SKILL.md` → "Glass Panel Pattern": `border-radius: 24px` |

Inner radii stay concentric without new values: `calc(var(--radius-floating) - var(--space-1) - 1px)` resolves to 994 px, still a capsule inside a capsule (`rule/nested-radii`).

### Glass material

A translucent fill composites with whatever is behind it.
The blur only averages that backdrop, so without a clamp the worst case is the fill over pure black or pure white, which is what forced the 0.90 fill of the first build.
Vidro clamps the backdrop first, in the same `backdrop-filter`, and chooses each fill against the clamped band.
The clamp is hard where text sits right on the glass (chrome) and soft where it does not (panes); text in a pane sits on a frost plate instead.

| Token | Vidro light | Vidro dark |
| --- | --- | --- |
| `--glass-blur` (chrome) | `12px` | `12px` |
| `--pane-blur` | `8px` | `8px` |
| `--glass-filter` (chrome) | `blur invert(1) brightness(5) invert(1) contrast(0.105) brightness(1.98) saturate(1.6)` | `blur brightness(5) brightness(0.2) saturate(1.4)` |
| Chrome backdrop band | sRGB 0.81 to 1 | sRGB 0 to 0.2 |
| `--glass-fill` | `rgba(240, 244, 249, 0.55)`, cool | `rgba(62, 66, 72, 0.38)`, smoky |
| `--pane-filter` | `blur invert(1) brightness(2.2) invert(1) contrast(0.29) brightness(1.55) saturate(1.7)` | `blur brightness(1.4) brightness(0.714) saturate(1.5)` |
| Pane backdrop band | sRGB 0.55 to 1 | sRGB 0 to 0.714 |
| `--pane-fill` | `rgba(218, 226, 236, 0.22)` | `rgba(74, 79, 87, 0.34)` |
| `--frost` (plates) | `rgba(247, 249, 252, 0.78)` | `rgba(18, 20, 23, 0.80)` |
| `--frost-edge` | 1 px inset white 0.8 hairline, 1 px contact shadow | 1 px inset white 0.08 hairline, white 0.1 top edge |
| `--glass-sheen` (chrome) | white 0.55 → 0 over the top half | `none` |
| `--pane-sheen` | 160deg, white 0.5 → 0 at 42 % | 160deg, white 0.1 → 0 at 45 % |
| `--glass-highlight` (chrome) | `inset 0 1px 0` white 0.95, `inset 0 10px 18px -12px` white 0.9, `inset 0 -1px 0` white 0.7 | `inset 0 1px 0` white 0.16, `inset 0 -10px 18px -10px` black 0.55 |
| `--pane-depth` | `inset 0 1px 0` white 0.95, `inset 0 -18px 28px -16px` ink 0.16 | `inset 0 1px 0` white 0.18, `inset 0 -18px 28px -16px` black 0.55 |
| `--ring` | 135deg: white 0.95 → 0.45 at 22 % → 0.08 at 50 % → ink 0.12 at 78 % → ink 0.3 | 135deg: white 0.7 → 0.18 → 0.04 → black 0.3 → black 0.5 |
| `--ring-filter` | `blur(1.5px) brightness(1.3) saturate(2.2)` | `blur(1.5px) brightness(1.7) saturate(1.8)` |

How the clamps work (Chrome clamps each filter step to 0–1; verified with a probe, `docs/design/r2/contrast.mjs`):

- Light, a floor. `invert(1) brightness(k) invert(1)` computes `max(0, 1 − k(1 − x))`: with k = 5 (chrome) everything darker than 0.8 goes to black and the light map's own 0.8–1 range spreads over 0–1; with k = 2.2 (panes) everything above 0.55 passes, so the light map and a blue route line go through almost unchanged.
  `contrast(c) brightness(b)` then lifts the result into the band.
- The chrome's last `brightness` is calibrated on the rendered face, not computed: 1.81 measured a 0.76 floor over a forced black backdrop, under the 0.81 the fill was chosen for; 1.98 measures a face of rgb(228) there.
- Dark, a ceiling. `brightness(k) brightness(1/k)` clips everything above `1/k` and keeps the dark map's own structure below it.
  Clipping is per channel, so a colour above the ceiling loses its hue; the pane's ceiling is 0.714 so a route line and buses keep theirs, and the chrome's is 0.2 because text sits on it.
- Light chrome uses only brightening cues (sheen, inner glow, lip). A darkening inner shadow took secondary text to 3.74:1 in the second pass.

Layers, in `src/ui/styles/vidro.css`:

```css
/* The surface carries no filter, so it is not a backdrop root: both pseudo-elements see the map. */
:root[data-style='vidro'] .chip-status { /* and .ctrl-group, body > #app > .nav, .panel */
  position: relative; isolation: isolate; background: transparent; box-shadow: var(--shadow-menu);
}
:root[data-style='vidro'] .chip-status::after { /* body, under the content */
  content: ''; position: absolute; inset: 0; z-index: -1; border-radius: inherit;
  background: var(--glass-sheen), var(--glass-fill);
  backdrop-filter: var(--glass-filter);
  box-shadow: var(--glass-highlight);
}
:root[data-style='vidro'] .chip-status::before { /* ring, over the edge */
  content: ''; position: absolute; inset: 0; z-index: 1; padding: 2px; border-radius: inherit;
  background: var(--ring);
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
  backdrop-filter: var(--ring-filter);
}
```

The panel uses `--pane-*` for its body and a 3 px ring.
The light/dark button keeps its glass on the element (its `::after` is the press layer), so its ring is a gradient without its own filter.
The ring follows `css-border-gradient/SKILL.md` → "Masked Pattern"; the "Simple CSS Pattern" paints under a translucent face and shows through it.
The existing `border: 1px solid transparent` stays for forced colours.

### Frost plates, inner glass and in-pane states

Every direct child of `.panel-body` except the search field, the direction selector and buttons is a frost plate: `--space-3` inline margin, `--frost` fill, `--frost-edge`, radius `--radius-surface + --space-2`.
Between plates, around them and in the grab zone and header strip, the bare pane shows the map.
Quiet buttons get a frost face of their own; filled buttons stay raised pills.

| Token | Vidro light | Vidro dark | Used by |
| --- | --- | --- | --- |
| `--glass-inner` | white 0.72 | black 0.28 | `.tag-live`, `.tag-planned`, `.tag-probable`, `.planned-time`, warning text and notes |
| `--color-bg-hover` | white 0.7 | white 0.06 | rows, icon buttons |
| `--color-bg-selected` | white 0.95 | white 0.1 | pressed and selected rows |
| `--color-bg-sunken` | white 0.55 | black 0.26 | docks, search field |
| `--glass-sunken` | `inset 0 1px 3px` ink 0.12 | `inset 0 1px 3px` black 0.45 | docks, search field |

Without blur (the fallbacks and step-downs below) these become the opaque grays of the default scale (`--opaque-hover`, `--opaque-selected`, `--opaque-sunken`).

### Docks, segments and wells

From `segmented-field-menu/SKILL.md` and `moss-glass-controls/SKILL.md`:

- The desktop tab row, the search field and the direction selector are frost docks inside the pane; the phone tab bar is a chrome glass dock; the style switcher is a sunken dock.
- The selected segment is a raised glass pill: `--pale` white with primary text in light, the accent plate (`--gray-100` with `--gray-900` text) in dark, both with `--pill-glow` (an inset white glow, a specular top and a soft contact shadow). Pairs 17.61:1 (light) and 14.62:1 (dark), opaque.
- The chosen direction keeps its direction ring and kicker over the pill, because the colour is a direction cue.
- The filled button is a raised pill: a top-lit gradient over its own colour with an inner glow.
- Icon buttons and map controls draw a pale circular well behind the glyph (`--well`: white 0.9 in light, white 0.1 in dark, with a hairline ring).
- Neutral hues only: the cool tint is a blue-gray under 6 % chroma, no olive, ivory or blue stops (`conflict/chrome-hue`).

### Shadows

| Token | Vidro light | Vidro dark | Source |
| --- | --- | --- | --- |
| `--shadow-menu` | five ink layers, 1 px ring to `0 36px 64px -12px` at 0.14 | four black layers, 1 px ring to `0 34px 70px -12px` at 0.6 | `beautiful-shadows`; `glass-dark-ui` → "Glass Panel Pattern" |
| `--shadow-fullscreen` | four layers cast upward, to `0 -30px 60px -10px` | three layers cast upward, to `0 -24px 56px -8px` at 0.55 | same |

### Press

- Filled button, icon buttons, map controls, tab segments and the style switcher: `:active` scales to `--press-scale` over 85 ms and releases over 180 ms on `--ease-out` (`moss-glass-controls/SKILL.md`).
- Fingertip contact (`shade-glass-button-press/SKILL.md` → "Hold"): one delegated `pointerdown` writes `--press-x`/`--press-y` on the pressed control, and `::after` draws a radial highlight there while held (ink 0.1 in light, white 0.16 in dark; on the filled button, its own text colour at 24 %). Keys press from the centre.
- Release wave: on `pointerup`, or `keyup` of Space or Enter, a 460 ms ring runs out 140 px from the same point and fades (`@property --wave`). A new press restarts it; a cancelled press has none. Activation stays the native `<button>`'s.
- The shader indentation and spectral split are not adopted (`shade-glass-button-press/BAU-ADAPTER.md`).
- Rows and direction cards do not scale: scaling a full-width row moves the text a rider is reading.
- Travelling rim (`moss-glass-controls`): only on the one filled button of a view, only under fine-pointer hover or `:focus-visible`, one turn per 2.4 s.
- Code: `src/ui/vidro.ts`, a dynamic import loaded only when Vidro is active, so the default style's entry JS carries none of it (870 B gzip).

## Contrast

Targets: text 4.5:1 and graphical objects 3:1 (WCAG 2, sRGB, `conflict/contrast-metric`), in the worst case, measured where text actually sits: on the chrome and on the frost plates.
Bare pane glass carries no text.
Full output: `docs/design/r2/contrast.txt`, from `docs/design/r2/contrast.mjs`, in three parts:

1. Computed from the token values over both ends of each band (chrome, pane, and the plate over the pane's worst face).
2. Measured in the app with the map canvas hidden and the page forced to pure black, then pure white: every face pixel of the chip, the map controls, the tab bar and the first frost plate, with text, icons and rings hidden.
   The plate scan stops at the visible bottom of the scroll area and at the tab bar.
3. Measured the same way over the real map, light and dark: Início at zoom 12 over the 450-bus cluster, at zoom 16, and line 101 with its route panned under the sheet.

| | Lowest | Pair |
| --- | --- | --- |
| Computed, text | 4.73 | light chrome, secondary text over band low |
| Computed, graphic | 3.31 | light plate, VOLTA stroke over the pane's worst face |
| Sampled, text (chip, tab bar, plate) | 4.68 | light chip over a forced black backdrop, secondary text |
| Sampled, map-control icons | 10.27 | dark controls over a forced white backdrop |
| Sampled over the real map, text | 4.95 | light chip, line 101 selected, secondary text |
| Selected segment, opaque | 14.62 | dark |

No pair fails.
Rules that follow:

- Text never sits on bare pane glass: blocks of text are frost plates, and quiet buttons get a frost face.
- Status-coloured text (live, warning) sits on the inner glass inside a plate: 4.73 at light band low.
- Every status dot sits on a 2 px opaque `--color-bg-raised` ring, so its adjacent colour does not depend on the map.
- Selected segments are opaque (17.61 light, 14.62 dark).
- The map controls hold icons only (`App.tsx`, `MapControls`), so they are held to 3:1.
- Glare is not covered by any ratio (`coverage-gaps.md` → `gap/sunlight`); a rider in direct sun can pick Padrão, and Vidro under `prefers-contrast: more` is opaque.

## Performance

`backdrop-filter` over MapLibre's canvas is re-evaluated whenever the map repaints.
What samples the map: the bodies of the status chip, the light/dark button, the map control group, the phone tab bar, the sheet and the side panel, and the rings of the chip, the control group, the phone tab bar and the sheet.
What never does: the map message, the skip link, the side panel's ring and anything inside a pane (plates, docks, rows and tags are translucent fills over the pane's own body, not new backdrop roots).

Measured with `docs/design/r2/vidro-runtime.mjs` (the `pnpm perf` runtime journey: CPU 4×, 10 s of drags and wheel zooms, 450 fake buses drawn, 3 rounds, medians; `docs/design/r2/vidro-runtime.txt`):

| Scenario | p95 frame gap | Frames in 10 s | Long tasks |
| --- | --- | --- | --- |
| Padrão, 1280 × 800 | 33.4 ms | 432 | 0 |
| Vidro, 1280 × 800 | 33.4 ms | 404 | 0 |
| Vidro step 1 (panes opaque, no ring filter, blur 8 px) | 33.4 ms | 437 | 0 |
| Vidro step 2 (no blur) | 33.4 ms | 446 | 0 |
| Padrão, 390 × 844 | 16.7 ms | 624 | 0 |
| Vidro, 390 × 844, sheet ring filtered | 16.8 ms | 613 | 0 |
| Vidro, 390 × 844, sheet ring unfiltered | 16.7 ms | 621 | 0 |

- The sheet's ring filter costs 8 frames of 621 on the phone viewport and nothing at p95, so it stays.
- The side panel's ring filter cost the desktop journey a p95 of 50 ms and 307 frames against Padrão's 33.4 ms and 487 in an earlier run, so the side panel's ring is a gradient without its own filter.
- Full glass costs about 6 % of the frames on the 1280 × 800 desktop journey and nothing measurable at p95.
- These are headless Chromium numbers on a desktop GPU; no low-end phone was measured.

The fallback ladder, each step keeping shape, ring gradient, highlight, plates, docks, wells and press:

- `@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)` and `@supports not (backdrop-filter: blur(1px))`: glass and panes opaque (`--color-bg-raised`, `--color-bg-surface`), body and ring filters `none`, in-pane states on the opaque grays.
- Runtime step-down, measured on the rider's own device (`src/ui/vidro.ts`): while a finger or the wheel moves the map, animation frames are sampled for 2 s. Two gestures in a row with a p95 frame gap over 50 ms set `data-glass="1"` (panes opaque, no ring filter, blur 8 px on the chrome); two more set `data-glass="2"` (no blur anywhere). The level is kept per device under `bau:vidro-blur`.
- Bytes: Vidro's rules ship in the main stylesheet, so a Vidro rider never sees a Padrão frame.

## Reduced motion

- `--press-scale: 1`: no scale; the pressed fill still applies at once.
- No release wave (`src/ui/vidro.ts` checks `prefers-reduced-motion`); the held highlight shows while pressed and goes on release (`shade-glass-button-press/SKILL.md`: "a static held highlight and immediate state change").
- The travelling rim does not run.
- Switching style does not animate.

Verified: `docs/design/r2/a11y-modes.txt`.

## Forced colours

- Each surface element gets an opaque `--color-bg-raised` (the system colour keeps the author's alpha, so a translucent fill would leave the map showing through), `backdrop-filter: none`, `background-image: none` (sheen, wells and gradients); the glass body `::after`, the ring `::before` and the press `::after` are hidden.
- The `border: 1px solid transparent` on every surface draws the system edge: measured as a 1 px `CanvasText` border on the chip, with Canvas behind it.
- Radii stay.

Verified: `docs/design/r2/a11y-modes.txt`.

## Proof

- Screens: `docs/design/r2/before/{padrao|vidro}-{phone|narrow|desktop}-{light|dark}-{n-name}.png`, seven screens each, fake fleet, clock frozen, taken with `--pan` so the route line and buses sit behind the sheet's translucent zones, the tab bar and the controls (`docs/design/r2/shots.mjs --pan`).
- Edges at 4 image px per CSS px, Padrão above Vidro: `docs/design/r2/compare/edge-2x-{sheet-corner|controls}-{light|dark}.png` (`edge-crops.mjs`).
- Side by side, Padrão left and Vidro right, at 390 × 844 and 1280 × 800 in both themes: `docs/design/r2/compare/` (`compare.mjs`).
- Opaque fallback (reduced transparency), phone, both themes: `docs/design/r2/before/fallback-opaque/`.
- Bus sprites: `docs/design/r2/before/sprites.png` (`sprites.mjs`).
- Default-style pixel diff outside the map canvas: `docs/design/r2/pixel-diff.mjs`; result in `docs/design/review/vidro-implementation.md`.
