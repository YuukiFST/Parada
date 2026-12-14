# Parada: design direction

The rule set for the interface.
Every value below is a token in `src/ui/styles/tokens.css`; the map reads the same tokens at style load (`src/map/palette.ts`).
Since round 1 (2026-12-05) the system stands on Vercel's Geist foundation: typeface, type roles, 4 px spacing, material radii and colour-step jobs.
Parada keeps its own direction hues, status hues and dark map.
No Vercel name, logo, wordmark or brand asset is used.
Screenshots are in `docs/design/` (`before/`, `after/`, `r1/`), captured with `node scripts/design-shots.mjs <dir> [real|fake] [phone|narrow|desktop]`.

## Thesis

The map is a quiet grey sheet, and the only saturated things on it are the rider's line and the buses running it.
Chrome is monochrome ink and white (graphite in dark), floats over the map, and never competes with the data colours.
One signature: the line number sits on a plain dark plate, like the destination sign on the front of a Cuiabá bus.
The plate carries no direction colour (owner, 2026-12-05: a stripe under the number read as a stuck hover); direction is shown by the DirTag and the direction selector.
Light or dark follows the system, and a switch overrides it, because riders are outdoors in strong sun by day and at stops at night.

## Honesty before polish

- Live predictions, timetable times and inferred lines never look alike: live minutes in bold Geist Sans through `Eta`, timetable clock times in regular Geist Mono in a dashed box through `Planned` ("programado" in the tree), inferred lines with "linha provável" and "~".
- A live prediction shows one number only up to "2 min"; from 3 min, and always when "incerta", it shows the measured range: "6 a 9 min", or "até 4 min" when the bus may already be there.
  The range never wraps, is spoken "em 6 a 9 minutos", and sorts by its first number (`src/state/etaRange.ts`).
- Nothing says "ao vivo" and no green dot shows unless live data is arriving and current.
  Offline, the line header says "N ônibus na última atualização"; with a stale feed, "N ônibus, posições atrasadas"; with none found, "nenhum ônibus localizado" (buses also run without reporting their line), or, when only the other direction has buses, "nenhum localizado neste sentido · 1 na Volta", and silent buses sit under "Sem sinal", outside "em operação"; the stop's tag becomes "sem conexão" or "dados atrasados", and it shows only over live rows.
- One tag shape per meaning: the dashed box means only "programado" (timetable); "ao vivo" is outlined in live green; "sem conexão" and "dados atrasados" are outlined with the status chip's own dot (grey, amber) and words; "linha provável" carries no box, a "~" before it, beside the dashed plate.
- A bus's direction comes from the trajeto the engine places it on (`vehicleTrajetoId` in `src/state/vehicles.ts`: matched, else inferred, else the feed's), never from the feed's own direction label.
  When the engine corrected a mislabelled direction, the vehicle view says "Sentido corrigido pelo movimento do ônibus."
- Where a bus is drawn is worded from `VehicleView.displayState` (`positionNote` in `src/ui/common.tsx`):
  - `uncertain`: "posição em confirmação"; no direction tag and no headsign title until it is confirmed.
  - `off-route`: "a 240 m do trajeto cadastrado" from `offsetM`, else "fora do trajeto cadastrado"; never "fora do trajeto", which would claim the bus left its route.
  - `unassigned`: "sem linha informada", or "trajeto não cadastrado" when the feed's trajeto is unknown to the network.
  - `stale`: "sem sinal há 4 min".
  - An engine without `displayState` falls back to the older reading: stale first, a match means on its route, no match with a trajeto means off it.
- An empty state is worded by its cause: offline blames the connection, never the bus, and every empty or error state names a way forward.
- A capped list says so and offers "Mostrar mais N"; after the day's last departure, the stop and line say when the first one of the next day leaves, from the timetable.

## Direction colours

| Role | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--dir-ida` | `#1d5fd6` | `#5c9dff` | IDA route line, buses, route stops, selector, timeline |
| `--dir-ida-text` | `#1a56c4` | `#5c9dff` | "Ida" labels |
| `--dir-volta` | `#d35400` | `#ff9a45` | VOLTA route line, buses, route stops, selector, timeline |
| `--dir-volta-text` | `#a84300` | `#ff9a45` | "Volta" labels |
| `--dir-unico` | `#3d4450` | `#c9ced4` | circular lines and buses whose direction is unknown |
| `--dir-none` | `#767c85` | `#6b7078` | buses with no line (present, not predictable) |

