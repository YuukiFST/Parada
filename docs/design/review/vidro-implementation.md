# Vidro: implementation review

Date: 2026-12-05.
Spec as shipped: `docs/design/arquivo/DESIGN-TEMA-2.md`.
Three passes: the first build at the spec's 0.90 fill; the rework after the owner's review ("the corners got rounder, only that; I saw nothing else different"); a third, material-only pass after the planner's review that the light sheet was still plain white and the dark sheet a slightly darker panel.
This file reports the third pass; earlier numbers appear only where they set a baseline.

All measurements are headless Chromium on the development machine (Windows, desktop GPU).
No real low-end phone and no screen reader were used.

## Status per spec section

| Section | Status | Where |
| --- | --- | --- |
| Name, key, switch | shipped | `src/state/theme.ts` (`stylePref`, `setStyle`, `bau:estilo`, `data-style` and `data-glass` written in `startTheme()` before the first render) |
| Switcher | shipped | `src/ui/views/Home.tsx` (`StylePicker`: fieldset, legend "Estilo visual", two native radios), styles in `src/ui/styles/app.css` |
| Unit tests | shipped, pass | `src/state/theme.test.ts` |
| E2E | shipped | `e2e/specs/style.spec.ts`; see "Gates" for the last run |
| Three layers: chrome, pane, frost plates | shipped (third pass) | `src/ui/styles/tokens.css`, `src/ui/styles/vidro.css` |
| Refracting ring, depth, sheen, layered shadows | shipped (third pass) | `src/ui/styles/vidro.css`; side panel ring without its own filter (perf) |
| Raised pills with inner glow | shipped (third pass) | `--pill-glow`, `.btn:not(.btn-quiet)` |
| Press, contact highlight, release wave, travelling rim | shipped | `src/ui/styles/vidro.css`, `src/ui/vidro.ts` (lazy) |
| Fallback ladder | shipped | reduced transparency, more contrast, forced colours, `@supports not`, runtime step-down |
| Geist Sans preload removed | shipped | `index.html` |
| Contrast | 0 failing pairs | `docs/design/r2/contrast.txt` |
| Perf runtime scenario | measured separately; ratchet blocked | "Performance" below |
| Default-style pixel diff | 0 style pixels | "Default style unchanged" below |

## What makes each skill's glass read as glass, and what Vidro reproduces

Read from each skill's `SKILL.md`, `demo/` HTML and reference CSS.

**glass-dark-ui**

1. A translucent dark fill (0.45 to 0.62) over `blur(18px) saturate(140%)`: Vidro dark pane 0.34 over `blur(8px)` with a 0.714 ceiling and `saturate(1.5)`.
2. A white sheen gradient across the face (0.12 → 0.035 in the demo): Vidro dark pane sheen white 0.1 → 0; none on dark chrome (it takes IDA text under 4.5:1).
3. A specular top line, `inset 0 1px 0` white 0.12 to 0.25: reproduced, white 0.16 on chrome and 0.18 on panes.
4. A masked 145deg gradient border via a pseudo-element: reproduced at 135deg, with its own `backdrop-filter`.
5. A deep drop shadow, `0 20px 48px` to `0 28px 80px`: reproduced as four layers up to `0 34px 70px -12px`.

**refract-liquid-glass** (WebGL shader)

1. The sharp backdrop transmitted through a flat face: approximated by a soft clamp and an 8 px blur, so shapes stay recognisable but not sharp.
2. Curvature at the shoulder that offsets (refracts) the backdrop: not reproducible in CSS; the ring brightens and saturates the backdrop under it instead of displacing it.
3. A reflection sampled outward along the rim normal: not reproduced.
4. A bright edge line plus a glow on the lip: reproduced by the ring's white top-left stop and `--pane-depth`'s 1 px specular edge.
5. Directional light from the top-left: reproduced, 135deg ring from bright top-left to a dark refracted band at the bottom-right.

**moss-glass-controls**

