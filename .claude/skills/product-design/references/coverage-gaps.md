# Coverage gaps

Questions Parada must answer that none of the Vercel sources cover.
Nobody should assume these are settled because a skill exists.
When a gap gets a decision, move it to the file that owns it (`AGENTS.md` in this folder → "Where a change goes") and delete it here.

## gap/cartography

Vercel's guidance covers pages, documents, charts and diagrams, not maps.
Open questions: label density and collisions at each zoom, bus marker legibility at 450 buses, route-line hierarchy when many lines overlap, basemap muting in dark mode, map attribution placement.
Current answers live in `docs/DESIGN.md` → "Map" and "Bus marker"; they are the UI engineer's decisions, not derived from Vercel.
`docs/vercel/design.md` → "Data and evidence" (honest encoding, direct labels over legends) is the nearest teaching.

## gap/live-position-honesty

How to draw a position that is projected forward from a fix 30 to 60 s old (`README.md` → "Limitações conhecidas").
Open questions: whether to show uncertainty on the map (a halo, a trail, a shorter projection) and how; what a rider should see when a bus jumps on the next fix; how `uncertain` and `off-route` (`DisplayState`, `src/core/types.ts`) should look different from `on-route`.
The precision invariant that applies regardless: a drawn position never claims more certainty than the engine has.

## gap/prediction-confidence

How to communicate arrival confidence to riders.
Open questions: whether three levels (alta, média, baixa) are distinguishable at a glance; whether a range ("4–7 min") reads better than "~5 min"; when to hide a live prediction in favour of the timetable; calibration (does "alta" mean the bus arrives within a stated error p90 of the time; `eta_*_p90_s` in `.perf/baselines.json` measures error but not what the label promises).
Vercel's "Simplify language, never the claim" (`docs/vercel/design.md` → "Frame the audience's job") is the principle; the thresholds are a product decision.

## gap/sunlight

Reading in direct sun at a stop.
WCAG 2 and APCA both assume a controlled viewing environment; neither models glare or a phone at low brightness.
Open questions: minimum contrast for the ETA numeral outdoors, whether dark mode helps or hurts in sun, a test method (photographs at a real stop?).

## gap/offline-trust

What a rider may still trust offline: the network and timetable can be days old, and the service worker serves them stale-while-revalidate (`README.md` → "Deploy no Cloudflare Pages").
Open question: whether and how to show the age of the network data itself, beyond the expiry notice.

## gap/pt-br-copy-standard

Vercel's copy rules are English.
`copy.md` adapts the ones that translate, but Parada has no pt-BR style decisions recorded for: "ônibus" versus "carro" when talking about a vehicle, formal versus informal register, how to write times ("14h30" versus "14:30"), and regional terms used in Cuiabá.

## gap/exemplars

Vercel's skill keeps `exemplars/` with shipped pull requests worth repeating and mistakes to avoid (`docs/vercel/FONTES.md` → source 5).
Parada has none yet. The first good candidates are the before/after screenshots in `docs/design/` once the UI engineer's redesign lands.

## gap/evals

Vercel tests its skill with fixtures, holdouts and a judge, and tests whether the skill was loaded separately from whether it was followed (source 5 → "How we test the guidance with evals").
Parada has no eval for this skill. Until there is one, a reviewer checks that an agent's findings name the references it loaded (`SKILL.md` → Workflow step 7).