Measured (WCAG 2, sRGB luminance):

- Text: `--dir-ida-text` on surface 6.62:1 light, 6.14:1 dark; `--dir-volta-text` 6.06:1 light, 7.92:1 dark; `--dir-unico-text` 9.81:1 light, 10.55:1 dark.
- Graphics (3:1 needed): `--dir-volta` light on white 4.17:1, on the muted map 3.53:1; `--dir-ida` light 5.74 / 4.86; dark theme both above 5.6:1 on the map.
- Colour-vision deficiency, OKLab ΔE between IDA and VOLTA (Machado 2009, full severity): light protan 0.289, deutan 0.338, tritan 0.317; dark protan 0.265, deutan 0.318, tritan 0.274.
  Achromatopsia drops to 0.07: colour alone fails there, so every direction carries a second cue.
- Second cues: the words "Ida", "Volta", "Circular"; an icon per direction; chevrons along the selected route; a shape cue on the bus sprite (owned by the map, `src/map/busIcon.ts`).

Rules: a direction's hue appears only where that direction appears.

The open line's route on the map takes a stronger shade of its direction (owner, 2026-12-14: "uma cor com mais contraste"), so it stands out from the basemap and its names:

| Role | Light | Dark | Contrast on the map (light / dark ground) |
| --- | --- | --- | --- |
| `--map-route-ida` | `#1448b8` | `#7ab0ff` | 7.1:1 / 8.8:1 |
| `--map-route-volta` | `#a84300` | `#ffa654` | 5.4:1 / 10:1 |
| `--map-route-unico` | `#3d4450` | `#c9ced4` | circular lines |
On the home map, with nothing selected, buses with a line draw in ink; direction hues appear only on the selected line, stop or bus.
Status hues stay at least 15° of OKLCH hue away from both directions: live green (h 152) and warning amber (h 65); the offline dot is grey with the "Sem conexão" label, not red.

## Neutrals and roles

Cool neutral ramp (OKLCH chroma ≤ 0.02, hue ≈ 258) as primitives `--gray-*`; components use only roles.
Roles follow Geist's step jobs: background, hover one step darker, selected one more; borders on border steps; a high-contrast fill whose hover gains contrast; secondary and primary text.

| Role | Light | Dark | Job |
| --- | --- | --- | --- |
| `--color-bg-surface` | `#ffffff` | `#1c1e21` | panel and sheet |
| `--color-bg-hover` | `#eef0f2` | `#2e3135` | hover (Geist 200) |
| `--color-bg-selected` | `#e2e5e9` | `#3a3e44` | selected tab, pressed toggle, press feedback (Geist 300) |
| `--color-bg-indicator` | `#5b636e` | `#9aa1ab` | neutral dot, filled confidence bar, spinner head |
| `--color-bg-track` | `#c9ced4` | `#3a3e44` | empty confidence bar, grabber, spinner track |
| `--color-text-primary` | `#17191c` | `#eef0f2` | primary text and icons |
| `--color-text-secondary` | `#5b636e` | `#a3aab4` | secondary text and icons |
| `--color-border` / `-hover` / `-strong` | `#c9ced4` / `#858b94` / `#767c85` | `#3a3e44` / `#6b7078` / `#6b7078` | rest border, hover border, input and dashed outlines |
| `--color-accent-solid` / `-hover` | `#17191c` / `#0d0e10` | `#eef0f2` / `#ffffff` | the one filled button per view; hover gains contrast |

Every changed pair is measured in `docs/design/review/r1-applied-system.md` (44 pairs, all passing; the lowest text pair is dark secondary on selected at 4.59:1).
The accent is ink, and focus rings use `--color-focus` (ink in light, near-white in dark), so blue never means both "interactive" and "IDA".
The "ao vivo" tag is outlined, not tinted: live green on the surface measures 5.04:1 light, 8.29:1 dark.

## Type

Geist Sans and Geist Mono (SIL OFL 1.1), self-hosted variable woff2 in `public/fonts/` with `OFL.txt` beside them, `font-display: swap`.
Both files are Latin subsets (every pt-BR letter, `wght` 100–900): `Geist-Latin.woff2` 28 240 B and `GeistMono-Latin.woff2` 22 248 B; only Sans is preloaded, both are precached by the service worker.
A local fallback face with Geist's measured width and vertical metrics (`size-adjust` 102 %, ascent 99 %, descent 29.4 % over Arial) keeps rows from reflowing when the font arrives.
Map labels stay on the map style's Noto glyphs.

