# Como chegar: the transit router

The router answers "how do I get from here to there by bus" in the rider's browser, with no server.
It returns which stop to walk to, which line and direction to board, where to get off, at most one transfer by default, and the walk at each end.
Code: `src/plan/` (`index-build.ts`, `router*.ts`, `types.ts`); API summary in `src/plan/README.md`.
Evaluation: `node scripts/eval/plan.ts [--json] [--at=ISO] [--transfers=2]`.

## Algorithm as built

The network has no trip-level timetables (only first-stop departures and trip durations), so the router works on trajetos, not trips.
It is a round-based search in the spirit of RAPTOR, run backwards from the destination, followed by a forward pass from the origin.

1. Egress: every stop within walking reach of the destination gets the cost of walking there.
2. Round r (r = 1 to maxTransfers + 1) scans every trajeto from its last stop to its first.
   It keeps the best "alight here and finish" value seen so far and writes, for each earlier stop, the cost of boarding there: expected wait plus in-vehicle time plus that best finish.
   Riding is therefore only forward along a trajeto's stop order; the opposite direction is a different trajeto and is never ridden backwards.
3. Between rounds, each stop's boarding cost spreads to itself (same-stop transfer) and to its walking neighbours (within 250 m), plus a transfer time and a transfer penalty.
4. Forward pass: for every stop within walking reach of the origin and every trajeto serving it, the router scans forward and keeps the cheapest direct ride per trajeto.
   Two-bus trips come from `router-pairs.ts`, which keeps the best way to ride every pair of lines; trips with two transfers follow the parent pointers left by the rounds.
5. Every candidate is rebuilt leg by leg with real times: the walk, the wait at the hour the rider actually reaches the stop, the ride, the transfer.
6. The option rule (below) says which of them the rider sees.

The backward labels also power `stopsServing`: the same forward pass, grouped by boarding stop and by line, lists the stops near the rider that reach the destination.

Circular trajetos (first stop equals last stop, 7 in the network) are scanned twice in a row, so a ride may pass the terminal; such a ride carries `passesTerminal` and 5 min of assumed layover.
Trajetos that visit a stop twice (14) keep both positions; a ride never ends at the stop where it started.
Lines that share a public number (409, 706, A07) are kept apart because every leg carries the line id; a transfer between two trajetos of the same line id is rejected.

### Time estimates and their basis

In-vehicle time per stop gap, best source first, and the basis each ride reports:

- `aprendido`: the engine's learned speed model (`SpeedModel.remaining`), when at least one learned traversal backs the stretch.
  The engine does not expose its model to the app yet, so this path is wired but unused.
- `tabela`: the schedule pace prior (`pacePriorFromSchedules`): median planned trip time over the trajeto length.
- `padrao`: 18 km/h, the engine's `DEFAULT_SPEED_KMH`.

Stop gaps whose along-shape distance is shorter than the straight line between the stops (the stop projected out of order or far off the shape) use 1.25 times the straight line instead.
That happens on 258 of 7714 gaps; 20 trajetos with three or more such gaps, plus the five listed in the README (0, 240, 169, 182, 196), are marked `suspectTrajeto`.

Waiting time, used for ranking only:

