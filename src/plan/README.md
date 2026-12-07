# src/plan — "Como chegar" trip planning: the transit router (`index*.ts`, `router*.ts`, `types.ts`). Owner: trip-planning engineer; `places*.ts` and `walk*.ts` belong to the places engineer.

Design, parameters, evaluation and known wrong results: `docs/como-chegar-roteador.md`.
Evaluation: `node scripts/eval/plan.ts [--json] [--at=ISO] [--transfers=2]`.

## API (`src/plan/index.ts`)

- `planIndexFor(network)` / `buildPlanIndex(network, { transferRadiusM })`: built once (about 3 to 10 ms on a desktop, about 1.1 MB).
  The index owns scratch arrays reused by every query, so queries are not reentrant: run one at a time (one per worker).
- `planTrips(index, { from, to, departAtMs, maxWalkM = 800, maxTransfers = 1, walk, pace, schedules })` returns `PlanResult`: every `Itinerary` with the fewest buses, least walking first (walk and ride legs, totals, ranking cost) and `noRoute` with the reason when nothing was found.
- `stopsServing(index, { near, to, departAtMs, ... })`: stops near the rider from which some line reaches the destination, one option per line, with the alight stop and whether a transfer is needed.
- `enrichWithLive(index, itinerary, stopId => engine.arrivals(stopId, now), schedules, now)`: next buses per ride, `ao-vivo` or `programado` (never mixed), and an arrival range.

## Inputs the caller wires

- `schedules`: `loadSchedules()` from `src/data`; without it every wait is `desconhecido` and nothing is filtered as not running.
- `pace.prior`: `pacePriorFromSchedules(network, schedules, dayTypeOf(now))` from `src/engine` (ride basis `tabela`).
- `pace.model`: anything with `remaining(trajetoId, fromM, toM, nowMs)`, such as the engine's `SpeedModel` (basis `aprendido`).
  The engine does not expose its model today, so the app gets `tabela` until it does.

## Rules the UI must keep

- Every duration is an estimate; each ride carries `ridingBasis` and `waitBasis`, the itinerary a ranking `cost` that is not a time.
- Timetable times at stops after the first are estimates by distance (`PlannedDeparture.atFirstStop`).
- Rides with `suspectTrajeto` sit on stop data known to be wrong; `passesTerminal` rides may stand at the terminal.
