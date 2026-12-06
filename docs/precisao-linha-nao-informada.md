# Buses whose line the feed does not report (line 604, 2026-12-05 night)

On Saturday 2026-12-05 at about 23:10 (Cuiabá), pontoos.com.br showed "1 ônibus ao vivo" on line 604 while Parada showed "nenhum ônibus em operação".
This document records why, how big the gap is, and the fix.
Times are Cuiabá local (UTC−4) and come from server clocks (upstream `updatedAt`, competitor `geradoEm`), because the local clock that wrote `fetchedAt` runs about 2 min slow.

## Verdict

- **"We hide a bus that is running": confirmed.** Bus 4114 ran 604 (Liceu Cuiabano → Hosp. Adauto Botelho, our `volta`, trajeto 80) during the whole recording, and our engine never attributed it to any line.
- **"The competitor shows a bus that is not running": rejected for 604 tonight, true elsewhere.** For 4114 the competitor was right. Across its feed, though, 27 of 69 buses had a last fix older than 180 s (up to 10 min), and 15 of those did not move at all (parked or at the end of a trip, `percentTrajeto` 100).
- **Cause: (b), the competitor reads another source that carries the line.** Our upstream reported no line for any bus all night, and our proxy loses nothing (a is ruled out). The competitor neither infers (c) nor invents (d): its feed carries a per-vehicle trip assignment from the operator's AVL system.

## Recording

All files are in `fixtures/live/2026-12-05-noite/`, recorded every 16 s from 23:12:36 to 23:27:50.

| File | What | Snapshots |
| --- | --- | --- |
| `upstream.ndjson` | `https://mapamtu.hopto.org/api/vehicles`, raw, same envelope as `fixtures/live/vehicles-2026-12-05.ndjson` | 56 |
| `proxy.ndjson` | `http://localhost:5180/api/vehicles` (legacy full payload), same instants | 56 |
| `competitor.ndjson` | `https://api.pontoos.com.br/api/veiculos?subs=*:*:*`, with the `X-Ponto-Fonte` header in `fonte` | 53 |
| `subset-604-bbox.json` | our proxy asked the way the client asks for line 604 (`linhas=40760&bbox=…&amostra=8`) at 23:15 | 1 |
| `record.sh`, `record-competitor.sh` | the recording loops (no personal data sent) | |
| `compare.ts` | replays `upstream.ndjson` through the real engine and compares each bus's line with the competitor's (`--seed`, `--prior=N`, `--margin=N`) | |
| `moving.mjs` | per competitor bus: fix age, path length, progress; `moving.mjs 4114` prints one bus in both feeds | |

Run from the repo root: `node fixtures/live/2026-12-05-noite/compare.ts --seed --prior=14`.

## Evidence

### Line 604 is in service at that hour (our own data)

`public/data/schedules.json`, line 604 (`40760`), Saturday:

- ida (trajeto 81, "Saída Jd. Gramado"): last departure 81 720 s = 22:42, 32 min, so on the road until about 23:14.
- volta (trajeto 80, "Liceu Cuiabano"): last departure 83 640 s = 23:14, 27 min, so on the road until about 23:41.

The upstream's own `/api/routes/40760/schedule?date=2026-12-05` gives the same two trips.
A 604 bus on the road between 23:05 and 23:41 is expected.
The competitor saying "IDA" at 23:10 fits the 22:42 ida trip, which ends at Liceu Cuiabano at 23:14, where the recording finds 4114 turning round.

### Bus 4114 was running, fresh, on 604's trajeto

`node fixtures/live/2026-12-05-noite/moving.mjs 4114`:

- Competitor: `604 volta`, `percentTrajeto` rising 4 % → 59 % from 23:14 to 23:27:50, speed 0–42 km/h, fix age 34–55 s throughout.
- Upstream: the same positions at the same fix times, `routeId`, `tripId`, `patternId` all null.
- Progress fits the timetable: at 23:27:50 the 23:14 trip is 51 % through its 27 min, and the competitor says 59 %.
- Distance to our 604 volta shape: 0–13 m at every fix (ida shape: 15–617 m), measured with our `public/data/network.json`.

It was neither parked nor stale: the hypothesis that the competitor shows a ghost is rejected for this bus.

### Our proxy loses nothing (rules out a)

Over the 56 paired snapshots (`upstream.ndjson` ↔ `proxy.ndjson`, same `updatedAt` every time): the same vehicle ids and the same 13 892 rows.
Upstream rows with `routeId`: 0; with `tripId`: 0; with `patternId`: 0; proxy rows with `r`: 0.
The upstream itself reported no line for any bus all night.

