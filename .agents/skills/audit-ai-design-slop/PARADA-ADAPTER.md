# Parada adapter: audit-ai-design-slop

Not part of the vendored skill (see `../VENDORED.md`).
Read this before applying the skill to Parada.

Applies to Parada's one visual style (the second, Vidro, was retired on 2026-12-05).
A full review renders every screen-state with `?fake=1&frota=450` in light and dark at 390, 320 and 1280 wide, and reports each finding with the theme it was seen in.

## Applies

- "Boundaries", "Use the Removal Test", "Feedback Rules": all hold. Surfaces are opaque (`docs/DESIGN.md`), so any glass, blur or translucent pane is a finding.
- "Established UI failures" overlaps `product-design/references/rules.md`; cite the Parada rule ID when one exists.

## Applies with a change

- Priorities: use `product-design/SKILL.md` → "Review output" (P0–P3 by rider impact), which ranks a misleading arrival or position above every visual finding.
  This skill's P0–P3 map onto it unchanged except that "presents deceptive proof" includes any styling that makes an inferred line, a stale position or a timetable time look live.
- Output: keep this skill's table, add the `file:line` or rendered location and "verified in a render" or "read from source" (`product-design` requires both).
- "Fake proof": in Parada this means live-data cues without live data ("ao vivo", the green dot, a position drawn as current after 180 s).

## Does not apply

- Landing-page patterns in "Component and template repetition" (feature tiles, CTA blocks): Parada has none; skip unless the audited artifact is a marketing page.
