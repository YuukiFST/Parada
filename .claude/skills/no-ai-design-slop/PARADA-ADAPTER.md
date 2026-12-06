# Parada adapter: no-ai-design-slop

Not part of the vendored skill (see `../VENDORED.md`).
Read this before applying the skill to Parada.

Applies to Parada's one visual style (Vercel/Geist, `docs/DESIGN.md`); the second style, Vidro, was retired on 2026-12-05.
Run it passively while building or restyling anything a rider sees; the formal review is `../audit-ai-design-slop/`.

## Applies

- "Apply Passively", "Compact Quality Gates", "Removal Test", "Verification": all hold.
  Step 1's "local instructions, tokens, `DESIGN.md`" means `AGENTS.md`, `src/ui/styles/tokens.css`, `docs/DESIGN.md`.
- "Product truth" is Parada's first priority: live, timetable and inferred values never look alike, and no state claims more certainty than `VehicleView` reports (`AGENTS.md` → "Precision invariants").
  A decorative layer that blurs that distinction is a P0 in `product-design` terms, not a taste note.
- "Motion and access": "remain performant" is measured here, not judged: `pnpm perf --check` (long tasks over 50 ms while panning with 450 buses).

## Applies with a change

- "Preserve the chosen art direction": the direction is Vercel/Geist, aligned to the content grid in `docs/DESIGN.md` → "Alignment".
  The gate catches reflexive choices inside that direction; glass, blur and rims are out of it.
- `ARTICLE.md` is written mostly for landing pages ("hero", "bento", "pricing", "testimonials").
  For Parada read sections 2 (composition), 3 (containers), 4 (typography), 5 (colour and material), 7 (components and states) and 10 (quality); skip page-structure and proof sections unless reviewing `README.md` or a store listing.
- "Blur, glow, gradient, border, shadow, and noise are stacked on one component" (`ARTICLE.md` → section 5): a surface carries at most its fill, one 1 px edge and the shadow `docs/DESIGN.md` gives it; any blur or glow is a finding.

## Does not apply

- Its references to fonts, palettes or art directions to choose: Parada's are fixed; a change goes to the UI engineer (`AGENTS.md` → "Ownership").
- Copy guidance in English: Parada's copy rules are pt-BR (`product-design/references/copy.md`).
