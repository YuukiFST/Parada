# src/engine — map-matching, interpolation and ETA estimation implementing `CreateEngine`. Owner: engine engineer.

## Real-data calibration (2026-12-05)

Recorded with `node scripts/eval/record.ts` (45 min, Saturday afternoon, 170 snapshots in
`fixtures/live/`), scored with `node scripts/eval/replay.ts [--perf] [--cold=10] [--no-prior]`.
The upstream omits zeros: `speed` and `bearing` are null when 0, so null speed mostly means
stopped or slow; the engine treats it as unknown and uses fix history and the learned profile.

Inputs beyond `createEngine(network)`:

- `createEngine(network, { pacePrior })` or later `engine.setPacePrior(prior)`, with
  `prior = pacePriorFromSchedules(network, schedules, dayTypeOf(new Date()))`: cold-start pace
  per trajeto from the median planned trip time. It is scaled live by a fleet-wide factor.
- `predict(id, now)` and `etaTo(id, stopId, stopDistM, now)` are diagnostics for evaluation.

Kept from the replay: fleet factor (`MODEL_FLEET_PRIOR_S`), stronger trajeto shrinkage
(`MODEL_TRAJ_PRIOR_M` 12000), per-vehicle pace ratio (`VEHICLE_RATIO_*`), own speed for 20 s.
Rejected: blending in schedule + `delay`, dead reckoning for buses without a trajeto, a hold
for null speed, horizon ramp changes, matching window changes (see params.ts defaults).

## Trajeto inference (2026-12-05)

`infer.ts`. About two thirds of the fleet comes without `patternId`. For those buses the engine
scores candidate trajetos near each fix (lazy network-wide grid, `INFER_*` in params.ts) over
successive fixes: lateral offset, along-shape progress versus straight-line displacement,
displacement direction versus the shape, the reported heading (weak: upstream bearings are
sometimes 180° off), dwell at the candidate's stops. A "no trajeto" hypothesis competes too.
A candidate is accepted after leading the runner-up and "none" by `INFER_ACCEPT_MARGIN` on
`INFER_ACCEPT_STREAK` consecutive scored fixes with `INFER_ACCEPT_TRAVEL_M` of travel, and
released when it misses, re-anchors backwards (by day, for a bus with no feed line, not when that undoes a recent forward jump along the shape: `INFER_JUMP_UNDO_MS`) or is overtaken. Before acceptance the bus stays
at its raw fix. A feed `routeId` without pattern restricts candidates to that line.

Priors: the line the feed last gave the same vehicle id (`INFER_LINE_PRIOR`, half after 12 h)
and, within 30 min, the trajeto that should follow (sibling after a finished trip, same trajeto
after a mid-trip drop). Lines sharing a public number (409, 706, A07) count as one line.

Repair: when the feed trajeto does not match, its siblings are scored (feed gets
`INFER_FEED_PRIOR`); a sibling that wins replaces it, marked inferred.

Output: `VehicleView.inferredTrajetoId`, `trajetoOf(id)`; `arrivals` from inferred buses are capped
at `media` and use the line's public number. By day an unlabelled bus also takes the line it
reported in this service day after `INFER_MEM_ASSIGN_M` (200 m) on it since the feed last reported a line for it, or at once when
`/api/memoria` says the collector saw that much (then only in the direction it followed). `exportModel()` adds `ids: {vehicleId: [lineId,
trajetoId, atMs, frac]}` to the same v1 JSON (older snapshots import fine; older apps ignore it).

Replay (`node scripts/eval/replay.ts [--perf] [--sweep] [--no-infer]`) hides the assignment of
feed-assigned buses (cold / lost after first trip / line kept) and scores the inference; the
vehicle halves split by id hash, thresholds chosen on the tune half (`--sweep`).

## Display invariants (2026-12-05)

Modules: `engine.ts` (ingest, fix sanity, trajeto choice), `state.ts` (per-vehicle state,
matching), `display.ts` (prediction, hold, bearing, display state), `eta.ts`, `direction.ts`
(siblings, direction evidence), `heading.ts` (feed heading convention).

- Heading convention: the live feed's `bearing` is a math angle (0 = east, counter-clockwise),
  not a compass bearing: `90 - b` agrees with the movement between fixes to a median of 9°,
  the raw value to 98°. `wire.ts` should convert it upstream; until then `FeedHeading` detects
  the convention from the fleet's movement and converts (a compass feed stays as is).
