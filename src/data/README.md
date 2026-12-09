# src/data — loads the static network from `public/data/` and implements `LoadNetwork`. Owner: data engineer.

- `loadNetwork()` fetches `data/network.json` relative to `import.meta.env.BASE_URL` and returns
  the contract `Network`, plus `feed` (publisher, version, validity, bbox) and `tripsByTrajeto`.
  Concurrent callers share one promise; a failed load is forgotten so the next call retries.
- `loadSchedules()` lazily fetches `data/schedules.json`: per trajeto and day type (`util`,
  `sabado`, `domingo`) the sorted first-stop departures (`depSecs`, seconds after local midnight)
  and trip durations in minutes. `dayTypeOf(date)` maps a date by weekday.
  A duration of 0 means unknown. `holidays.ts` names the holidays, for which no timetable exists;
  `offPath.ts` lists the stops registered away from their path, which get no estimated time.
- Id mapping (relied on by realtime): `Line.id` = API route id, `Line.numero` = `short`,
  `Line.nome` = `long` (verbatim, often ALL CAPS), `Trajeto.id` = our own id, kept
  from build to build (upstream numbers its patterns again at every GTFS load),
  `sentido` = dir 0 → `ida`, 1 → `volta`, `unico` when the route has a single direction.
  `Trajeto.headsign` = where the trajeto ends; where the MTU letreiro names the origin instead
  ("Saída Jd. Gramado"), `letreiroByTrajeto` keeps the letreiro, the feed's key for the trajeto.
- `TrajetoStop.distM`: each stop's local minima of distance to the shape are candidates and a small
  dynamic programme picks the non-decreasing sequence with the least total offset, so loops and
  out-and-back shapes are handled. Decoding all 137 routes takes about 17 ms on a desktop.
- The wire format is documented at the top of `scripts/network.ts`; `codec.ts` is its decoder.