- `intervalo-tabela`: half the planned interval, from the departures within 45 min either side of the moment the rider reaches the stop (shifted by the trajeto's running time to that stop).
- `proxima-tabela`: with fewer than two departures in that window, the time to the next one.
- `desconhecido`: no timetable for the trajeto (or none loaded): 15 min.

A trajeto with no planned departure in the next 3 h is treated as not running at that hour.
Later legs pick their hour from a guess of when the rider reaches the stop (straight-line distance from the origin at 4 m/s).

Walking is the straight line times 1.3 at 1.2 m/s, as the task fixed; it is not a street path.

## Parameters and defaults

| Parameter | Default | Why |
| --- | --- | --- |
| `maxWalkM` (each end) | 800 m | About 11 min on foot at 1.2 m/s; the task default; the UI can raise it when the result says why nothing was found. |
| `maxTransfers` | 1 | Two transfers add 1 of 44 evaluated pairs and roughly double the query time. |
| Walking detour, speed | 1.3, 1.2 m/s | Task defaults; 1.2 m/s allows for heat and bags. |
| Walking transfer radius | 250 m (straight) | Stops on the two sides of an avenue or around a corner; 9646 links in the network. |
| `walkReluctance` | 2 | A walking minute ranks as two riding minutes (sun, no shade, slow phones in the hand); the common default in trip planners. |
| `transferPenaltyS` | 300 (ranking only) | A transfer must be worth 5 min to beat a direct ride. |
| `minTransferS` | 60 s (real time) | Getting off and reaching the next curb. |
| `unknownWaitS` | 900 s | Typical Cuiabá intervals are 20 to 40 min; half of 30 min. |
| `loopLayoverS` | 300 s | Buses stand at a loop terminal; not measured. |
| `noServiceAfterS` | 3 h | Night and early morning gaps; beyond that the line is not offered. |
| `utcOffsetMin` | -240 | Cuiabá has had no daylight saving time since 2019. |

### Pruning and ranking

Since 2026-12-06 (last section): every way with the fewest buses, no cap, least walking first in steps of 100 m.

1. Dropped outright: walking at least as much as walking straight to the destination; a bus trip slower than the walk-only trip; a ride back to its own stop; a transfer to the same line; a last ride that ends no closer to the destination than it starts.
2. Dropped when its first ride goes more than 300 m away from the destination and a trip without that detour is at most 10 min slower.
3. The same line numbers in the same order are one option, unless a second way of riding them arrives at least 5 min earlier and walks at least 100 m more.
4. One more bus is searched only when no bus trip is left with fewer.

### Live enrichment

`enrichWithLive` reads the engine's arrivals at each boarding stop and keeps only buses on the leg's trajeto and line id.
If any is there, the ride's departures are `ao-vivo` (each with the engine's confidence and whether the rider reaches the stop first); otherwise they are `programado` from the timetable, otherwise `sem-dados`.
The two kinds are never mixed in one list.
The arrival range adds: walking times 0.9 to 1.3; for live buses the measured range of `src/state/faixas.ts`, the one on screen; for planned buses plus or minus 12 min (`PLANNED_*_S`); ride time times 0.6 to 1.2 (`RIDE_FACTOR_*`, measured below).
The itinerary's basis is `ao-vivo` only when every ride rests on a live bus.

## Evaluation

Run on 2026-12-05 for a Monday at 08:00 (`--at=2026-12-07T08:00:00-04:00`), timetable pace, at most one transfer.
44 origin-destination pairs cover the centre, terminals (located at the last stop of the trajeto whose headsign names them), UFMT, the airport, shopping centres, the bus station, peripheral neighbourhoods of both cities and nine pairs that cross the river.

- Result: 27 pairs have a direct trip in the list, 15 need one transfer, 1 is walk-only (centre to Prainha, 0.4 km), 1 has none (Terminal CPA 1 to Terminal Pai André, `sem-conexao`; found with two transfers).
- Best itinerary, walking p10 / p50 / p90: 124 / 494 / 909 m; estimated door-to-door time: 36 / 55 / 88 min.
- After the router fixes of 2026-12-05 (backtracking last ride, bus slower than walking, off-shape stop gaps, ride-time bias; same run): 26 direct, 15 one transfer, 2 walk-only, 1 none; walking 130 / 421 / 906 m; door-to-door 35 / 47 / 78 min; timetable-pace ride-time ratio on the recordings p10 / p50 / p90 0.69 / 1.00 / 1.40 (was 0.59 / 0.85 / 1.19), absolute error p50 / p90 84 / 261 s (was 116 / 328 s).
- Query wall time p50 / p95: 0.7 / 1.9 ms on a quiet Ryzen 5 5500; mean CPU time per query 1.1 to 1.6 ms (one transfer) and 2.5 to 2.8 ms (two transfers).
  Other agents loaded the machine during several runs; wall p95 then reached 20 to 40 ms while CPU time stayed the same.
- Index build: median 3 to 5 ms on a quiet machine (up to 40 ms under load); 941 KB of typed arrays plus about 160 KB of heap.
- Budget (build under 150 ms, query under 30 ms here, phone several times slower): met with margin, so the router can run on the main thread; a Web Worker is not needed for these query sizes.

### Ride time against the recordings

Stop passages of buses with a feed trajeto in `fixtures/live/` (two Saturday-afternoon recordings, 45 and 30 min) were interpolated between matched fixes, and the router's estimate between the same two stops was compared with the observed time.
1489 stop pairs, median 2.3 km apart, suspect trajetos excluded:

| Basis | observed / estimated p10 / p50 / p90 | absolute error p50 / p90 |
| --- | --- | --- |
| `tabela` (timetable pace) | 0.59 / 0.85 / 1.19 | 116 s / 328 s |
| `padrao` (18 km/h) | 0.56 / 0.83 / 1.13 | 121 s / 338 s |

The timetable pace is no better than the flat default on these recordings, and both run about 15 % slow on a Saturday afternoon.
Weekday peaks are not recorded, so no correction is applied; the arrival range uses the p10 and p90 (0.6 and 1.2).
The upstream `delay` field, used for the planned-bus band, is unreliable: 3240 of 13995 values are over an hour; the rest have p10 -722 s and p90 +477 s, with an undocumented sign.

### Pairs

| Par | km | Resultado | min | a pé (m) | Linhas (melhor) | Avisos |
| --- | --: | --- | --: | --: | --- | --: |
| centro → ufmt | 4 | direta | 36 | 536 | 525 | 1 |
| ufmt → rodoviaria | 4 | direta | 49 | 784 | 503 | 0 |
| rodoviaria → aeroporto | 8.6 | direta | 70 | 1260 | 007 | 0 |
| aeroporto → centro | 6.7 | direta | 43 | 1127 | 024 | 0 |
| porto → vgFeb | 1.9 | direta | 31 | 198 | 103 + 024 | 1 |
| vgFeb → porto | 1.9 | direta | 30 | 852 | 007 | 0 |
| centro → vgCentro | 6.8 | direta | 47 | 838 | 024 | 0 |
| vgCentro → shopPantanal | 10.2 | direta | 52 | 510 | 024 | 0 |
| pedra90 → centro | 15.8 | direta | 88 | 249 | 721 + 711 | 1 |
| centro → pedra90 | 15.8 | direta | 88 | 618 | 720 | 0 |
| tijucal → ufmt | 6.1 | direta | 47 | 14 | 503 + 103 | 0 |
| jdImperial → shopEstacao | 9.6 | 1 baldeação | 83 | 494 | 103 + 109 | 0 |
| pqCuiaba → centro | 9.6 | direta | 51 | 226 | 609 | 0 |
| distrito → rodoviaria | 12.6 | 1 baldeação | 74 | 125 | 711 + 302 | 0 |
| cpa4 → centro | 6.7 | direta | 48 | 1263 | 310 | 1 |
| planalto → ufmt | 5.5 | direta | 49 | 403 | 330 | 3 |
| despraiado → coxipo | 7.8 | 1 baldeação | 47 | 190 | 308 + 711 | 1 |
| santaIsabel → shopPantanal | 5 | direta | 57 | 726 | 410 + 308 | 2 |
| tresBarras → centro | 4.8 | direta | 38 | 508 | 800 | 1 |
| goiabeiras → ufmt | 6 | 1 baldeação | 55 | 379 | 109 + 525 | 1 |
| termSaoSebastiao → centro | 12.3 | direta | 82 | 644 | 706 | 0 |
| vgCanelas → centro | 9.9 | 1 baldeação | 78 | 222 | 852A + 007 | 0 |
| vgCapaoGrande → aeroporto | 9.2 | 1 baldeação | 73 | 609 | 853 + 024 | 0 |
| vgCristoRei → coxipo | 3.4 | 1 baldeação | 95 | 540 | 022B + 613 | 5 |
| coxipo → vgCristoRei | 3.4 | 1 baldeação | 71 | 323 | 023 + 022B | 4 |
| arena → ufmt | 6.4 | direta | 52 | 867 | 103 | 3 |
| shopPantanal → termAndreMaggi | 10.5 | direta | 54 | 0 | 024 | 0 |
| termCpa1 → termPaiAndre | 20.3 | nenhuma (sem-conexao) | – | – | – | 0 |
| termCpa3 → centro | 7.1 | direta | 45 | 455 | 319 | 0 |
| termPaiAndre → ufmt | 14.6 | 1 baldeação | 124 | 203 | 751 + 017 | 0 |
| ufmt → aeroporto | 7.5 | direta | 66 | 842 | 017 | 0 |
| aeroporto → shopEstacao | 6.8 | 1 baldeação | 78 | 909 | 024 + 109 | 0 |
| pedra90 → termAndreMaggi | 19.5 | 1 baldeação | 125 | 156 | 721 + 024 | 0 |
| vgMatoGrosso → rodoviaria | 9.7 | 1 baldeação | 91 | 849 | 951 + 007 | 0 |
| tijucal → pqCuiaba | 5.1 | 1 baldeação | 50 | 124 | 508 + 609 | 0 |
| jdImperial → pedra90 | 8.7 | direta | 56 | 618 | 721 | 0 |
| centro → despraiado | 2.9 | direta | 26 | 224 | 308 | 0 |
| rodoviaria → shopPantanal | 1.4 | direta | 23 | 84 | 302 | 0 |
| centro → prainha | 0.4 | a pé | 8 | 559 | – | 0 |
| shopEstacao → termCpa1 | 8.3 | direta | 56 | 0 | 380 | 0 |
| distrito → tijucal | 2.9 | 1 baldeação | 42 | 207 | 711 + 517 | 0 |
| santaIsabel → vgFeb | 6 | 1 baldeação | 65 | 1110 | 410 + 007 | 1 |
| vgCentro → vgCanelas | 3.2 | direta | 37 | 458 | 852B | 0 |
| termAndreMaggi → ufmt | 8.7 | direta | 65 | 203 | 017 | 0 |