Roles, in `rem` so the rider's browser text size applies; weights 400, 500 and 600 only:

| Role | Size / line height | Weight | Use |
| --- | --- | --- | --- |
| heading-20 | 20 / 26 px, −0.02em | 600 | view title (`h2`) |
| heading-16 | 16 / 24 px, −0.02em | 600 | section titles |
| copy-16 | 16 / 24 px | 400 | body, search input (16 px stops iOS zoom on focus) |
| label-16 | 16 / 24 px | 500 | row titles, direction cards; buttons at 600 |
| copy-14 | 14 / 20 px | 400 | notices, hints, empty states |
| label-14 | 14 / 20 px | 500 | status chip, direction tag in headers, timetable time (Mono, 400) |
| label-13 | 13 / 18 px | 400 | meta lines, counts, facts labels, ETA unit |
| label-12 | 12 / 16 px | 500 | tab labels, tags (the smallest size) |
| eta | 24 / 32 px | 600, tabular | live minutes; the word "agora" and a range ("6 a 9") one role down at 20 px |
| plate / plate-big | 16 / 20 and 20 / 24 px | 600, tabular | line plate |

- Geist Mono carries timestamps and short operational identifiers only, never their sentence: timetable times ("15:40"), the fleet number in "Carro 4091", the stop id in "Ponto 204356464".
- Live minutes, counts, ages, speed and distance stay in Geist Sans with tabular figures.
- Section titles are sentence case; no tracked uppercase micro-labels.
- Numbers join their units with a non-breaking space, and numbers and dates go through `Intl` (`src/state/format.ts`, `src/state/time.ts`).
- Upstream proper names (lines, stops, headsigns, fleet numbers) carry `translate="no"`.

## Space, shape, elevation

- Spacing on a 4 px base: `--space-1..8` = 4, 8, 12, 16, 20, 24, 32, 40 px; groups separate by 16 or more, items within a group by 4 to 8.
  Panel content sits on the content grid below; rows bleed to 8 px for their hover fill only.
- Radius by Geist material: `--radius-control` 6 (buttons, inputs, icon buttons, tags, plate), `--radius-surface` 12 (rows, direction cards, notices), `--radius-floating` 12 (status chip, theme button, control group, map message, tab bar), `--radius-fullscreen` 16 (sheet, side panel).
  An inner radius is the outer radius minus the inset and the border, for example the clear button inside the search field at 6 − 2 − 1 = 3 px.
- Hit area: 44 px minimum (`--hit`), 48 px for primary controls (`--control`).
- Elevation: `--shadow-menu` for floating chrome and `--shadow-fullscreen` for the sheet, both translucent and multi-layer.
  Surfaces are opaque: a blur pass over a WebGL map redrawn every frame with 450 buses costs GPU time on the phones this serves, and opaque surfaces keep text contrast fixed.
  Every shadowed element keeps `border: 1px solid transparent` for forced-colours mode.
- Icons keep their stroke width in rendered pixels at every size (`vector-effect: non-scaling-stroke`): 1.5 px next to regular text, 2 px next to 500 and 600.
  Tabs use the outline glyph at rest and the filled glyph when active.

## Glass

Since 2026-12-09 the floating chrome (top card, map buttons, tab bar) is glass; the sheet and the side panel are opaque.
The material is solid-glass's (MIT, `public/THIRD-PARTY-NOTICES.txt`) as tokens in `src/ui/styles/glass.css`: `--glass-alpha` 0.72, `--glass-blur` 26px, `--glass-rim`, `--glass-hairline`, `--glass-shadow`, with a light and a dark tint.
Blur is on those three pieces only, never the sheet, so a pan repaints no large blur.
Opaque mode (`html[data-opaque]`, `src/state/glass.ts`) gives the same pieces their plain surfaces when `deviceMemory` or cores are 4 or fewer, "Economia de dados" is on, the system asks for reduced transparency (or more contrast), or the median of 24 frames measured on the phone is over 34 ms.
Contrast: ink on the glass over the worst route colour stays at or above 4.5:1 in both themes (alpha 0.72 keeps 72 % of the tint under the text).
On the dark map the roads are lifted 28 % toward white (`ROAD_LIFT`, `src/map/basemap.ts`) so streets read through the glass.

## Alignment

