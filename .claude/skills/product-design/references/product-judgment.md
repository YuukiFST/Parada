# Product judgment

Load for Shape, Implement, Harden, a full Review, or any change to a flow, a default or a reachable state.

## The rider and the job

Vercel teaching: start with the audience's job, not the artifact; establish who sees it, where, what they need to decide or do, the strongest supported answer, the evidence behind it and the caveat that could change it.
Source: `docs/vercel/design.md` → "Vercel brand context" and "Frame the audience's job"; source 5 → "Operating Contract" → "Start with the job, not the pixels".

In Parada:

- **Who:** a bus rider in Cuiabá or Várzea Grande, on a phone, usually outdoors: at a stop, walking to one, or on board. Often one hand, glare by day, darkness at night, mobile data that drops.
- **Where they look:** a glance of a few seconds, then the phone goes back in the pocket. The first view of each surface must answer the question without scrolling or tapping.
- **The jobs, in order of frequency** (an assumption from the product's shape, not measured usage; replace with data when there is any):
  1. When does my bus reach my stop? (stop view, favourites)
  2. Where is my bus now, and is it coming my way? (map, vehicle view, line view)
  3. Which lines serve this place, and when do they run if none is live? (stop view, line view, search)
- **The strongest supported answer** is an arrival in minutes with its trust level; the evidence is a live position and its age; the caveat is the source delay (30 to 60 s, `README.md` → "Limitações conhecidas") and whether the line was reported or inferred.

## Honest evidence

Vercel teaching: distinguish observation, derivation, projection and recommendation; never invent certainty; simplify the language, never the claim; keep every qualifier that changes meaning.
Source: `docs/vercel/design.md` → "Frame the audience's job" (paragraphs on normalising facts and "Simplify language, never the claim").

In Parada every figure a rider sees is one of these, and the interface must keep them apart:

| Kind        | Example                                 | How Parada marks it                                                                        |
| ----------- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| Observation | a reported position, its age            | the bus on the map; "posição antiga" past 90 s (`OLD_FIX_SEC`, `src/state/vehicles.ts`) |
| Projection  | a live arrival ("4 min")                | bold numeral, confidence bars, "~" when approximate (`Eta`, `src/ui/common.tsx`)        |
| Inference   | a line the engine guessed from movement | "linha provável", dashed plate, never above "aproximada" (`predictionTrust`)            |
| Plan        | a timetable time ("14:30")              | clock format, dashed outline, "programado" (`Planned`)                                  |

A change that makes one kind look like another is a P0 or P1 regardless of how good it looks.
The planned time at a stop other than the first is itself an estimate proportional to distance (`README.md` → "Horário só no primeiro ponto"); copy must not call it official.

## Smallest coherent intervention

Vercel teaching: consider better defaults, behaviour or reuse before adding UI; prefer strong defaults over configuration the user must learn.
Source: source 5 → "Operating Contract" and "Product Design Standards"; `docs/vercel/FONTES.md` → source 4 ("Make complexity available, not required").

In Parada: a new toggle, filter or setting needs a rider job it serves that the default cannot.
The theme follows the system by default; the status chip, not a settings page, explains the feed.

## Material decisions need a person

Vercel teaching: separate facts from decisions; a new standard or product policy requires a human decision.
Source: source 5 → "Operating Contract" and "Use code for clear rules".

In Parada, these always go to the owner or the UI engineer before implementation: anything that changes how predictions or confidence are shown, the map's colour roles, the layout (sheet snaps, tab bar), a new dependency or font, and any copy that makes a promise about accuracy.