"Avisos" counts the evaluation's flags across all listed options of the pair, not only the best one.

## Known wrong results and limits

The three worst results the evaluation flags:

1. Cristo Rei (VG) to Coxipó, 3.4 km across the river: 95 min, first riding line 022B 1.8 km away from the destination through central Cuiabá, slower than walking.
   The router found no line joining the two within the walking limit, so it goes through the centre; whether a closer crossing line exists in reality is not verified.
2. Coxipó to Cristo Rei: 71 min, line 023 first rides 1 km away from the destination, also slower than walking.
3. Planalto to UFMT: the best line (330) runs on trajeto 164, whose stops are off its shape, and the alternative first rides line 313 442 m away from UFMT.

Other limits:

- Walking is a straight line times 1.3: a river, a highway or a fenced campus between the rider and the stop is not seen.
  A walking transfer across the Rio Cuiabá is checked only in the evaluation, against a hand-drawn river line (no case found).
- Later legs pick their timetable hour from a distance guess; on long trips near the end of service a leg may be judged running when it is not, or the reverse.
- Holidays use the weekday timetable (README "Limitações conhecidas").
- Terminal coordinates in the evaluation come from line ends and may sit a few hundred metres from the real terminal building.
- The learned-pace basis (`aprendido`) is untested on real data because the engine does not expose its model.

## What the UI must say to stay honest

- Every time is an estimate: show "cerca de" or "~" with minutes, never a clock time as if it were a promise, unless the departure is `ao-vivo`.
- Show the basis: a ride time from `tabela` or `padrao` is "estimado pela tabela" or "estimado"; a wait with `desconhecido` is "intervalo desconhecido".
- Planned departures at stops after the first (`atFirstStop: false`) are estimates by distance; never call them "horário oficial".
- Live departures keep the engine's confidence wording; an inferred-line bus never shows more than "aproximada".
- `suspectTrajeto`: the row says "Trajeto da linha N pode estar errado no cadastro", and the ride step asks the rider to confirm with the driver where to get off.
- A live bus is `catchable` by the early end of its measured range (`etaBounds`); "Saia em" goes by `earliestS`.
- Planned passes come from `dayPasses` (`src/state/schedule.ts`), each trip at its own duration, the same function as the stop screen.
- "Primeira saída": the first pass whose connections leave within 60 min of the rider surely being there (within 3 h when that one is over 3 h later). `node scripts/eval/plan-options.ts` exits 1 when an earlier one exists.
- `passesTerminal`: say that the bus passes the terminal and may stop there for a while.
- When `noRoute` is set, say why in words (no stop near the origin, near the destination, no connection, no bus at this hour) and offer to raise the walking limit or allow another transfer.
- The arrival range (`arriveAt`) is a range: show both ends when it rests on the timetable.

## 2026-12-06: trips past the timetable, next-day trips, pharmacies (track 1I)

Observed on 2026-12-05 at 23:20: the competitor listed four options from UFMT to Pantanal Shopping ("44 min" on 103 + 031); Parada listed only tomorrow's first bus as "362–500 min", and elsewhere "457–463 min", because the range counted the night's wait.
Three changes answer it: a ride may rest on a bus still on the road after the timetable, a next-day result keeps the wait out of the trip, and the timetable is read with two data errors fixed.

### Behaviour

