# Parada adapter: glass-dark-ui

Not part of the vendored skill (see `../VENDORED.md`).
Governs the **Vidro** style only (`docs/design/arquivo/DESIGN-TEMA-2.md`); never applied to the default style.

Upstream targets HTML, Tailwind or React heroes and dashboards with a navy palette and a blue-purple accent.
Parada is plain CSS tokens (`src/ui/styles/tokens.css`), Preact, a WebGL map behind the chrome, and both light and dark.

## Applies

- Workflow steps 2–6: tokens first, a translucent fill with a faint vertical sheen and a 1 px inset top highlight, restrained shadow, clear focus states, contrast and mobile checked before finishing.
- "Avoid pure black overlays over blur; use deep navy/charcoal alpha instead": Parada uses its own charcoal (`--gray-850`/`--gray-1000`) for dark glass and shadows.
- The inset highlight `inset 0 1px 0 rgba(255, 255, 255, 0.12)` for dark glass.

## Applies with a change

- Fill alpha: upstream uses 0.45–0.62. Vidro clamps the backdrop after the blur into a luminance band, then chooses each fill against that band, in three layers (`docs/design/arquivo/DESIGN-TEMA-2.md` → "Glass material", "Contrast"): chrome that carries text (hard clamp, 0.55 light, 0.38 dark), bare panes (soft clamp, 0.22 light, 0.34 dark) and frost plates under every block of pane text (0.78 light, 0.80 dark). Without the clamp the floor was 0.90, which hid the map.
- Blur: upstream `blur(18px) saturate(140%)`; Vidro uses 12 px on the chrome and 8 px on the panes, so a road or the route line stays recognisable through them, each followed by its clamp and a saturate step.
- Sheen: upstream's white sheen goes on the dark panes at 0.1; dark chrome has none, because white over it takes blue-400 (IDA) text under 4.5:1.
- Radius 24 px: Vidro's sheet and side panel; floating chrome becomes capsules.
- Body text "at least `#cbd5e1`": Parada's measured dark roles (`--color-text-primary` `#eef0f2`, secondary `#a3aab4`) hold over the measured composite.

## Does not apply

- The palette and the blue/purple accent: blue is IDA in Parada; chrome stays neutral.
- Tailwind classes: Parada has no Tailwind.
- The gradient border's accent stops: Vidro's rim is neutral (`../css-border-gradient/PARADA-ADAPTER.md`).