1. A gradient face (155deg): reproduced as the top-lit sheen over the fill, and on the raised filled button.
2. A 1 px rim with a warm `inset 0 1px` top highlight: reproduced, neutral white, no warm hue (`conflict/chrome-hue`).
3. A soft contact shadow, `0 6px 18px`: reproduced in `--pill-glow` and the layered `--shadow-menu`.
4. A pale icon well and a pale selected segment in a dock: reproduced (`--well`, `--pale` with `--pill-glow`).
5. Press scale over about 85 ms and a rotating conic rim on hover: reproduced (0.96, 85 ms in, 180 ms out; travelling rim on the one filled button).

**shade-glass-button-press** (WebGL shader)

1. A fingertip-local indentation with Gaussian falloff: approximated by a radial highlight at the contact point; no deformation.
2. A release wave crest that displaces the backdrop: approximated by a 460 ms expanding ring; no displacement.
3. A spectral RGB split at the crest: not reproduced.
4. The rim catching light as the wave arrives: not reproduced; the ring is static.
5. A held highlight and a 700 to 1000 ms release: held highlight reproduced; release 460 ms.

## What still falls short of the skill demos

- glass-dark-ui: the dark chrome has no sheen and a 0.2 ceiling, so the chip and controls read darker and flatter than the demo cards; the panes come close.
- refract-liquid-glass: CSS cannot bend the backdrop, so the lip lightens and saturates the map instead of displacing it, and the face is blurred, not sharp.
- moss-glass-controls: neutral hues only, so no olive face or warm ivory well; the rotating rim runs only on the filled button.
- shade-glass-button-press: no indentation, displacement, spectral split or rim response; the press is a highlight and a ring.
- Light theme overall: the light basemap is low-contrast, so through the light pane the map shows as soft roads and a blue route line, not as the saturated scenery the demos sit on.

## One-second test

Side by side, Padrão left and Vidro right: `docs/design/r2/compare/` (28 images, 390 × 844 and 1280 × 800, light and dark, seven screens), every shot taken with `--pan` so the route line and buses sit behind the sheet, the tab bar and the controls.
Edges at 4 image px per CSS px: `docs/design/r2/compare/edge-2x-{sheet-corner,controls}-{light,dark}.png`.
Judged on every pair: Vidro is identifiable by the tinted glass with the route line and buses blurred through the grab zone, the margins and the gaps between plates; the lit top-left rim and darker bottom-right band; the stacked frost plates; the raised pills; and the larger floating shadows.
Dark Vidro is a smoky panel lighter than Padrão's graphite; light Vidro is cool, not paper white.
On desktop the vehicle view's camera follows the bus, so the route sits under the side panel only partly.

## Contrast

From `docs/design/r2/contrast.txt` (WCAG 2, sRGB):

| | Lowest | Target | Pair |
| --- | --- | --- | --- |
| Computed over the backdrop band, text | 4.73 | 4.5 | light chrome, secondary text at band low |
| Computed, graphics | 3.31 | 3 | light plate, VOLTA stroke over the pane's worst face |
| Computed, status text on inner glass | 4.73 | 4.5 | light, live text |
| Sampled, forced black and white backdrops, text faces | 4.68 | 4.5 | light chip over black, secondary text |
| Sampled, map-control icons | 10.27 | 3 | dark, over white |
| Sampled, real map (450-bus cluster at z12 and z16, line 101 route under the sheet) | 4.95 | 4.5 | light chip, secondary text |
| Selected segment, opaque | 14.62 | 4.5 | dark |

Fixed on the way: the light chip over black measured a face of rgb(217) (secondary text 4.38) because the rendered floor was 0.76, not the computed 0.81; the chrome's last `brightness` was calibrated from 1.81 to 1.98 and now measures rgb(228).

## Performance

Runtime, `docs/design/r2/vidro-runtime.txt` (CPU 4×, 10 s of drags and wheel zooms, 450 fake buses drawn, 3 rounds, medians):

| Scenario | p95 frame gap | Frames in 10 s | Long tasks |
| --- | --- | --- | --- |
| Padrão, desktop | 33.4 ms | 432 | 0 |
| Vidro, desktop | 33.4 ms | 404 | 0 |
| Vidro step 1 | 33.4 ms | 437 | 0 |
| Vidro step 2 | 33.4 ms | 446 | 0 |
| Padrão, phone | 16.7 ms | 624 | 0 |
| Vidro, phone | 16.8 ms | 613 | 0 |
| Vidro, phone, sheet ring without its own filter | 16.7 ms | 621 | 0 |

