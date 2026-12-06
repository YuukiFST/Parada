# Parada adapter: refract-liquid-glass

Not part of the vendored skill (see `../VENDORED.md`).
Reference for the **Vidro** style (`docs/design/arquivo/DESIGN-TEMA-2.md`); its shader never ships, and Vidro reproduces some of its cues in CSS.

Upstream refracts a backdrop it renders to a texture itself (a Three.js scene), then draws the glass in a second pass.
Parada's backdrop is MapLibre's WebGL canvas, redrawn on every pan frame with up to 450 buses; copying it into a texture for a second pass every frame is the cost Parada's precision-then-performance order rules out on low-end phones.
Its own text agrees: "For a DOM-only surface, use an accessible backdrop treatment unless the application controls a texture that represents the backdrop."

## Applies

- That sentence: Vidro uses CSS `backdrop-filter` as its "accessible backdrop treatment", with opaque fallbacks.
- The lip cues, without refraction: a bright top-left edge line and a darker bottom-right band, drawn by a masked ring whose own `backdrop-filter` brightens and saturates the map under it; CSS cannot displace the backdrop, so it does not bend.
- "Inspect a dark and a bright background before tuning the rim intensity": Vidro's rim and alpha are measured over a white and a black backdrop (`docs/design/arquivo/DESIGN-TEMA-2.md` → "Contrast").
- "Render typography and focus indicators at display density": text is never inside a filtered or transformed-and-scaled layer at rest.

## Does not apply

- The lens shader, draggable panels with spring shear, and the worker renderer. Parada's only draggable surface is the bottom sheet, whose release spring is already specified (`docs/DESIGN.md` → "Motion").
