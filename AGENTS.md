# Parada

Live bus tracker PWA for Cuiabá and Várzea Grande: the fleet on a map, arrival predictions at stops, timetables when no bus is live.
Riders use it on phones, outdoors, often on slow mobile data; every interface string is pt-BR.
Stack: Vite 8, TypeScript strict, Preact 11 with `@preact/signals`, MapLibre GL 6, plain CSS tokens (`src/ui/styles/tokens.css`), pnpm.
Facts and limits of the data: `docs/limitacoes.md` and `docs/fontes.md`.

## Priorities, in order

1. Precision of positions and arrival times.
2. Runtime performance on low-end phones.
3. Mobile-data economy: riders pay per megabyte.
4. UI quality.

When two conflict, the higher one wins; say so in the PR.

Data rules (design and numbers in `docs/dados-moveis.md`, ratcheted as `data.*` in `.perf/baselines.json`):

- The map shows only what the screen is about: favourite lines on Início, the open line, stop or bus; never the whole fleet on open.
- The client asks `/api/vehicles` for that subset (`linhas`, `bbox`, `ids`) and makes no live request at all when there is nothing to show, while hidden or offline.
- Static data is versioned by content and downloaded once per version; timetables only when a view needs them.
- "Economia de dados" (or the browser's Save-Data) slows polling to 1 min and skips the web fonts, and the UI says so.

## Gates

| When                                              | Run                                                                                 |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Every change                                      | `pnpm check` (typecheck, lint, format, unit tests in parallel)                      |
| UI behaviour, routing, offline, favourites        | `pnpm e2e`                                                                          |
| Dependencies, build, map, state, engine, CSS size | `pnpm perf --check` (about 8 min; `.perf/README.md`)                                |
| Anything under `.agents/skills/`                  | `pnpm skills:sync`, then `pnpm skills:check`                                        |
| See it running                                    | `node abrir.mjs` (dev server on port 5180; `?fake=1&frota=450` for simulated fleet) |

## Tests

Owner's rule: no TDD and no new unit tests.
Write only these kinds of test:

- **Regression tests**: one test per bug fixed or behaviour that must not change, written after the fix, named for what it guards (for example "a bus labelled volta that advances along ida is drawn as ida").
- **Automated checks on real behaviour**: the replay evaluations in `scripts/eval/` and the ratchets in `.perf/` (precision, performance, bytes, mobile data).
- **End-to-end tests** in `e2e/`, driving the app as a rider does.

Write the code first, then the regression or e2e test that proves it; never a test per function, per module or per branch, and no test-first workflow.
A change with nothing a rider or a ratchet could notice needs no new test.
Unit tests that already exist stay until the owner asks to remove them; do not add to them, and when one breaks because behaviour changed on purpose, replace it with a regression or e2e test instead of patching it.

## Ownership

Each directory's `README.md` names its owner in its first line; read it before editing there.
Several engineers work in parallel: stay inside the paths your task names.

- UI engineer: `src/ui`, `src/map`, `src/state`, `e2e`, `.perf`, `docs/DESIGN.md`, `docs/design/`.
- Engine engineer: `src/engine`, `scripts/eval`, `fixtures/live`.
- Data: `src/data`, `scripts/network.ts`; realtime: `src/realtime`, `functions/`.
- `src/core` (shared contracts): read-only for everyone but the lead.

## Precision invariants: never regress

- Live predictions, timetable times and engine-inferred lines never look alike: live through `Eta`, timetable through `Planned` with "programado", inferred with "linha provável" and "~" (`src/ui/common.tsx`).
- A live prediction past 2 min, or "incerta", shows its measured range ("6 a 9 min"), never one number; `pnpm eval:faixas --check` keeps 75 to 85 % of recorded arrivals inside it.
- An inferred line never shows more than "aproximada"; a position older than 90 s drops trust to "baixa" with "posição antiga" (`predictionTrust`, `src/state/vehicles.ts`).
- Buses off their trajeto (more than 60 m) or without a line never enter arrivals; a bus silent for 180 s is drawn where it was and no longer moved (`DisplayState`, `src/core/types.ts`).
- Timetable times after a line's first stop are estimates by distance; never label them official.
- The live feed is polled no faster than its source updates (about every 16 s, measured in `docs/dados-moveis.md`): `src/realtime/feed.ts` learns that period and fetches just after each update (15 s until learned, 1 min with "Economia de dados"), and the service worker never caches it.
- "Como chegar" (`src/plan`, `src/ui/trip`): a trip duration is always a range ("32–45 min") or "~", never a bare number; a departure is `Eta` only from a bus whose line was reported (never inferred) and `Planned` otherwise, never offline `Eta`.
- A walk the routing server did not trace says "caminho estimado" and is dotted on the map; a connection resting on the timetable says "Conexão estimada"; a bus option slower than walking is never offered.
- Engine accuracy (`position_p50_m`, `position_p90_m`, `eta_*_p90_s`) and bundle bytes are ratcheted in `.perf/baselines.json`; a regression fails `pnpm perf --check`.

## UI and UX work

Prefer retrieval-led reasoning over memory: read the file the table names before the first change, after looking at the code you will touch.
Every UI task also goes through `.agents/skills/product-design/SKILL.md`, which routes inside these files.
In the table, `…` stands for `.agents/skills/product-design`.

| Task                                                                      | Read first                                                                             |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Any change a rider can see, read or do                                    | `.agents/skills/product-design/SKILL.md`                                               |
| Colours, type, spacing, radii, motion, layout values                      | `docs/DESIGN.md` (UI engineer's spec; read, never edit unless you are the UI engineer) |
| Flow, default or state decision                                           | `.agents/skills/product-design/references/product-judgment.md`                         |
| Visual change or review                                                   | `…/references/interface-quality.md`, values in `…/references/geist-foundations.md`     |
| Map, sheet, line, stop, vehicle, search, favourites, status chip, offline | `…/references/surfaces.md`                                                             |
| pt-BR copy, accessible names, product terms                               | `…/references/copy.md`, `…/references/glossary.md`                                     |
| Loading, empty, offline, stale, long names, slow phones                   | `…/references/resilience.md`                                                           |
| Rows, live versus planned, toggles, sheet gestures                        | `…/references/patterns.md`                                                             |
| Reviewing a diff                                                          | `…/references/rules.md`, then `.agents/skills/web-design-guidelines/`                  |
| A Vercel rule that fights a Parada constraint                             | `…/references/conflicts.md`                                                            |
| Something no file covers (maps, confidence, sunlight)                     | `…/references/coverage-gaps.md`: say it is uncovered                                   |
| Component API, Preact rendering, view transitions                         | the vendored skill's `PARADA-ADAPTER.md` (list in `.agents/skills/VENDORED.md`)        |
| Where a Vercel teaching came from                                         | `docs/vercel/FONTES.md`                                                                |

Skip the UI routing for engine internals, data scripts and tests with no visible effect.

One visual style, in light and dark, aligned with Vercel's design system (`docs/DESIGN.md`):

- Every value comes from `docs/DESIGN.md` and `src/ui/styles/tokens.css`; every panel element sits on the content grid in `docs/DESIGN.md` → "Alignment", and `e2e/specs/alignment.spec.ts` fails on a misalignment.
- `.agents/skills/no-ai-design-slop/` while building, `.agents/skills/audit-ai-design-slop/` while reviewing.
- The glass material came back on 2026-12-09 at the owner's request, as the only style: solid-glass's rim, hairline and shadow as Parada tokens (`src/ui/styles/glass.css`, MIT notice in `public/THIRD-PARTY-NOTICES.txt`), blur only on the top card, map buttons and tab bar; the sheet and side panel stay opaque. `html[data-opaque]` (`src/state/glass.ts`) turns it off on weak phones, with "Economia de dados" or reduced transparency. No other glass, no second style in Ajustes, unless the owner asks.
- Precedence: engine truth, then the owner's requests, then Vercel, then other references.

Sources the owner sent, where they live: Vercel `docs/vercel/FONTES.md`; MengTo (not in use) `.agents/skills/VENDORED.md`; sb360-toolkit (measurement, ratchet, Flashwright) `docs/EVIDENCIAS.md` and `.perf/README.md`; agent-dotfiles (optional review procedure) `product-design/SKILL.md` → "Review procedure".
Parada is not a Vercel product: never use Vercel's name, logo or brand assets in it.

## Skills

`.agents/skills/` is the source of truth; `.claude/skills/` is a generated mirror for Claude Code (`pnpm skills:sync`), never edited by hand.
Vercel skills are vendored unchanged; why four were left out is in `.agents/skills/VENDORED.md`.
