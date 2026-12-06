# Round 1 applied: MAP

Owner: MAP agent. Files touched: `src/map/busIcon.ts`, `src/map/layers.ts`, `src/map/controller.ts`, `src/map/palette.ts`, `src/map/basemap.ts`, `src/map/basemap.test.ts`, `src/map/layers.test.ts` (new), and one assertion in `src/state/vehicles.test.ts` (see "For another owner").
Evidence: `docs/design/r1/map/`.

## Rows

| Report | Location | Result |
| --- | --- | --- |
| r1-accessibility | HIGH, controller.ts:598-613 (unlined bus reachable only by map tap) | follow-up: no map change needed; the fix is a `vehicle` search kind in `src/state/search.ts` (SHELL) rendered in `SearchView` (SYSTEM) |
| r1-accessibility | HIGH, controller.ts:458,479,548 (follow ignores reduced motion) | applied, `controller.ts`: under reduced motion the loop runs at 250 ms, never rAF, and the camera recentres only when the bus leaves the middle half of the padded view (`inMiddleHalf`) |
| r1-colors | HIGH, busIcon.ts:51 (direction by colour only) | applied, `busIcon.ts`, `controller.ts`: VOLTA's rear half is shaded toward the map glass (lighter on light maps, darker on dark). The proposed full-length hatch and a dark lengthwise stripe were both tried and failed the greyscale crop at zoom 10 (a 5 px wide body: the light stripe read as a hollow, stale bus; the dark one vanished). See `sprites-light.png`, `sprites-dark.png` |
| r1-colors | HIGH, controller.ts:145-166 (other direction at 45 %) | applied with a smaller offset, `controller.ts`: `line-opacity` 1, drawn above the casing and under the selected line, `line-offset` 2.75 / 3.5 / 4.5 px at zoom 11 / 13 / 16 instead of 5 → 8. Priority 1 wins: the proposed 8 px at zoom 16 puts the line beside a bus of that direction where the two trajetos diverge (bus half-width there is 6.3 px); 4.5 keeps the line under the bus body and still shows both colours side by side on shared roads (`state-*-stale.png`) |
| r1-colors | HIGH, controller.ts:326-327 (stale fade) | applied per the planner's ruling, `busIcon.ts`, `layers.ts`, `controller.ts`: no `icon-opacity`; stale draws hollow (surface fill, direction-colour outline and details); stale label at 0.75 |
| r1-colors | LOW, controller.ts:239,248 (`p.text` as selected-stop fill) | applied, map half, `palette.ts`, `controller.ts`: reads `--map-selected`, falling back to `--map-text`; token is SYSTEM's (below) |
| r1-gesture | MEDIUM, controller.ts:445-459 (`jumpTo` cancels zoom) | applied, `controller.ts`: no follow `jumpTo` while `map.isZooming()` |
| r1-motion | MEDIUM, controller.ts:516-526 (`setPadding` jump) | applied, `controller.ts`: after the first padding, the new centre is the lngLat already at the new padded middle, applied with the padding in one `jumpTo`, so the map holds still when the sheet snaps |
| r1-polish | MEDIUM row 1, busIcon.ts:13-65 (car proportions) | applied, `busIcon.ts`, `controller.ts`: body 12 × 42 r 2.5, no mirrors, flat windscreen band, three roof hatches, sizes +10 %, `-s` small drawing below zoom 12, halo 18 → 32 |
| r1-polish | MEDIUM row 3, busIcon.ts:61-63 (no-heading bus points north) | applied, `busIcon.ts`, `layers.ts`: an 18 × 18 token with the same band at both ends, never rotated, for `uncertain` and for any bus whose `bearingDeg` is null |
| r1-polish | MEDIUM, controller.ts:97 (attribution look) | follow-up: CSS only, `.maplibregl-*` blocks belong to SHELL; no map change needed |
| r1-polish | LOW row 8, controller.ts:318-323 (label offset) | applied, `controller.ts`: the proposed `text-offset` interpolation, on the new label layers |
| r1-slop | HIGH, busIcon.ts:15-56 (reads as a car) | applied through r1-polish row 1 per the ruling (its 14 × 42 body and kept rear window not used) |
| r1-typography | LOW, controller.ts:225,320 (11 / 10 px map text) | applied, `controller.ts`: stop labels and every bus label 12 px |
| r1-vercel | HIGH, controller.ts:598-617 (vehicle search) | follow-up: same as r1-accessibility HIGH 1, SHELL / SYSTEM |
| r1-vercel | HIGH, layers.ts:81 (home map coloured by direction) | applied, `layers.ts`: no selection draws buses with a line in ink (`unico`), no line grey; hues on the selected line's buses, the selected bus, and buses whose trajeto serves the selected stop |
| r1-vercel | MEDIUM, basemap.ts:73-83 (English place names) | applied, `basemap.ts` + test: every symbol layer whose `text-field` shows a name gets `['coalesce', ['get', 'name:pt'], ['get', 'name']]`; road refs untouched |
| r1-worst-case | layers.ts:76 (label collision of 6-char fleet numbers, `~` labels) | follow-up: verified with the fake fleet only ("Carro 10177" from zoom 14, lowest placement priority); not checked against the real feed |
| r1-writing | MEDIUM, layers.ts:76 (bare fleet number) | applied, `layers.ts`: "Carro 4091" |