- **Past the timetable.** When no planned departure is left that the rider reaches within the 3 h horizon, `waitAt` asks the buses on the road (`PlanQuery.live.buses`): the first bus on that trajeto that reaches the boarding stop after the rider, from its position along the trajeto and the router's pace, gives the wait (`waitBasis: 'onibus-na-rua'`).
  A bus with a reported line wins over an earlier one with an inferred line.
  The ride then carries `afterTimetable: 'linha-informada'` or `'linha-provavel'`, and the itinerary `provavel: true` when any ride rests on an inferred line.
- **Honesty at enrichment.** `enrichWithLive` still gives `ao-vivo` departures only from buses not excluded (the app excludes inferred-line buses).
  Past the timetable, an inferred-line bus on the leg's trajeto gives the new `provavel` departures: approximate minutes, the `baixa` error band, never `Eta`.
  The itinerary's basis is its least certain ride's: `ao-vivo` < `programado` < `provavel` < `estimado`.
- **Next day.** With `PlanQuery.nextDay: true`, when nothing runs tonight on any connection and no bus is on the road, `planTrips` plans the next service itself: from 04:00 (then 07:00, 10:00, 13:00 when nothing runs yet, as on Sundays), then again from just before the earliest option leaves, so no option's duration carries a wait.
  The result says so in `nextService` (`departAtMs`, `firstDepartureMs`, `tomorrow`).
- **The wait is not the trip.** `enrichWithLive` called with the real now returns `startsLater` (`departureMs`, `leaveAtMs`, `tomorrow`) when the first ride's next bus is a later service, and `tripS`, the duration range from leaving the origin: walk times 0.9 to 1.3 plus the ride range from that departure.
  Without `startsLater`, `tripS` is the arrival range minus now.
- **No overnight transfer.** When the first bus still runs tonight but a connection runs only on a later service (711 tonight, 007 tomorrow), the whole trip moves to that service and `startsLater` says when; before, the range was 412–420 min.
- **Tonight's last bus.** Near the end of service the search can count the evening's last bus as caught while the bus the rider surely reaches is tomorrow's; with `nextDay`, such a timetable option is dropped from tonight's list and the next service is planned.
- **Walking.** In a next-day result the walk-only option (leaving now) stays when it arrives before tomorrow's fastest bus trip would and is at most 5 km (`NIGHT_WALK_MAX_M`, about 70 min); within 2 km it is always listed, as before.

### Timetable reading fixed (`router-time.ts`)

- A trajeto that has a timetable but no trip on the day type (024B on Saturdays, 525 on Sundays) was treated as "interval unknown" and offered at any hour; it now does not run that day.
  A trajeto with no timetable at all keeps the 15 min unknown wait.
- The 24 h too much in 133 planned trips (031, 503) is now fixed when the data is built (`cleanTrips`, `scripts/network.ts`); the router corrects nothing (60 pairs at 5 clocks: the same lists without its correction).
- A trip of unknown duration (0 in the data: 13 departures of A69 and 958) is never used: no arrival could be true.
- After midnight, the late trips of the day before still count (711 leaves at 01:00 on the weekday table).
- A stop more than 150 m off the path (`src/data/offPath.ts`) is never a boarding or alighting point, except the line's first stop.
  The bus may really stop there, but no time shown for it could be true; the rider is sent to the next stop.
- On a holiday, every timetable time of a trip carries the notice and "~", also for a trip that leaves on a later day.
- `tomorrowFirst` looks up to a week ahead for the next day that has a trip, instead of only the next calendar day.
- A boarding after midnight reads the next day's timetable.

The 44 daytime pairs (Monday 08:00) are unchanged: 26 direct, 15 one transfer, 2 walk-only, 1 none; best walking 130 / 421 / 906 m; door-to-door 35 / 47 / 78 min.

### Result-type changes (`src/plan/types.ts`)

| Type | Change |
| --- | --- |
| `PlanQuery` | `live?: { buses: LiveBus[] }` (on-route buses: `vehicleId`, `trajetoId`, `distM`, `lineReported`); `nextDay?: boolean` |
| `PlanResult` | `nextService: { departAtMs, firstDepartureMs, tomorrow } \| null` |
| `WaitBasis` | adds `'onibus-na-rua'` |
| `RideLeg` | `afterTimetable: 'linha-informada' \| 'linha-provavel' \| null` |
| `Itinerary` | `provavel: boolean` |
| `Departures` | adds `{ kind: 'provavel'; items: { vehicleId, prefixo, approxS, catchable }[] }` |
| `LiveItinerary` | `basis` adds `'provavel'`; `startsLater?: { departureMs, leaveAtMs, tomorrow } \| null`; `tripS?: { lo, hi }` (seconds) |

