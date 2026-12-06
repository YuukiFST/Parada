# Parada adapter: moss-glass-controls

Not part of the vendored skill (see `../VENDORED.md`).
Governs the **Vidro** style only (`docs/design/arquivo/DESIGN-TEMA-2.md`); never applied to the default style.

Upstream builds a woodland landing page (Sylva, olive gradients, fern card, ivory icon well) in a standalone HTML file.
Parada is a map utility: Preact 11, plain CSS tokens in `src/ui/styles/tokens.css`, a MapLibre WebGL canvas under every floating control, low-end Android phones, pt-BR copy.

## Applies

- Anatomy: a readable face, a 1 px rim, an icon; one light direction shared by every control and surface (top-left highlight).
- Press: "a small scale change over roughly 85ms" and "a softer 150–220ms release" are Vidro's press tokens (`--dur-press-in` 85 ms, `--dur-press-out` 180 ms, scale 0.96).
- Access: persistent visible focus outline, 44 px minimum target (`--hit`), "a dark-enough local surface over bright" backgrounds, which Parada states as measured alpha floors over the map (`docs/design/arquivo/DESIGN-TEMA-2.md` → "Contrast").
- "Run the gradient only while hovered or keyboard-focused … Idle surfaces need only the static rim" and "Disable continuous rim rotation with reduced motion": hold as written.
- Real elements: a link for navigation, a `<button>` for an action (already Parada's rule, `r1` "Rows as links").

## Applies with a change

- Colour: no olive and no warm inset; the icon well is pale and neutral (white 0.9 in light, white 0.1 in dark, with a hairline ring), not ivory. Parada chrome stays on its neutral ramp, because hue on the chrome would compete with the IDA and VOLTA colours (`docs/DESIGN.md` → "Thesis").
- Rotating perimeter gradient: only on fine-pointer hover or keyboard focus, only on the one filled button of a view, and only once `pnpm perf --check` passes with it; animating a conic gradient angle repaints every frame and is not compositor-only.
- Card image inset (8 px): Parada cards carry no images; the rule becomes "inner radius = outer radius minus inset minus border".

## Does not apply

- The fern photograph and the demo's page layout (not vendored, see `../VENDORED.md`).
- "Short perimeter pulse … at the pointer entry point": touch has no pointer entry; skipped.
