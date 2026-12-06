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
4. Forward pass: for every stop within walking reach of the origin and every trajeto serving it, the router scans forward and keeps, per first trajeto and per number of transfers, the cheapest way to finish.
   Parent pointers left by the rounds rebuild the rest of the chain.
5. Every candidate is rebuilt leg by leg with real times: the walk, the wait at the hour the rider actually reaches the stop, the ride, the transfer.
6. Pruning and ranking (below) cut the list to at most five itineraries.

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

1. Dropped outright: walking at least as much as walking straight to the destination; a bus trip slower than the walk-only trip; a ride back to its own stop; a transfer to the same line; a last ride that ends no closer to the destination than it starts.
2. One itinerary per sequence of lines: alternatives that only board one stop earlier or later collapse into the cheapest.
3. Dominance: A removes B when A has no more transfers and is no slower and walks no more; when A is at most 3 min slower but walks at least 150 m less; or when B has more transfers and saves less than 5 min without walking clearly less.
4. Options more than 50 % and more than 15 min slower than the fastest are dropped.
5. The best direct option and the walk-only option (when the destination is within `maxWalkM`) are always kept.
6. Order by ranking cost (time plus extra walking weight plus transfer penalty), at most `limit` (5).

### Live enrichment

`enrichWithLive` reads the engine's arrivals at each boarding stop and keeps only buses on the leg's trajeto and line id.
If any is there, the ride's departures are `ao-vivo` (each with the engine's confidence and whether the rider reaches the stop first); otherwise they are `programado` from the timetable, otherwise `sem-dados`.
The two kinds are never mixed in one list.
The arrival range adds: walking times 0.9 to 1.3; for live buses the ETA plus or minus 40 s + 33 % (fitted to the engine's ratcheted p90 ETA errors, widened 1.5 times for `media` and 2 times for `baixa`); for planned buses plus or minus 12 min (`PLANNED_*_S`); ride time times 0.6 to 1.2 (`RIDE_FACTOR_*`, measured below).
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

- The ranking cost depends on estimated waits, not on the next real bus: the order can change once `enrichWithLive` shows the actual next departures.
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
- `suspectTrajeto`: say that the line's stop data may be off ("pontos desta linha podem estar fora do lugar").
- `passesTerminal`: say that the bus passes the terminal and may stop there for a while.
- When `noRoute` is set, say why in words (no stop near the origin, near the destination, no connection, no bus at this hour) and offer to raise the walking limit or allow another transfer.
- The arrival range (`arriveAt`) is a range: show both ends when it rests on the timetable.