- Direction: a fix behind the previous fix's match is direction evidence. One step back over
  `DIR_BIG_STEP_M`, `DIR_BACK_STEPS` consecutive steps back, or a moving heading against the
  segment re-evaluate at once: the opposite sibling (same public number, other sentido) on which
  the bus moves forward takes over, as `inferredTrajetoId`, so line, colour, bearing and
  arrivals follow; ida and volta on a shared street are told apart by movement along the shape,
  not by lateral offset. With no sibling that fits, the bus is `reversing`: drawn at its fix,
  `uncertain`, left out of arrivals. A standing bus (below `DIR_HEADING_MIN_SPEED_KMH`) never
  produces a step back.
- Monotonic display: a new prediction behind the marker (overshoot, GPS noise) holds the marker
  until the prediction catches up, at most `DISPLAY_HOLD_MAX_S`; beyond `DISPLAY_HOLD_MAX_M` it
  jumps. The hold never applies to a direction switch.
- Fix sanity: a fix implying more than `FIX_MAX_KMH` from the last good one, off the bus's own
  trajeto, is held until the next fix confirms or refutes it. Timestamps going back are dropped.
- First fix on a stretch the shape passes twice in opposite directions, with no heading:
  `uncertain`, not extrapolated, until movement picks the pass.
- Extrapolation stops `PREDICT_MAX_AHEAD_M` past the last fix's match.
- Bearing: on a shape, the chord from `BEARING_BACK_M` behind to `BEARING_AHEAD_M` ahead; off
  shape, the feed heading, else the last bearing shown while standing.
- `VehicleView.displayState`: `on-route` (draw on the shape, normal), `uncertain` (draw dimmed,
  no direction arrow emphasis, do not animate along the line), `off-route` (draw at the GPS
  position with `offsetM` as the detour size), `unassigned` (no trajeto), `stale` (old fix).

Measured by `node scripts/eval/replay.ts <recording> [--json]`: section "invariants" in the
text, `invariants` in the JSON (`scripts/eval/invariants.ts` documents every field). `views()`
is sampled at 1 Hz between snapshots and compared with truth interpolated between fixes.

## Learned times (seam, switched off)

`engine.setStretchTimes(times | null)`, types in `stretch.ts`, exported by `index.ts`. Nothing calls
it yet; without a call every prediction is bit for bit what it was (`node scripts/eval/replay.ts
<recording> --json` gave byte-identical output on both Saturday recordings).

- `times.profile(trajetoId, fromM, toM, nowMs)` returns `{ p10, p50, p90, n }` in seconds per metre,
  stops included, for the hour and day type of `nowMs`. `p50` replaces the trajeto's own pace as the
  prior of that 200 m stretch. `p10` and `p90` are accepted and not used yet: the range on screen
  comes from the engine's measured error (`src/state/faixas.ts`).
- `times.recent(trajetoId, fromM, toM, nowMs)` returns `{ pace, n, atMs }`, the pace of the last
  passages. It pulls the prior by `n / (n + RECENT_PACE_PRIOR_N)` and is dropped after
  `RECENT_PACE_MAX_AGE_MS`. `atMs` is on the device clock, like `VehicleFix.transmittedAt`.
- Either lookup may be absent or return null for a stretch; that stretch keeps today's prior.
- What the phone itself observed stays on top: the segment's own traversals and the bus's ratio.
- The fleet factor scales the timetable only, so a profile is not corrected by it: publish profile
  and recent pace together (`docs/aprendizado.md`).
- Ids are those of the loaded network. A published file must be keyed by line, direction and
  geometry and resolved to `trajeto.id` by the caller, since the MTU renumbers trajetos.
- The lookups run for every stretch of every arrival, every second: an array read, no allocation.

`RECENT_PACE_PRIOR_N` is a guess: tune it on the scoreboard, then prove the whole thing there
(`docs/avaliacao-previsoes.md`) before any call ships, and run `pnpm eval:faixas --gravar` after.

## Inferred line kept by day (2026-12-15)

By day an accepted inferred trajeto of a bus with no line at all in the feed is kept when a
re-anchor puts it back where it was before a recent false forward jump along a looping shape
(`undidJump`, `INFER_JUMP_UNDO_MS`). Hold and carry over stay night-only in the app (`dayHoldCarry`, off): on top of that rule they
raised the off-route, wrong-direction and heading ratchets (measured 2026-12-15); the collector may turn the option on. A bus whose feed
reports a line or trajeto, and every bus at night, keeps the old release.
`regression-604-reencaixe.test.ts` replays the recorded 604 morning of 15/12, when the engine let
go of the line at 07:02. `ttSpareFollowedM` (default 0) stops the timetable counting against a
candidate that followed that many metres since its last re-anchor with no miss now; the app
leaves it off and part 2 (the collector) is meant to turn it on.