### The lead's `?linhas=604` probe was incomplete

`?linhas=40760` alone returns only buses whose feed line is 604, so it was empty.
The client also sends a `bbox` around the line's shapes (`subsetOf` in `src/state/interest.ts`, `BOX_MARGIN_M` 1 000 m), and unlabelled buses inside it come along.
`subset-604-bbox.json`: 14 buses, all unlabelled, 1 025 bytes, and 4114 is among them.
So the client did receive 4114; the miss is in the engine.

### Why our engine did not attribute 4114

The engine infers a line for an unlabelled bus only when one candidate trajeto leads every other by `INFER_ACCEPT_MARGIN` = 12, on 2 consecutive fixes, after 600 m of travel (`src/engine/params.ts`).
4114's path runs through downtown Cuiabá, where 16 to 53 lines' trajetos lie within 40 m of each fix (only 4–5 lines on the 23:17–23:18 stretch, back to 23–29 after).
Every one of them fits the movement equally, so no candidate reaches the margin.
The only thing that separates them is the line memory prior (`INFER_LINE_PRIOR` = 8, "the line this bus last had in the feed"), and 8 is below the margin of 12, so even a correct memory cannot decide alone in a shared corridor.
Worse, a rider opening 604 at night has no memory for 4114: the client only learns a bus's line from fixes it received labelled (its own lines plus the `amostra` probes), and tonight no bus was labelled at all.

Replays of the night (`compare.ts`):

| Mode | 4114 attributed to 604 | 
| --- | --- |
| today's engine, no memory | never, in 14 min |
| memory learned from the daytime fixtures (`--seed`) | from 23:19:17 (5 min after departure) |
| memory + prior 14 (`--seed --prior=14`) | from 23:15:18 (1.5 min after departure, 9 % of the trip) |

### Where the competitor's line comes from (b)

Read from its bundle (`https://pontoos.com.br/assets/index-51f1c8de.js`) and by calling its endpoints; no Chrome is installed on this machine, so `agent-browser` could not run (`Auto-launch failed: Chrome not found`), and installing one was not attempted.

- Vehicles: `GET https://api.pontoos.com.br/api/veiculos?subs=<line>:<trajeto>:<vehicle>` (wildcards `*`), polled every 10 s; `Cache-Control: public, max-age=5`. Fallback `GET /api/veiculos-reserva?subs=…` on pontoos.com.br, header `X-Ponto-Fonte: reserva-cittati`, polled every 15 s (it returned `"data":[]` tonight).
- Status: `GET /api/situacao` → `{"andando":64,"esperados":57,"fonte":"coletor",…}`.
- Static: `/data/rede.json`, `/data/horarios.json`.
- Each vehicle is a record in the old M2M "Sinóptico" shape (`docs/upstream.md`), tagged `"_gtfs": true`, with a `sinotico` block: `numeroLinha`, `idLinha`, `idTrajeto`, `sentidoTrajeto`, `percentTrajeto`, `estadoViagem`, `ultimoPonto`, `previsoesPontosParada`, `partidaProgramada`.
- It returns only buses with an active trip (67 at 23:14, every one with `numeroLinha`), against 263 in our upstream (194 fresher than 180 s), which include buses with no service.
- Fleet numbers join: `prefixoVeiculo` = our `label` for 62 of 67, positions identical (p50 0 m).

So the competitor runs its own collector on an AVL/GTFS-RT feed that keeps the trip assignment when the mapamtu API does not.
Its own text names "sistema oficial da MTU, operado pela Cittati" (`docs/fontes.md`).
Where exactly its collector reads from is not visible from the client.

## Size of the problem

### Share of fresh buses with no reported line, by hour

From `fixtures/live/*.ndjson` and `upstream.ndjson`, fresh = fix younger than 180 s:

| Hour (local) | File | Snapshots | Fresh buses per snapshot | No line |
| --- | --- | --- | --- | --- |
| 12h | `vehicles-2026-12-05.ndjson` | 170 | 269 | 50.0 % |
| 14h | `vehicles-2026-12-05-b.ndjson` | 59 | 239 | 55.6 % |
| 15h | `vehicles-2026-12-05-b.ndjson` | 54 | 236 | 54.8 % |
| 23h | `2026-12-05-noite/upstream.ndjson` | 56 | 194 | 100 % |

By day about half the fleet has no line, but many of those are buses out of service; by night nothing at all is labelled.
There is no recording between 16h and 23h, so when the upstream stops labelling is unknown.

### Our attribution against the competitor's, night of 2026-12-05