One content grid for the panel (owner, 2026-12-05: "EVERYTHING must be completely, perfectly aligned, both horizontally and vertically").
Tokens in `tokens.css` → "Panel content grid"; `node scripts/align-check.ts` measures every rule below on every screen at 390, 320 and 1280 wide in light and dark, and `e2e/specs/alignment.spec.ts` fails on any pair more than 0.5 px apart.

- **Edges.** One leading and one trailing content edge, `--pad-x` (16 px) inside the panel's inner edge.
  Titles (after the back arrow when there is one), subtitles and facts, section titles, hints, notices, the search field, the destination bar, the direction selector, the segmented switch, buttons, links, empty and loading states, the trip facts and every trip card start on the leading edge; full-width blocks end on the trailing one.
  Buttons are content-width and start on the leading edge.
- **Icon buttons at an edge: the ink sits on the edge, the hit area reaches outward.**
  The back chevron's ink starts on the leading edge and the favourite star's ink ends on the trailing edge; the 44 px hit area extends past the edge toward the panel's side, and the visible 32 px press fill (`--press-fill`) is centred on the glyph.
  Where the hit area would cross the panel's edge (the back button), the hit box starts at the panel's inner edge and the glyph, fill and focus ring shift together (`.edge-start`, `--shift`); each button states its glyph's ink inset as `--ink`.
  Back, the title's first line (or the plate, in the card) and the action share one horizontal centre line.
- **Lists.** A list row's leading slot is `--slot` (52 px) wide and starts on the leading edge, so every text column starts at `--text-col` (64 px) from it: names in search, Perto, favourites, "Ir para", the stop timeline (dot centred in the slot, rail on its centre), the trip option rows and the search field's placeholder all share that edge.
  A list without a leading visual (the buses of a line) starts its text on the leading edge.
  Glyphs in a slot are centred on the slot (fields included: the search glyph and the destination flag sit on the slot's centre line).
  Numbers at a row's end (minutes, timetable times, distances) are right-aligned on the trailing edge with tabular figures.
- **Trip steps.** The rail is centred in the slot; a step's text starts on the text column, and a row inside a step starts its own slot there.
- **Icon beside text.** The glyph's ink is centred on the text's cap height: flex centring plus `--cap-nudge` (−1 px for the 13/18 and 16/24 px roles; none for 14/20 px), measured for Geist.
  The status chip's dot and the live dot are centred the same way.
- **Vertical rhythm.** Every gap between stacked panel blocks is a step of the spacing scale; no gap is set outside `--space-*`.
- **Chrome.** Phone: the status chip (or the map card) and the tab bar start on the sheet's leading edge, the map card and the tab bar end on its trailing edge; the five tabs are equal width with icon and label centred on the tab.
  Desktop: the tab row spans the panel's content edges.
  Map controls share one trailing edge and each glyph is centred in its button.

## Layout

- **Phone** (< 900 px): status chip top-left, floating; the theme lives only in Ajustes (owner, 2026-12-05).
  A line or bus view replaces the chip with the map card (`MapCard`): inset 8 px from the screen sides, its top where the chip's is.
  Bottom sheet inset 8 px from the sides with peek, half and full snaps, running under a floating five-tab bar (Linhas, Pontos, Ir para, Favoritos, Ajustes; docs/design/r4/LACUNAS-PONTOOS.md, 3.b).
  The tab of the open view is filled; a line, stop or bus keeps the tab it was opened from marked.
  A fresh open lands on Favoritos when the rider has a favourite, with its list shown (owner, 2026-12-11), else on Linhas.
  Map controls stack at the trailing edge and ride on top of the sheet.
- **Snaps end on content boundaries** (owner, 2026-12-06: at 360 px the peek cut the "Favoritos" title in half).
  A snap height never cuts a text line or a control: what lies below the fold is hidden whole behind it.
  Peek is measured from the open view, never a fixed value: the handle plus the view's header block, which ends at the last element marked `data-peek-end` (the tab's search field, the hint on Favoritos, the line view's direction selector, the bus view's speed, route and interval), else at its `ViewHeader`, plus that block's bottom margin.
  Half is 50 % of the viewport moved up to the top of the first text line or control it would cut (or, when that would bring it within 40 px of the peek, down past it); full shows the panel to 64 px under the top, and its content scrolls.
  In the stop view half also reaches the end of the first live arrival row (`data-half-end`) when that fits under full, so a short phone opens on an arrival and not only on the header; with a destination (`para`) the destination's answer comes first and half keeps the plain rule.
  No snap is taller than the view's content (owner, 2026-12-06: "no wasted space"): a short list, a search with few results or an empty state ends the sheet under its last row, and the map and its controls take the rest.
  While a view loads or a text field has the focus the sheet keeps its height, so the field never moves under the keyboard.
  Favoritos opens at full, capped to its content, from a fresh open, a tab tap (also on the tab already open) or Back; the line the rider came from is the selected row.
  Pulled down to peek it shows its whole list when that fits under half (`data-peek-all`), else ends at its hint.
  Notices above the view (offline, data saver) lengthen the peek, so they never push the view's header under the fold.
  The measure runs on every content change and reflow (`src/ui/Panel.tsx`, `measureSnaps`), and `e2e/specs/regression-dobra-recolhida.spec.ts` checks it at 320, 360 and 390 px wide.