Ring decision: on the phone the sheet's ring filter costs 8 frames of 621 and nothing at p95, so it stays on the sheet.
On desktop, the side panel's ring filter took an earlier run to a p95 of 50 ms and 307 frames against Padrão's 33.4 ms and 487, so the side panel's ring keeps its gradient without its own filter.
The frame watcher never stepped down during these runs.

Why a separate script: since the data-economy change, Início draws only favourite lines' buses, so `pnpm perf` load and runtime wait for `bau:vehicles-drawn` on a screen that no longer draws a bus and time out.
The script seeds every fake line as a favourite instead of changing the shared harness.
A full rerun after the last script change failed to build on another session's in-progress work (`src/state/trip.ts` imports `../ui/trip/plan`, not present); the table above is the last complete run, on the third-pass CSS.

## Default style unchanged

`docs/design/r2/pixel-diff.mjs`, map canvas hidden, 2× DPR, 390 × 844 and 1280 × 800, light and dark, third pass against the screens before it: 0 px on every screen except the phone stop screen in both themes, where the only difference is the MapLibre attribution button's open or closed state, not a style.
Bus sprites: 0 of 37 images differ between the styles, per theme (`docs/design/r2/before/sprites.png`).

## Reduced motion and forced colours

`docs/design/r2/a11y-modes.txt`, Vidro light and dark, computed styles after a held press:

- Reduced motion: held transform `matrix(1, 0, 0, 1, 0, 0)`, no release wave.
- Forced colours: the glass body, the ring and the press layers hidden, the element on an opaque Canvas fill, `backdrop-filter: none`, a 1 px `CanvasText` border, capsule radius kept.
- Reduced transparency and more contrast: opaque bodies, no body or ring filter. Screens: `docs/design/r2/before/fallback-opaque/`.

## Gates

| Gate | Result | Cause of any failure |
| --- | --- | --- |
| `pnpm check` | fails on other sessions' files only: typecheck (`src/state/trip.ts` TS2307), lint (`src/state/router.ts`, `src/ui/trip/planner.ts`), format (21 files in `src/plan`, `src/state`, `src/ui/trip`, `src/engine`, `src/map/layers.ts`, `src/ui/views/LineView.tsx`); unit tests 349 of 351 | `src/data/network.test.ts` (decode time) and `src/engine/perf.test.ts`, which passes alone with `theme.test.ts` (5 of 5) |
| `pnpm build` | fails | `src/state/trip.ts` imports `../ui/trip/plan`, not present (another session's work) |
| `pnpm e2e style` | not run: the web server's build fails on the same import | the style spec passed 2 of 2 in the second pass; the third pass changed only CSS that the spec does not query beyond the capsule radius |
| `pnpm skills:sync`, `pnpm skills:check` | pass | adapters updated: `glass-dark-ui`, `css-border-gradient`, `moss-glass-controls`, `refract-liquid-glass`, `product-design/references/conflicts.md` |
| `pnpm perf --check` | load and runtime time out | see "Performance" |

## Deviations from the accepted spec

1. Three layers instead of one glass: chrome with a hard clamp, panes with a soft clamp, frost plates under all pane text.
2. The sheet and side panel are glass (owner's request); the map message stays opaque.
3. The surface element carries no filter; the body is `::after` and the ring `::before`, both sampling the map (backdrop-root rule).
4. The side panel's ring has no filter of its own (desktop perf).
5. Release wave adopted as a CSS ring (owner's request); the shader parts stay out.
6. No sheen on dark chrome; the dark pane carries a 0.1 sheen.
7. Chrome blur 12 px, pane blur 8 px.
8. Runtime step-down on the rider's device (`bau:vidro-blur`), on top of the system fallbacks.
9. Forced colours joins the opaque rung.

## Unverified

- A real low-end Android phone: the ring filter cost and the step-down thresholds are untested on one.
- A screen reader on the switcher.
- Safari's `-webkit-backdrop-filter`, its clamping between filter steps, and whether it treats a filtered pseudo-element's parent as a backdrop root; the light floor was calibrated on Chromium's render.
- Glare in direct sunlight.
- The numbers in `.perf/baselines.json`: pending a `--update` once load and runtime run again.