`startsLater` and `tripS` are always set by `enrichWithLive`; they are optional only so the walk-only value the UI builds by hand still type-checks.

### What the UI must change (`src/ui/trip/`, UI engineer)

1. `planner.ts` → `planOnce`: pass `live: { buses }` and `nextDay: true` to `planTrips`, and drop the 05:00 replan.
   `buses` comes from `getEngine().views(now)`: `displayState === 'on-route'` with a `match`; `trajetoId: v.inferredTrajetoId ?? v.fix.trajetoId`; `distM: v.match.distM`; `lineReported: !isInferred(v)`.
   Set `tomorrow = result.nextService !== null` and keep `at` as now.
2. `optionsAt`, `liveOf`, `TripDetail`: always enrich with the real now (no `planned.at` for tomorrow), and use `live.tripS` for every duration (`loS`, `hiS`, the header's `durationText`) instead of `arriveAt - now`.
   The walk-only value built by hand sets `startsLater: null` and `tripS` from its 0.9 to 1.3 band.
3. `shared.tsx` → `arrivalOf`: with `live.startsLater`, show "Primeira saída amanhã às 05:12 · 44–84 min de viagem" (spoken: "a primeira saída é amanhã às 05:12; a viagem leva de 44 a 84 minutos"); drop "amanhã" when `tomorrow` is false.
   With `basis === 'provavel'`: the range with "~" and "linha provável".
4. `rowDeparture`, `firstCatchable`, `DepartureMark`: a `provavel` departure shows "~12 min · linha provável" (the compact `Planned`-like face, never `Eta`).
5. A ride with `afterTimetable` says "depois do último horário"; with `linha-provavel`, the option's row carries "linha provável".
6. With `result.nextService` and no option for tonight, the list's lead line: "Sem ônibus hoje para esse trajeto. A primeira opção amanhã sai às 05:12." (`firstDepartureMs`).

E2E scenarios for the UI engineer (they need `src/ui` wiring, so none are written here):

- `e2e/specs/trip-night.spec.ts`, "uma viagem depois do último horário mostra a saída de amanhã e a duração da viagem": clock fixed at Saturday 23:20, fake fleet empty, UFMT → Pantanal Shopping; the first option reads "Primeira saída amanhã às 05:50" and its duration has both ends under 180 min; no text matches `/\d{3}–\d{3} min/`.
- "um ônibus na rua depois da tabela com linha informada vira opção ao vivo": clock 23:20, fake fleet with one bus with a reported line on 720 upstream of Pedra 90; Pedra 90 → Centro lists a 720 option with an `Eta` and no "programado".
  The same bus without a reported line gives "linha provável" and no `Eta`.

### Evaluation at 23:20 (`node scripts/eval/plan.ts`, section `night`)

The recording `fixtures/live/2026-12-05-noite/upstream.ndjson` is replayed through the real engine up to 23:20 by the server clock (`updatedAt`); the competitor's feed, which carries the operator's line for every bus, is the truth for "this bus runs this line now".
45 pairs: the observed UFMT → Pantanal Shopping and the 44 daytime pairs.

- On the road at 23:20: the competitor places 54 buses on a line with a fix under 180 s old; our engine drew 24 of them on a trajeto (`on-route`), none with a reported line (the upstream reported no line all night, `docs/precisao-linha-nao-informada.md`); for 18 the competitor names the same line, for 2 another, for 4 none.
  The live count moved between 19 and 24 across runs on 2026-12-06 while the engine engineer was changing `src/engine`.
- Before (the app's path: no live buses, a replan at 05:00, the duration counted from now; same timetable reading): 37 of 45 pairs had nothing tonight; 30 of them showed tomorrow's first trip as a range between 365 and 509 min, 7 found nothing at 05:00.
- After: 35 pairs get a next-day answer, with 56 bus options; the longest trip range ends at 163 min (Pedra 90 → Terminal André Maggi, 720 + 055, a 19.5 km trip whose daytime estimate is 125 min).
  One pair gets a same-night option: Pedra 90 → Centro, 720 + 711, "linha provável", on bus 3043, which the competitor places on 720 at 67 % of its trip.
- UFMT → Pantanal Shopping: no same-night option, and none truly exists in the recording: at 23:20 the competitor's feed had no fresh bus on 103, 525, 503, 330 or 031 (its four options), nor on any line serving the pair directly.
  The competitor's "44 min · ônibus em ~10 min" did not rest on a bus on the road.
  Parada now says: 330 + 313, first departure tomorrow at 05:50, 66–77 min of travel; before: "420–428 min".
- Checked scenarios (all true): every same-night ride rests on a bus the competitor places on that line; with no bus on the road no same-night option appears (45 of 45 pairs); no inferred-line bus gives an `ao-vivo` departure; same-night options on inferred buses are marked `provavel`; every next-day option's `tripS.hi` is under 3 h.

| Par | Antes (23:20) | Depois |
| --- | --- | --- |
| ufmt → shopPantanal | amanhã, 420–428 min | 330 + 313: 66–77 min, primeira saída amanhã às 05:50 |
| centro → ufmt | amanhã, 380–389 min | 103: 19–31 min, amanhã às 05:29; C01: 29–57 min, amanhã às 05:56 |
| porto → vgFeb | sem serviço | 103 + 024: 40–44 min, amanhã às 05:18; a pé agora: 33–47 min |
| pedra90 → centro | 721 + 711 programado | 721 + 711: 69–105 min programado; 720 + 711: 68–105 min, hoje, linha provável |
| distrito → rodoviaria | amanhã, 487–495 min | 706 + 206: 89–100 min, amanhã às 05:20; 711 + 007: 102–111 min, amanhã às 05:49 |
| centro → despraiado | amanhã, 399–416 min | 308: 10–19 min, amanhã às 06:10; a pé agora: 49–71 min |
| termCpa3 → centro | 1 opção | 031 (linha noturna): 98–121 min, programado, hoje |

Query time is unchanged by day (p50 0.7 to 1.0 ms, p95 1.5 to 2.0 ms, machine shared); a night query with `nextDay` runs up to four more plans (04:00 to 13:00) plus one to re-anchor.

### Limits

- Same-night options exist only for buses the engine draws `on-route`: 24 of the 54 the competitor shows running at 23:20.
  Raising that is the engine's inference coverage (track #10), not the router.
- The wait on a bus past the timetable uses the router's pace from the bus's position; the engine's ETA at enrichment is the word the rider sees.
- A night trip whose second leg is also past the timetable relies on the guessed boarding hour of that leg, as by day.
- The 04:00 to 13:00 search for the next service misses a line whose first trip is later than 16:00.

### Places: pharmacies (`farmacia`)

`scripts/places.ts` now classifies `amenity=pharmacy`, `healthcare=pharmacy`, and any shop or minor health place (importance at most 50, never a hospital or UPA) named "Drogaria", "Farmácia", "Drogasil", "Pague Menos", "Droga Raia" or starting with "Farma" as `farmacia`.
`PLACES_FORMAT_VERSION` is 2 (kind index 18 appended); both files carry the new version, so a rider downloads each once again.
Rebuilt from the cached Overpass response of the same OSM base (2026-12-05T22:26:06Z), © OpenStreetMap contributors, ODbL 1.0: only the classification changed.

| Kind | Before | After |
| --- | --: | --: |
| `saude` | 301 | 183 |
| `farmacia` | – | 119 |
| `comercio` | 1 724 | 1 723 |
| others | unchanged | unchanged |

Bytes (gzip -9, node zlib): `places.json` 70 656 → 70 693 B (+37 B, +0.05 %); `places-ruas.json` 103 163 → 103 162 B.

Competitor categories ("Explorar a cidade") against our kinds, for the chips of §3.d in `docs/design/r4/LACUNAS-PONTOOS.md`:

| Chip | Kind code(s) | Places |
| --- | --- | --: |
| Saúde | `saude` | 183 |
| Farmácias | `farmacia` | 119 |
| Turismo / Cultura e lazer | `turismo` | 129 |
| Shoppings | `shopping` | 45 |
| Mercados | `mercado` | 158 |
| Terminais | `terminal` | 24 |
| Educação | `educacao` | 343 |
| Órgãos públicos | `governo` | 222 |
| Parques e praças | `parque`, `praca` | 45 + 199 |
| Bancos | `banco` | 75 |
| Hospedagem | `hotel` | 63 |
| Igrejas | `igreja` | 153 |
| Esporte | `esporte` | 125 |

"Pronto atendimento" needs no new kind: `saude` places at importance 72 are UPA and policlínicas.
For search, `src/plan/places-search.ts` (places engineer) should add `farmacia: ['farmacia', 'drogaria']` to `KIND_WORDS`, so typing "farmácia" lists them all.

## 2026-12-06: which options are listed

"Como chegar" listed too few ways to get there.
The owner then set the rule: show every way with the fewest buses, none with more, least walking first.

### Rule

- **Fewest buses only.** Direct lines are searched first; two buses only when no direct trip is left, and never three (`maxTransfers` is 1 in the app).
  A line with no departure in the next 3 h, or a trip slower than walking all the way, does not count as a way to get there.
- **No cap.** Options differ by line numbers, or by stops that change the walk: the same lines are a second option when it arrives at least 5 min earlier and walks at least 100 m more.
- **Least walking first, in steps of 100 m,** then the soonest arrival.
  The step is the shown metres rounded down to the hundred (300 to 399 m are equal), so 370 m arriving in 15 min come before 350 m arriving in 26.
  The row shows the real metres.
  Each line, or pair of lines, is searched twice: the cheapest ride, and the one that walks least (`LEAST_WALK_RELUCTANCE`: a metre spared is worth up to 17 s on the bus).
- **Slower than walking** is judged on the departures the rider will be shown, not on average waits (711 + 530 from Distrito to Tijucal averaged 35 min and took 162).
- **Walking only** is listed as before.

### Staying aboard where a line turns around

Line 311 stops closest to IFMT on its way back, a few stops after its end point downtown, so no single trajeto joins Av. Historiador Rubens de Mendonça to IFMT within 800 m.
The timetable shows that the same bus goes on: all 37 weekday arrivals of the "ida" meet a "volta" leaving the same stop in the same minute.
A direct ride may therefore continue into the other direction when at least 95 % of the day's arrivals do so within 1 min (`throughTrajetos`).
No source confirms that the rider may stay aboard, so the option row says "Passa do ponto final, não confirmado: confirme com o motorista" and the steps say "Continuação não confirmada".
This rests on the timetable only: the recordings do not show a 311 or 340 at that moment.
Two-bus trips and `stopsServing` do not use it.

### Measured

`node scripts/eval/plan-options.ts [--pairs] [--par=lat,lng:lat,lng]`: 60 pairs, Monday 2026-12-07 at 10:00, no bus on the road.

| | Before | Now |
| --- | --: | --: |
| Pairs with 0 / 1 / 2 / 3 / 4 / 5 options | 1 / 27 / 22 / 9 / 1 / 0 | 1 / 16 / 11 / 5 / 4 / 1 |
| Pairs with 6 or more | 0 | 22 |
| Options per pair, p50 / p95 / max | 2 / 3 / 4 | 3 / 60 / 137 |
| Pairs with a direct trip that also list a transfer | 18 of 30 | 0 of 30 |
| Planning time, p50 / p95 / max, desktop | 0.7 / 1.5 / – ms | 0.6 / 2.6 / 5.4 ms |
| Planning time, p50 / p95 / max, Chromium at 4× CPU | 2.8 / 5.4 / 62 ms | 2.4 / 11 / 35 ms |

Fewest buses: 1 on 30 pairs, 2 on 28; one pair is walk-only and one has no route.

Why options were missing before, by pairs listing fewer than five: the search kept one continuation per first trajeto and one second line per stop (51); the dominance filter (47); a first ride away from the destination (9); the "far slower" limit (3); the list's one option per first line and boarding stop (3).

What the rule costs, on the 30 pairs with a direct line:

- On 7, a hidden two-bus trip leaves at least 30 min sooner; on 8, one arrives at least 15 min sooner (median saving 19 min).
  The worst is Pedra 90 to Centro: the direct 720 arrives in 129 min, 721 + 711 in 72.
  The row shows when the direct bus leaves.
- 184 listed options arrive both 30 min and 75 % later than the first to arrive; 179 of them are on two-bus lists.
- 70 combinations are left out by the detour rule, almost all from Coxipó to CPA 4.

A trip that lists more lines asks for more live positions: `data.trip_warm` went from 75,168 to 78,858 B in 5 min (one line listed before, three now).

The list draws 10 rows and adds 10 when its end comes on screen; only drawn rows are recomputed each second, and only their first lines (at most 8) are asked live.