Reference: each competitor bus with a fix younger than 180 s, per joined snapshot (54 snapshots, 2 740 bus-snapshots, 63 buses, 55 lines).
The competitor's line is taken as truth; it is the operator's own trip assignment, checked independently only for 4114.

| | today | `--seed` | `--seed --prior=14` |
| --- | --- | --- | --- |
| our line = competitor's | 23.2 % | 29.7 % | 50.4 % |
| … and same direction | 22.2 % | 28.7 % | 48.9 % |
| our line ≠ competitor's (wrong line) | 4.3 % | 2.3 % | 2.5 % |
| no line | 72.4 % | 68.0 % | 47.1 % |
| line-snapshots where our line view counts 0 although a bus runs it | 70.6 % | 64.3 % | 47.8 % |
| lines at 0 for the whole 14 min | 32 of 55 | 30 | 23 |

The remaining "no line" in the last column is mostly the cold start (600 m of travel on 2 fixes) and buses that sit in a shared corridor without a memory.
Wrong-line examples (all modes): 1124 (205 → ours 203), 162 (022B → ours 021), 1200 (A22C → ours 410).

### How good a last-known line is

181 buses had a line in the daytime fixtures; only 2 of them changed line during the day.
Of the 65 buses the competitor had on a line at 23:27, 54 were seen labelled by day, and 49 of those (91 %) ran the same line at night; one more (4016) ran 525B after 525 by day.

## Fix

Rule kept: we show only what can be proven, labelled with its confidence.
A bus the engine attributes without a reported line stays "linha provável" with "~", its trust never above "aproximada", and it never looks like a plain live `Eta` (`src/ui/common.tsx`, `predictionTrust` in `src/state/vehicles.ts`).
A remembered line is a prior for the engine, never a label by itself: a bus is counted only after the engine accepts the trajeto from its movement (2 fixes, 600 m, within 60 m of the shape).

### Options for getting a line hint to the client

| Option | What | Bytes | Verdict |
| --- | --- | --- | --- |
| A. Engine tuning only | raise the prior | 0 | Helps only buses the client already saw labelled; tonight that is none. Not enough alone. |
| **B. Server last-known-line table** | the proxy keeps `vehicleId → [routeId, patternId, age]` from every labelled fix; new `GET /api/memoria` served from it; the client fetches it once per session (and again after 1 h) and merges it with `importMemory` | 170 entries: 5.0 KB raw, **1.2 KB gzip, 0.9 KB brotli, once**; 0 B per poll | **Recommended.** |
| C. Remembered line in every row | the proxy adds `[routeId, patternId]` to each unlabelled compact row; `linhas=` also matches remembered lines | +13 B raw per row (67 → 80); 604 at night: about +180 B per poll; `todos=1`: about +3.4 KB per poll | Works, but costs on every poll what B costs once. |
| D. Inference in the Pages Function | run the engine server side | network (hundreds of KB) and per-bus history in a stateless isolate, CPU per request | Rejected: heavy, and Workers keep no state between isolates. |
| E. Corridor instead of rectangle | client asks by a buffer along the trajeto | fewer bytes than today's box | Orthogonal: shrinks the subset, attributes nothing. Worth doing later for `data.*`. |
| F. The operator's feed | ask MTU or Cittati for the GTFS-RT URL (`docs/fontes.md` §2) | n/a | The real fix: the line would be reported, not guessed. Pursue in parallel; do not read the competitor's private API. |

Today's rectangle already brings the candidates: for 604 at night, 14 unlabelled buses, 1 025 B per poll (`subset-604-bbox.json`), so no change is needed to `?linhas=`/`bbox` for B.

### Recommended: B plus an engine prior plus honest counting

1. **Proxy memory** (`src/realtime/proxy.ts`, `functions/api/vehicles.ts`, `src/realtime/devProxy.ts`, new `functions/api/memoria.ts`):
   on each upstream refresh, record `id → [routeId, patternId, at]` for every fix with a `routeId`, kept in the Workers Cache next to the vehicles copy (written only when an entry changes; dropped after 18 h, so a line remembered from the morning still helps at night but not the next day).
   `GET /api/memoria` returns `{ t, m: { id: [routeId, patternId, dt] } }`, `Cache-Control: public, max-age=300`, never cached by the service worker beyond that.
   Workers Cache is per data centre: a cold data centre serves an empty table until it sees labelled fixes, which degrades to today's behaviour.