- **The snap a view opens at** (`openingSnap`, `src/ui/Panel.tsx`): Linhas, Ajustes and the endpoint chooser at full; the line and bus views at peek from any entry, so the map shows the line or the bus under its card; the stop at half; Favoritos at full, capped to its content (owner, 2026-12-11); other views lift a collapsed sheet to half.
  Back (and Forward) restores the snap the rider left that entry at; another direction or day type of the same view keeps the snap.
- **Keyboard**: "/" focuses the open view's search field, Esc goes back (never from a tab's first entry, never while a field has text); Ajustes lists both on desktop only (`SHORTCUTS`, `src/ui/shortcuts.ts`).
- **Desktop** (≥ 900 px): floating side panel 400 px wide, 12 px from three edges, with the same five tabs as a segmented row at its top.
- The view header puts back, title and favourite on one row, the icons centred on the title's first line; no row holds an icon alone (owner, 2026-12-06).
  With a back arrow the title starts after its 44 px hit area; the subtitle goes under them on the leading edge.
  Under the title, the facts flow as prose: the live dot (only when live), the bus count, "~48 min de viagem", the destination for single-direction lines.
- Stop view order: header, arrivals by line, the timetable ("Mais tarde"), then "Como chegar aqui" and "Me avise" with its alerts, then the lines of the stop (owner, 2026-12-06: arrivals first).
- Line card: one row, over the map: plate, the line name whole (14/18 px), the timetable button and the star.
  It is 56 px tall when the name fits two lines; a longer name grows it and is never cut.
  It does not change with the sheet's height, and opening a bus of the line keeps it.
  A bus with no line has the empty plate and "Sem linha informada".
- The line's facts (bus count, trip time, length) open the sheet, above the direction selector.
  While positions are late or the live feed is down they take `--color-warn-text` and stick to the top of the sheet.
- Bus sheet, two heights (`data-two-snaps`: half and full are the same).
  At rest: "Carro 4091", direction and destination, follow and close; the next stop with its `Eta` and confidence bars; a rail from the last stop to the next with the bus on it; "Passou por <ponto> às HH:MM" (the time only when two positions bracket the stop) and the position's age; speed, share and length of the route covered, and the timetable interval with "~".
  At full: also the nearest stop, the next planned departure back ("programado"), the company, the time of the last position and the next stops.
  The header sticks to the top, so "posição antiga", "sem sinal" and "sem conexão" are never scrolled away.
- Direction selector: two equal segments, each with direction word and icon in its colour, a bus count and the destination.
  The selected destination is shown whole, the other in two lines at most; the selection slides between them.
  With a probable count ("~2") the bus glyph is hidden under 360 px wide.
- The sheet handle takes 36 px of the sheet and its 44 px touch target reaches 7 px over the map.
- List rows share one leading slot 52 px wide, so names in a scanned list start on one edge ("Alignment").
  A vehicle row starts with "Carro 4091"; its meta line carries the direction tag and the position note, wrapping at a word.
- Lines at a stop are plates without a frame; a duplicated line number adds its first destination on a second line under the plate.

## Map

