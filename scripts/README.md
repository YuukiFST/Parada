# scripts — build-time network builder that writes `public/data/`. Owner: data engineer.

`pnpm network` runs `scripts/network.ts` with plain Node (native type stripping, Node ≥ 23.6).

- Source: the MTU map API `https://mapamtu.hopto.org/api` (no CORS, so it is only reachable here,
  never from the browser). Calls: `/status`, `/config`, `/routes`, `/routes/{id}`,
  `/routes/{id}/schedule?date=YYYY-MM-DD` × 3 day types: about 550 requests.
- Politeness: ≤ 2 requests/s, 20 s timeout, 4 retries with exponential backoff.
- Raw cache: `.cache/network/<feed loadedAt>/` (git-ignored). A new upstream feed gets a new
  directory, so the cache never serves stale data across feeds. `pnpm network --refresh` ignores it.
- Fails loudly (exit 1) and leaves the previous `public/data/*` intact when: fewer than 100 routes,
  a pattern without stops or shape, a duplicated pattern id, more than 2 % zero-length shapes, a
  route left without patterns, a schedule for the wrong date, or anything `guard.ts` finds in the
  result (a departure past 28:00, a trip over 180 min or 50 km/h, an id that changed line). Files are written via rename.
- Zero-length shapes (two identical points; today only A69 pattern 139) are skipped and reported.
- Shapes are simplified with Douglas–Peucker at 1 m (below the 1e-5° ≈ 1.1 m quantisation).

The collector Worker has its own scripts in `scripts/coletor/` (`coletor/README.md`).

Schedules: the API serves any date in the feed's validity (`?date=`). The builder samples the next
Wednesday (`util`), Saturday and Sunday from the build date. Weekday variations
(e.g. Friday-only trips) are not modelled, and on holidays the API still sends the weekday table; rebuild when the feed changes (`/api/status` `loadedAt`).

Stop names: `parseStopName` cleans the four upstream forms (Google-style geocoded addresses,
Nominatim-style addresses, operator-typed ALL CAPS streets/landmarks, and bare numeric ids) and
repairs mojibake and a broken `r` → `R.` substitution in the source. See `network.test.ts` for the
real-name cases.
