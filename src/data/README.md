# src/data — loads the static network from `public/data/` and implements `LoadNetwork`. Owner: data engineer.

- `loadNetwork()` fetches `data/network.json` relative to `import.meta.env.BASE_URL` and returns
  the contract `Network`, plus `feed` (publisher, version, validity, bbox) and `tripsByTrajeto`.
  Concurrent callers share one promise; a failed load is forgotten so the next call retries.
- `loadSchedules()` lazily fetches `data/schedules.json`: per trajeto and day type (`util`,
  `sabado`, `domingo`) the sorted first-stop departures (`depSecs`, seconds after local midnight)
  and trip durations in minutes. `dayTypeOf(date)` maps a date by weekday (no holidays).
- Id mapping (relied on by realtime): `Line.id` = API route id, `Line.numero` = `short`,
  `Line.nome` = `long` (verbatim, often ALL CAPS), `Trajeto.id` = `String(patternId)`,
  `sentido` = dir 0 → `ida`, 1 → `volta`, `unico` when the route has a single direction.
- `TrajetoStop.distM`: each stop's local minima of distance to the shape are candidates and a small
  dynamic programme picks the non-decreasing sequence with the least total offset, so loops and
  out-and-back shapes are handled. Decoding all 137 routes takes about 17 ms on a desktop.
- The wire format is documented at the top of `scripts/network.ts`; `codec.ts` is its decoder.
