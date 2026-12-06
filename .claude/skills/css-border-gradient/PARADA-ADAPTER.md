# Parada adapter: css-border-gradient

Not part of the vendored skill (see `../VENDORED.md`).
Governs the **Vidro** style only (`docs/design/arquivo/DESIGN-TEMA-2.md`); never applied to the default style.

## Applies

- Inherited radius, most stops below 0.4 opacity ("subtle beats shiny").
- "Simple CSS Pattern" (`padding-box` fill over a `border-box` gradient with `border: 1px solid transparent`): no Vidro surface uses it since the panes became glass; every rim is the "Masked Pattern", which does not show through a translucent face.
  It also keeps the transparent border Parada needs for forced-colours mode.
- "Masked Pattern" (`::before` with `mask-composite: exclude`) for translucent surfaces: with a translucent fill, the simple pattern's border-box gradient shows through the face, so the floating controls use the mask.

## Applies with a change

- Width and angle: 2 px on chrome and 3 px on panes at 135deg, from a bright top-left lip to a darker bottom-right band, and the masked `::before` carries its own `backdrop-filter` (brightness and saturate) so the edge visibly changes the map under it (`docs/design/arquivo/DESIGN-TEMA-2.md` → "Glass material").
- "one brand accent" stop: Parada's accent is ink, and blue or orange on chrome would read as IDA or VOLTA; Vidro's stops are white and ink at low alpha only.

## Does not apply

- The Tailwind shortcut and the demo's photographs (not vendored).