2. **Client** (`src/realtime/feed.ts` or `src/state/`): fetch `/api/memoria` once when the first line, stop or bus view opens in a session, skip it under "Economia de dados" (the engine then works as today), and pass it to `engine.importModel` / `importMemory` (`src/engine/infer.ts`), which already merges newer entries.
3. **Engine** (`src/engine/params.ts`, `src/engine/infer.ts` `priorOf`): a remembered line younger than 12 h gets a prior of 14 (above `INFER_ACCEPT_MARGIN` 12), so in a shared corridor the remembered line wins once the bus has moved 600 m along it on 2 fixes; older memories keep half.
   Acceptance rules do not change: a bus that is not moving, is off every trajeto of its remembered line, or moves against both directions is not attributed.
   Measured tonight: correct line 23.2 % → 50.4 %, wrong line 4.3 % → 2.5 %, lines wrongly at zero 70.6 % → 47.8 %, and 4114 attributed 1.5 min after departure.
   Its effect on daytime inference accuracy (`scripts/eval/replay.ts`, "lost" and "cold" modes) was not measured and must not regress before this ships.
4. **Line view** (`src/ui/views/LineView.tsx` `liveText`, and the same counter on Início if it shows one):
   count reported and probable buses separately.
   - only probable: "1 ônibus provável" / "3 ônibus prováveis";
   - both: "2 em operação · 1 provável";
   - none, while the timetable has a trip on the road now: "nenhum ônibus localizado" followed by the trip as `Planned` with "programado" (never "em operação");
   - none and no trip now: "nenhum ônibus em operação" (unchanged).
   Probable buses are drawn as today (`src/map/layers.ts`, probable styling) and listed with "linha provável".
   Their arrivals keep the existing cap: "~", "linha provável", trust at most "aproximada".
5. **Stale buses stay out of counts**: a bus silent for 180 s is drawn where it was and is not counted as "em operação" or "provável", which is exactly where the competitor overstates (15 of its 69 buses tonight).

Priority conflict, to state in the PR: B adds one request of about 1 KB per session (mobile data, priority 3) to recover buses that run but are hidden (precision, priority 1); precision wins.

## Guards

- **Replay metric** (engine engineer, `scripts/eval/`): a night replay over `fixtures/live/2026-12-05-noite/upstream.ndjson` with the competitor's line as reference (the logic of `compare.ts`, memory seeded from the daytime fixtures as `/api/memoria` would), ratcheted in `.perf/baselines.json` as `engine.infer_night_same_line_pct` (higher is better, today 23.2, target ≥ 45) and `engine.infer_night_wrong_line_pct` (lower is better, ceiling 4.3, target ≤ 3).
  The existing replay's inference accuracy on the daytime fixtures must not drop.
- **e2e** (`e2e/specs/`, simulated fleet `?fake=1`): regression "a bus with no reported line that moves along 604 in a shared corridor is counted as provável": the line view reads "1 ônibus provável", the bus row carries "linha provável", a stop ahead shows its arrival with "~"; and the counterpart "a parked bus whose remembered line is 604 is not counted": the view reads "nenhum ônibus em operação".
- **Data ratchets**: `data.line.*` unchanged per poll; the session's first line view gains one request of about 1 KB, to be accepted in `data.cold_*` / `data.line.requests` with the reason above.

### Files that change

| Owner | Files |
| --- | --- |
| Realtime | `src/realtime/proxy.ts`, `src/realtime/devProxy.ts`, `functions/api/vehicles.ts`, new `functions/api/memoria.ts`, `src/realtime/feed.ts` |
| Engine | `src/engine/params.ts`, `src/engine/infer.ts`, `scripts/eval/` (night replay) |
| UI | `src/state/vehicles.ts` (probable counts), `src/ui/views/LineView.tsx`, `e2e/specs/`, `.perf/baselines.json` |

## What could not be determined

- **The competitor's upstream.** Its collector is server side; the client shows only `api.pontoos.com.br` and a `reserva-cittati` fallback, which was empty tonight. Which Cittati endpoint it reads, and whether it is public, is unknown.
- **Why mapamtu stops labelling.** 0 of 13 892 rows tonight had `routeId`, `tripId` or `patternId`, against about half by day. No recording exists between 16h and 23h, so the hour it stops, and whether it happens every night, is unknown. A recording across an evening would settle it.
- **The competitor's accuracy in general.** Its line was verified for 4114 only (timetable, movement, shape fit). For the other buses it is used as reference, not proven. No daytime comparison was made.
- **What the competitor's interface hides.** Its API returned buses with fixes up to 10 min old; whether its interface filters them was not checked, because the browser could not run (no Chrome installed; installing one is a new dependency and was not attempted).
- **Daytime effect of the higher prior** (see step 3): not measured.