Lead's precision facts, also applied:

- Direction comes from the engine's trajeto: `vehicleSentido` (in `src/map/layers.ts`, used by LineView and VehicleView too) now resolves `match?.trajetoId ?? inferredTrajetoId ?? fix.trajetoId` through the network and never falls back to `fix.sentido`. Test: a fix labelled volta with the ida sibling inferred gets the ida key (`layers.test.ts`).
- Rotation only from `view.bearingDeg`; null draws the token (test).
- Vehicle view draws the followed bus's route from the same resolved trajeto (`trajetoOf`), not `match` only.

## Display states on the map

| `displayState` | Marker | Evidence |
| --- | --- | --- |
| `on-route` | solid long bus, rotated, key colour | `state-{light,dark}-on-route.png` |
| `uncertain` | ink token, never rotated, never a direction hue | `state-*-uncertain.png` |
| `off-route` | bus at the reported position plus a dashed ink ring | `state-*-off-route.png` |
| `unassigned` | grey (`none`) | `state-*-unassigned.png` |
| `stale` | hollow body, solid outline in its colour, label at 0.75 | `state-*-stale.png` |

Absent field: `stale` → stale, a match → on-route, a trajeto without a match → off-route, else unassigned (`displayStateOf`).
The fake feed's engine (`src/dev/fakes.ts`) sets no `displayState`, so `?fake=1` shows the fallback; the state screenshots set the field on five buses inside the page, for evidence only.

