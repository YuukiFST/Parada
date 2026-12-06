# Parada adapter: shade-glass-button-press

Not part of the vendored skill (see `../VENDORED.md`).
Governs the **Vidro** style only (`docs/design/arquivo/DESIGN-TEMA-2.md`); never applied to the default style.

Upstream renders each glass button through a fragment shader that samples the backdrop.
Parada has one WebGL context, MapLibre's; a shader per button would mean reading the map canvas back into a texture every frame, which the low-end phones Parada serves cannot afford.

## Applies

- The event model: contact, activation and release are separate. The native `<button>` owns activation and keyboard; the visual press is decoration on top.
- Keyboard: Space and Enter press from the button centre and take the same single activation path.
- Cancel, blur or lost pointer capture release the visual state and discard nothing else (activation stays the browser's).
- "A fresh tap replaces that button's previous wave": a new press restarts the press styles, never queues.
- Reduced motion: "a static held highlight and immediate state change".

## Applies with a change

- The fingertip-local highlight becomes a CSS radial gradient positioned at the contact (`--press-x`, `--press-y` set by one `pointerdown` listener on the pressed control), drawn with `opacity` only (`src/ui/vidro.ts`, `docs/design/arquivo/DESIGN-TEMA-2.md` → "Press").
- The release wave becomes a CSS ring (`@property --wave`) that runs 140 px out from the contact point over 460 ms and fades: no backdrop sampling, no refraction, none under reduced motion. Added at the owner's request in the 2026-12-05 Vidro rework, shorter than upstream's 700–1000 ms so the control is quiet again soon after the rider moves on.

## Does not apply

- The GLSL indentation, the refraction of the backdrop in the wave, the spectral RGB split and the 700–1000 ms release: shader work over the map canvas, which the one WebGL context cannot afford.