- Basemap: the OpenFreeMap style is muted at load (`src/map/basemap.ts`): every `*-color` paint value keeps its luma and alpha and 12 % of its saturation.
- Selected route: casing in `--map-casing` under the route colour (`--map-route-*`), with white chevrons from zoom 12; the line is 4.5, 6 and 8.5 px wide at zoom 11, 13 and 16, its casing 8, 9.5 and 12 px.
  Only the selected direction is emphasised (owner, 2026-12-05): the other direction draws as a thin neutral line, `--dir-none` at 55 %, 1.5 → 2.5 px (zoom 11 / 16), with no casing, chevrons or offset.
  Its buses are small neutral markers with no label (`inOtherDirection`, engine trajeto); tapping one switches the line view to that direction, and the "Em operação" list shows the selected direction only. A bus whose direction is not confirmed, and every bus of a circular line, is drawn as before.
- Place names: `name:pt`, else the local name.
  Town, bairro and road names are darker (light) or lighter (dark) than the basemap's own, with a 1.6 px halo, at 11.5 to 14 px (`readableLabel`, `src/map/basemap.ts`); on the dark map the trunk and primary roads also show their number (MT-040).
  The basemap's tiles name almost no bairro of Cuiabá or Várzea Grande, so Parada draws its own: `public/data/bairros.json` (508 names from `places.json`, about 6 KB gzipped, downloaded once per version), fetched after the first buses are drawn, drawn under the basemap's road names (avenues and highways keep their room) and under the route and the buses, and placed clear of the open route (`parada-route-keep-out`): a name the route would cross is left out, not cut. Never with "Economia de dados", where the basemap's few names stay.
- Home map: buses with a line in ink, buses without one grey; direction hues only on the selected line's buses, the selected bus and the buses serving the selected stop.
- Bus labels, 12 px: on the home map the line number ("~" prefix when inferred) from zoom 12.5 where it does not collide, "Carro N" for buses with no line from 14. With a line selected every bus on screen is that line, so none is labelled; the selected bus carries its fleet number on its roof.
- Route stops: white fill, direction-colour ring. Selected stop: `--map-selected` dot with a casing ring and a soft halo.
- My location: a vivid blue dot, `--map-user` (`#0a7cff` light, `#2f86ff` dark), 22 px with a 3 px white ring and a soft blue halo (owner, 2026-12-14: "azul e não branco"); it is a different blue from the IDA route and never carries a chevron.

## Bus marker

`src/map/busIcon.ts` is the source of truth; the map engineer's round-1 report (`docs/design/review/r1-applied-map.md`) has its measured values.
The rules it follows:

- It reads as a city bus seen from above (owner, 2026-12-07): a long body lit across the roof, windscreen, side windows, roof boxes, head and brake lamps; never a car, arrow or pin.
- Ordinary buses are 42 px long at zoom 13, 34 px at zoom 11 and 48 px at 16 (owner, 2026-12-14: "Ônibus maior"); the open line's other direction stays 19 to 27 px; the small drawing (no windows or roof boxes) below zoom 12.
- The open bus is 64 px long from zoom 14 with its fleet number on the roof, redrawn on a heading change of 3° or more. Seen moving, it casts a beam ahead; stopped, its brake lamps light.
- IDA and VOLTA differ by a shape cue that survives greyscale at the smallest drawn size, not by colour alone.
- Heading unknown or `uncertain`: a non-directional token, the same glass at both ends.
- `stale` (no signal): flat grey body, no lamps, a thin close-set dashed ring. `off-route`: drawn at the reported position with a thick long-dashed ring, in ink unless the engine inferred its trajeto (the feed's direction label is unchecked there); its vehicle view shows no direction either.
- Provável: hollow body with a dashed outline in the direction colour; label keeps the "~" prefix. No line: grey body.
- Choosing a bus opens one ring around it (600 ms) while the camera flies to it (950 ms). A change of direction traces the route (750 ms). The part of the open bus's trajeto behind it is washed toward the casing. Reduced motion cuts all three animations.

## Motion

- A view's content arrives with a fade and a 10 px rise over `--dur-enter` 320 ms; a new figure on the bus sheet enters over `--dur-swap` 260 ms.
- Sheet and the map-control stack: `--dur-sheet` 420 ms on `--ease-drawer`, which overshoots slightly; round 1 rules that a drag release springs from its velocity and reduced motion snaps (shell engineer).
- Press feedback: filled buttons `scale(0.97)` over `--dur-press` 120 ms; rows, cards, icon buttons and links take the selected step on `:active`, since the tap highlight is off.
- Map camera: 600–700 ms eases on selection, 250 ms zoom steps, all zero under reduced motion.
- `prefers-reduced-motion` removes every CSS transition and animation except the loading spinner.
- Hover styles exist only under `(hover: hover) and (pointer: fine)`.
