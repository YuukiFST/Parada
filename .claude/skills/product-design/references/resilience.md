# Resilience

Load for Harden, for any change to loading or data flow, and whenever a view renders data that can be missing, late, long or wrong.

## Every reachable state is designed

Vercel teaching: design empty, sparse, dense and error states; no dead ends, every screen offers a next step or recovery; skeletons mirror the final content; a loading indicator waits ~150–300 ms before showing and stays ~300–500 ms once shown.
Source: `docs/vercel/web-interface-guidelines.md` → "Content & Accessibility" ("No dead ends", "Design empty/sparse/dense/error states", "Skeletons mirror final content"); the guidelines page https://vercel.com/design/guidelines → "Interactions" → "Minimum loading-state duration".

The states Parada can enter, from `src/core/types.ts` and `src/state/app.ts`:

| State              | Where it comes from                                    | What the rider must see                                                    |
| ------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------- |
| Network loading    | `network` signal empty                                 | "Carregando linhas…"                                                       |
| Feed connecting    | `FeedStatus` `connecting`                              | status chip "Conectando…"; lists say they are looking ("Buscando ônibus…") |
| Live               | `live`                                                 | arrivals with confidence                                                   |
| Feed late          | newest fix older than 150 s (`FEED_STALE_SEC`)         | chip "Atrasado"; predictions marked as from an old position                |
| Reconnecting       | `reconnecting`                                         | chip "Reconectando…"; last data kept and visibly aged                      |
| Offline            | `offline` or `navigator.onLine` false (`offlineNow()`) | "Sem conexão"; planned times and the network still work                    |
| Paused             | `paused` (tab hidden)                                  | chip "Em pausa"                                                            |
| Nothing to show    | `liveIdle` (no favourite line, nothing open)           | chip "Nenhuma linha no mapa"; Início says how to put buses on the map      |
| Data saver         | `saverOn` (toggle or the browser's Save-Data)          | notice "Economia de dados ligada…": positions every 1 min, ages stay real  |
| No bus approaching | arrivals empty                                         | say so, then show planned times                                            |
| No service         | arrivals and planned both empty                        | say so, and offer a next step (another stop, the line)                     |
| Schedules loading  | `schedules` null                                       | "Carregando horários…"                                                     |
| Unknown object     | stop, line or bus id not in the network                | "não encontrado" plus how to find it (search)                              |

A change that adds a data dependency adds rows to this table; list them in the PR.

## Live data ages: show it

Vercel teaching: redundant status cues, not colour alone; announce async updates politely.
Source: `docs/vercel/web-interface-guidelines.md` → "Content & Accessibility" and "Feedback".

In Parada every live value carries its age or trust level visibly:

- A position older than 90 s lowers the prediction to "baixa" with the reason "posição antiga" (`OLD_FIX_SEC`, `predictionTrust`, `src/state/vehicles.ts`).
- A vehicle older than 180 s is `stale`: drawn where it was, at 45 % opacity on the map, no longer moved (`DisplayState`, `src/core/types.ts`; `docs/DESIGN.md` → "Bus marker").
- The status chip names the feed state in words, not only with the dot colour.
- Screen readers hear state changes (feed lost, bus no longer followed) through a polite live region, not every ETA tick: a region that re-announces a list every second is noise.

## Long, short and missing content

Vercel teaching: layouts survive short, average and very long content; flex children need `min-width: 0` to truncate; never render broken UI for an empty string or array.
Source: `docs/vercel/web-interface-guidelines.md` → "Content Handling" and "Content & Accessibility".

Parada's real extremes, to test with:

- Stop names: 38 of 3 022 run past 60 characters, the longest 87 ("Av. Historiador Rubens de Mendonca Centro Político Administrativo · Praça das Bandeiras", `public/data/network.json` on 2026-12-05), and 102 stops whose only name is "Ponto <id>" (`StopView.tsx`, `isBareName`).
- Line names with "/" and long destinations; duplicated line numbers told apart by direction (409, 706, A07; `LineRow` in `src/ui/common.tsx`).
- Line plates: numbers like `R01`, `A16`, `501.` (sic, from upstream; `docs/fontes.md`).
- Fleet: 450 buses (`?fake=1&frota=450` in development), and also zero.
- `route.long` arrives with broken accents in the vehicle feed; the network file is clean, so join on ids and show the network's names (`docs/fontes.md` → section 1).

## Slow phones and slow networks

Vercel teaching: profile with CPU and network throttling; keep expensive work off the main thread; virtualize lists over 50 items; batch layout reads and writes.
Source: `docs/vercel/web-interface-guidelines.md` → "Performance".

In Parada the throttling is already the measurement: CPU 4× slower, 1.6 Mbit/s profile, 450 buses (`.perf/README.md`).
A UI change is resilient when `pnpm perf --check` passes; an argument that it "should be fast" is not evidence.

## Outdoors

Not covered by Vercel's sources (see `coverage-gaps.md` → `gap/sunlight`).
Parada's current answers: both themes follow the system, large tabular ETA numerals (26 px), contrast measured per pair (`docs/DESIGN.md`).