Labels: one competing layer (selected line's buses at every zoom where they do not collide and placed first, other lines from 12.5, "Carro N" from 14) and one forced layer for the selected bus. The task asked for line labels below 12.5; measured, labels from 11.5 cost a median of 7 long tasks per 10 s of panning with 450 buses (A/B in a copy of the tree: labels off → 1, threshold 12.5 → 0), so performance (priority 2) keeps 12.5.

## For another owner

`src/state/app.ts` (lead / UI engineer): on a cold load of `?veiculo=`, `engine?.view(r.vehicleId, clock.value)` short-circuits while the engine is null, so `clock` is never subscribed and `selectedLineId` stays null: no route, whole fleet in ink.

```diff
   if (r.view === 'vehicle') {
     // Re-evaluated every second; the computed only notifies when the line actually changes.
-    const v = engine?.view(r.vehicleId, clock.value);
+    const now = clock.value; // read first: subscribes even before the engine exists
+    const v = engine?.view(r.vehicleId, now);
```

`src/ui/styles/tokens.css` (SYSTEM): the role the map now reads (rendered value unchanged).

```diff
   --map-text: var(--gray-ink);
+  --map-selected: var(--gray-ink);
 ...
     --map-text: var(--gray-mist);
+    --map-selected: var(--gray-mist);
 ...(and the [data-theme='dark'] block)
   --map-text: var(--gray-mist);
+  --map-selected: var(--gray-mist);
```

`docs/DESIGN.md` (SYSTEM), sections "Map" and "Bus marker":

```diff
-- Selected route: casing ... Other direction: its own colour, 2 → 4 px, 45 % opacity, underneath.
+- Selected route: casing ... Other direction: its own colour at full opacity, 2 → 4 px, above the casing and under the selected line, offset 2.75 / 3.5 / 4.5 px (zoom 11 / 13 / 16) to its right, never more than half a bus width.
+- Place names: `name:pt`, else the local name.
 ...
-- Logical box 48 × 48, body 18 × 36 with r = 5, ...
-- Body in the direction colour, ... a curved windscreen and side mirrors at the front, a rear window, two roof hatches ...
-- Heading unknown: no mirrors, the same glass band at both ends, so the drawing claims no direction.
-- No line: grey body. Stale fix: 45 % opacity.
-- Size: `icon-size` 0.4 at zoom 10 ..., 0.62 at 13, 0.95 at 16; the selected bus ×1.3–1.5 with a direction-colour halo (16 → 28 px radius ...)
-- Label: line number (or fleet number when there is no line) from zoom 12.5, 12 px ...
-- 14 images per style load ...
+- Box 24 × 48, body 12 × 42 r = 2.5, flat windscreen band at the front, three roof hatches (dropped below zoom 12), no mirrors.
+- With nothing selected, buses with a line are ink and buses without one grey; direction hues only on the selected line's buses, the selected bus and the buses serving the selected stop.
+- VOLTA's rear half is shaded toward `--map-glass` (lighter on light maps, darker on dark): the greyscale cue beside the hue, proven at zoom 10, 13, 16 (`docs/design/r1/map/sprites-*.png`).
+- `displayState`: on-route solid bus; uncertain or no bearing: an 18 × 18 token, same band at both ends, never rotated, ink when uncertain; off-route: the bus plus a dashed ink ring; unassigned grey; stale hollow (surface fill, coloured outline), label at 75 %.
+- Size: `icon-size` 0.44 / 0.68 / 1.05 at zoom 10 / 13 / 16, selected 0.66 / 0.94 / 1.32 with a halo of 18 → 32 px.
+- Labels 12 px: selected bus always; selected line's buses wherever they do not collide; other lines from zoom 12.5 by collision; "Carro N" from 14.
+- 33 bus images, one ring and one chevron per style load (about 7 ms at 3×).
```

SYSTEM, views: `vehicleSentido` no longer falls back to `fix.sentido`; `VehicleView.tsx:52` and `LineView.tsx:163` now get null for a bus with no known trajeto (the feed's label is wrong about 1 % of the time).

SHELL: the attribution restyle (r1-polish MEDIUM, `.maplibregl-ctrl-attrib`) and the vehicle search kind are yours.

`src/state/vehicles.test.ts` (no owner listed): I changed one expected label, `'Pc'` → `'Carro Pc'`, to match the r1-writing row.

Integration: `pnpm perf --check` will report `build.map_js_gzip_bytes` +1 322 B (446 364 → 447 686), the cost of this change (states, labels, sprites); it needs an `--update` accepted in the PR.

## Gates (as observed)

- `pnpm check`: typecheck and lint pass. Format fails only on `test-results/.last-run.json`, an e2e artifact (not mine). Unit tests: 228/229. `src/engine/perf.test.ts` "views() averages under 1 ms" failed under parallel load and passes alone.
- `npx vitest run src/map src/state/vehicles.test.ts`: 32 passed.
- `pnpm perf --check --only build,runtime --rounds 3` (tree shared with the other two agents): runtime long tasks 0, frame-gap p95 33.4 ms, heap journey +0.46 MB, all ok. Build regressions: entry JS +8 066 B gzip and CSS +3 146 B gzip are not map code; map chunk +1 322 B gzip is mine.
- Load and engine perf groups not run.

## Not verified

- Real feed (screenshots use `?fake=1&frota=450`); real `displayState` values seen only through the injected states.
- The `setPadding` fix and the `isZooming` follow guard were not exercised by a scripted sheet drag or double tap; code path only.
- Reduced-motion follow not captured on screen.
- `pnpm e2e` not run; no e2e file references the map layers or the changed labels.
