# Round 1 review: motion

Motion inventory (scope files):

| Element | Driver | Property | Duration / curve | Location |
| --- | --- | --- | --- | --- |
| Sheet snap | CSS transition (inline `transition` toggled by `setOffset`) | `transform` | `--dur-sheet` 320ms `--ease-drawer` | `src/ui/styles/app.css:407`, `src/ui/Panel.tsx:69-74` |
| Sheet drag | pointer handlers, direct `style.transform` | `transform` | 1:1, transition `none` | `src/ui/Panel.tsx:88-98` |
| Map-control stack | CSS transition, transform from `sheetVisiblePx` | `transform` | 320ms `--ease-drawer` | `src/ui/styles/app.css:246`, `src/ui/App.tsx:207-208` |
| Filled button press | CSS transition | `transform: scale(0.97)` | `--dur-press` 120ms `--ease-out` | `src/ui/styles/app.css:203-206` |
| Spinner | `@keyframes spin` | `transform: rotate` | 0.8s linear infinite | `src/ui/styles/app.css:843-849` |
| Hover fills | no transition, gated by `(hover: hover) and (pointer: fine)` | `background` | instant | `src/ui/styles/app.css:851-881` |
| Reduced motion | `transition/animation: none !important`; JS `dur()` returns 0; sheet `setOffset` drops the transition | all | 0 | `src/ui/styles/app.css:883-890`, `src/map/controller.ts:102`, `src/ui/Panel.tsx:72` |
| Map camera | MapLibre `easeTo` / `fitBounds` / `zoomIn/Out` | camera | 600 / 700 / 250ms, MapLibre default easing | `src/map/controller.ts:451-455, 537, 541-545, 575-576, 587` |
| Map padding on sheet snap | MapLibre `setPadding` (= `jumpTo({padding})`, `maplibre-gl` 6.21.0 `src/ui/camera.ts:637-639`) | camera | instant | `src/map/controller.ts:516-526` |
| Bus markers | `setTimeout` 250ms (fleet) or rAF (line/vehicle view with map visible), `setData` of engine positions, paused while `pageHidden` | GeoJSON source | per frame / 4 Hz, `fadeDuration: 0` | `src/map/controller.ts:432-487, 91` |
| Followed bus camera | `jumpTo` each frame after a 600ms `easeTo` | camera | per frame | `src/map/controller.ts:446-461` |
| Selected-bus emphasis | data-driven `icon-size` / halo layer filter | symbol | instant | `src/map/controller.ts:271-317` |
| Status chip dot | class swap | `background` | instant (DESIGN.md: no motion on the status dot) | `src/ui/App.tsx:56-62`, `src/ui/styles/app.css:145-160` |

| Severity | Location | Before | After | Why |
| --- | --- | --- | --- | --- |
| MEDIUM | `src/map/controller.ts:516-526` | Every sheet snap calls `map.setPadding({... bottom: bottom + NAV_SPACE ...})`, which in MapLibre 6.21 is `jumpTo({padding})`: the centre lngLat moves to the middle of the new padded area in one frame. At 390x844, peek to half changes `bottom` from 236 to 498 px, so the whole map, buses included, teleports about 131 px up while the sheet is still gliding for 320ms; half to full jumps about 141 px more. | Keep the map still when only the padding changes: read the lngLat currently under the new padded centre before applying it, then apply both together: `const c = map.unproject([map.getContainer().clientWidth / 2, (top + map.getContainer().clientHeight - newBottom) / 2]); map.jumpTo({ center: c, padding: { top, bottom: newBottom, left, right: 0 } });` (compute `top`/`left` exactly as now). The eased move to the selection stays with the deferred `frameSelection()` (600–700ms, `dur()`), which already accounts for the new padding. | Teleporting state passes the gate in `find-animation-opportunities`: tens of snaps a day, purpose "preventing a jarring change" on the map, which is the interface. The fix is less motion, not more, and moves no bus relative to the map, so engine positions stay exact. Code claim from MapLibre source; the on-screen jump size is computed from `src/state/layout.ts:28-36`, not observed (preview down). |
| MEDIUM | `src/ui/Panel.tsx:76-87, 97` | `onDown` stores `off0: offset`, the *target* snap offset. Grabbing the sheet while its 320ms snap transition is still running, the first `onMove` sets `transition: none` and `translateY(off0 + dy)`, so the sheet jumps from its on-screen position to the target position under the finger. | On pointer down, freeze the sheet where it is and start the drag from that live value: `const live = new DOMMatrix(getComputedStyle(el).transform).m42; setOffset(live, false); drag.current = { ..., off0: live, ... }`. | `STANDARDS.md` **Interruptibility**: motion the user may grab mid-flight retargets from its current state, never restarts from a logical value. The sheet is the product's main gesture surface. Code claim; not observed (preview down). |
| LOW | `src/ui/App.tsx:203-208`, `src/ui/Panel.tsx:69-74`, `src/state/layout.ts:36, 47` | The map-control stack follows `sheetVisiblePx` (the snap), not the drag: while the sheet is dragged 1:1 the controls stay at the old snap height and only move, 320ms, after release. Going half to full, `MapControls` unmounts at once (`mapVisible` false) while the sheet still slides up for 320ms. | Drive the controls from the same `setOffset` the sheet uses: give the stack a ref (or `document.querySelector('.map-controls')`) and in `setOffset` set `ctrl.style.transition = el.style.transition; ctrl.style.transform = \`translateY(${-(height - px - NAV_SPACE)}px)\``. Keep the unmount, but after the sheet's `transitionend`. | DESIGN.md **Motion** couples the sheet and the map-control stack on one 320ms `--ease-drawer`, and `choreograph`: sub-animations of one component share a timing family. During a drag they are two objects. Code claim; not observed. |

Not verified: every runtime observation. The preview at `http://localhost:5181/?fake=1&frota=450` refused connections (`ERR_CONNECTION_REFUSED`), so the padding jump, the mid-flight drag jump, frame timing of the per-frame `setData` loop in line/vehicle view with 450 buses, and whether the always-on `will-change: transform` on `.sheet` (`src/ui/styles/app.css:408`) earns its layer were not measured. Bus-marker smoothness at 4 Hz (step size at zoom 16+) was not observed. Sound and haptics: none in scope, nothing to check.

1. App shell and floating chrome: `src/map/controller.ts:516-526`
2. Status chip: clean
3. Theme switch: clean
4. Map controls (zoom, locate, recentre): `src/ui/App.tsx:203-208`
5. Tab bar / segmented navigation: clean
6. Panel (bottom sheet / side panel): `src/ui/Panel.tsx:76-87, 97` | `src/ui/Panel.tsx:69-74`
7. Search field and results: clean
8. Home (favourites, nearby stops): clean
9. Line header and plate: clean
10. Direction selector: clean
11. Vehicles in operation list: clean
12. Stop list with ETAs and scheduled times: clean
13. Stop view (arrivals): clean
14. Vehicle view: clean
15. Shared rows, badges, empty/error/loading states: clean
16. Bus marker and map layers: `src/map/controller.ts:516-526` (frame cost not reviewed at runtime: preview down)
17. Base map restyle and route/stop drawing: `src/map/controller.ts:516-526`
