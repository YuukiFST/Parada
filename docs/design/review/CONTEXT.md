# Review context: Baú, round 1 (ui-polish Audit, exhaustive depth)

Shared CONTEXT block for every domain reviewer. Read-only review: no edits, no mutating commands.

## Project recon

- **Product:** Baú, a live bus tracker PWA for Cuiabá and Várzea Grande, Brazil. Riders on mid and low-end Android phones, outdoors, one-handed, on mobile data; desktop is supported. UI text is pt-BR.
- **Priorities:** precision of what is shown, runtime performance, then visual quality. A UI fix may never make a position, direction or ETA look more certain than the engine reports.
- **Stack:** Vite 8, TypeScript strict, Preact 11 with `@preact/signals`, MapLibre GL JS 6 (lazy chunk) on OpenFreeMap vector styles restyled at load (`src/map/basemap.ts`). No component library, no motion library, no chart library, no toast library.
- **Styling system:** plain CSS with custom properties. Tokens in `src/ui/styles/tokens.css` (light and dark via `prefers-color-scheme` plus a `data-theme` override); component styles in `src/ui/styles/app.css`. One styling system: every fix is written with these tokens and classes.
- **Design spec (documented convention, settles taste):** `docs/DESIGN.md`: thesis, direction colours (IDA blue, VOLTA orange, circular = ink), neutrals, type, space/shape/elevation, layout, map, bus marker, motion.
- **Shared components:** `src/ui/common.tsx` (badges, rows, states), `src/ui/icons.tsx` (inline SVG, one set), `src/ui/Panel.tsx` (bottom sheet on phones, floating side panel from 900 px).
- **Conventions and hard rules:** entry JS at or below 45 kB gzip (no new dependencies without the owner's word); no long task over 50 ms during pan and zoom with 450 buses; `pnpm perf --check` ratchet; the map canvas is never snapshot-tested.
- **Viewports:** phone first (390x844, down to 320 wide), desktop 1280x800 and up. Personality: a calm utility read at a glance; the map is the interface.
- **Gates:** `pnpm check`, `pnpm test`, `pnpm build`, `pnpm e2e`, `pnpm perf --check`.
- **Conditional triggers:** gesture = yes (bottom sheet drag with snap points, map pan and zoom); mobile = yes; worst case = yes (line names, stop names, headsigns and fleet numbers come from an upstream API); sonner = no; data viz = no.

## Scope files (the only source files under review)

All paths are under the repository root.

- `index.html`
- `src/ui/App.tsx`
- `src/ui/Panel.tsx`
- `src/ui/common.tsx`
- `src/ui/icons.tsx`
- `src/ui/views/Home.tsx`
- `src/ui/views/LineView.tsx`
- `src/ui/views/StopView.tsx`
- `src/ui/views/VehicleView.tsx`
- `src/ui/styles/tokens.css`
- `src/ui/styles/app.css`
- `src/map/controller.ts`
- `src/map/layers.ts`
- `src/map/busIcon.ts`
- `src/map/basemap.ts`
- `src/map/palette.ts`
- `src/state/format.ts`, `src/state/vehicles.ts`, `src/state/layout.ts`, `src/state/theme.ts`, `src/state/router.ts` (only where they decide what the UI shows)

## Inventory (17 components; return one verdict line per component)

| # | Component | File | States it reaches | Renders data it does not author |
| --- | --- | --- | --- | --- |
| 1 | App shell and floating chrome | `src/ui/App.tsx` | loading, ready, offline, stale feed, expired network data | no |
| 2 | Status chip | `src/ui/App.tsx` | connecting, live, reconnecting, offline, paused, late | no |
| 3 | Theme switch | `src/ui/App.tsx` | light, dark | no |
| 4 | Map controls (zoom, locate, recentre) | `src/ui/App.tsx` | default, disabled, locating, denied | no |
| 5 | Tab bar / segmented navigation | `src/ui/App.tsx` | 4 tabs, selected, phone and desktop forms | no |
| 6 | Panel (bottom sheet / side panel) | `src/ui/Panel.tsx` | 3 snap points, dragging, desktop | no |
| 7 | Search field and results | `src/ui/views/Home.tsx` | empty, typing, results, no results | yes |
| 8 | Home (favourites, nearby stops) | `src/ui/views/Home.tsx` | empty favourites, list, geolocation asking/denied/ready | yes |
| 9 | Line header and plate | `src/ui/views/LineView.tsx`, `src/ui/common.tsx` | live count, no buses, favourite on/off | yes |
| 10 | Direction selector | `src/ui/views/LineView.tsx` | ida/volta, single direction, counts 0 | yes |
| 11 | Vehicles in operation list | `src/ui/views/LineView.tsx` | ida, volta, provável, fora do trajeto, sem sinal | yes |
| 12 | Stop list with ETAs and scheduled times | `src/ui/views/LineView.tsx` | live ETA, scheduled, none | yes |
| 13 | Stop view (arrivals) | `src/ui/views/StopView.tsx` | live arrivals, scheduled only, empty, confidence 3 levels | yes |
| 14 | Vehicle view | `src/ui/views/VehicleView.tsx` | with line, provável, no line, off route, stale, speed unknown | yes |
| 15 | Shared rows, badges, empty/error/loading states | `src/ui/common.tsx` | all | yes |
| 16 | Bus marker and map layers | `src/map/busIcon.ts`, `src/map/layers.ts`, `src/map/controller.ts` | far zoom capsule, bus, selected, provável, no heading, stale, no line | yes |
| 17 | Base map restyle and route/stop drawing | `src/map/basemap.ts`, `src/map/layers.ts`, `src/map/palette.ts` | light, dark, line selected, stop selected | no |

Earlier rounds: round 1.

## Rendered evidence (already captured; read, do not recapture)

- Screenshots after the redesign: `docs/design/after/` (84 PNG). Names are `{real|fake}-{phone|narrow|desktop}-{light|dark}-{1-home|2-search|3-line|4-vehicle|5-stop|6-favorites|7-offline}.png`. `phone` is 390x844, `narrow` is 320 wide, `desktop` is 1280x800; `real` uses the live feed, `fake` a deterministic fleet.
- Colour-vision emulation: `docs/design/cvd/` (8 PNG).
- Before the redesign, for comparison only: `docs/design/before/`.
- Accessibility snapshot: none saved. Take it from the preview if your domain needs names, roles or focus order.
- Preview URL (open only if a claim needs runtime confirmation): `http://127.0.0.1:5180/` (live feed) and `http://127.0.0.1:5180/?fake=1` (deterministic fleet; `&frota=450` for a large one). Shared by all reviewers: read-only use, no reload loops.

## Known weak points reported by the builder (verify, do not assume)

1. The phone tab bar strip is painted with a box-shadow trick because a solid strip blanked the top of the map in screenshots.
2. Line labels appear from zoom 12.5 and clutter the home map.
3. Where both directions share a road, the VOLTA route line hides under IDA.
4. On desktop the line header's facts line wraps and leaves the live dot alone on the second line.
5. Not verified by the builder: a real device, Lighthouse, RTL, 200% zoom, throttled-network visuals, a full keyboard walk.

## Owner-level observations from the screenshots (verify in your domain if it owns them)

- The bus marker reads closer to a car or taxi than to a bus (short body, prominent mirrors); the owner explicitly asked to see a bus.
- On the home map buses carry no visible line number at the captured zoom.
- In a real line view, 2 of 6 buses were listed as "Fora do trajeto"; wording and treatment of that state matter because the owner is sensitive to buses shown off their route.
