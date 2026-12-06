# Parada adapter: beautiful-shadows

Not part of the vendored skill (see `../VENDORED.md`).
Governs the **Vidro** style only (`docs/design/arquivo/DESIGN-TEMA-2.md`); the default style keeps `--shadow-menu` and `--shadow-fullscreen` from `docs/DESIGN.md`.

## Applies

- The values, converted from Tailwind arbitrary classes to CSS: "Beautiful md" is Vidro's light `--shadow-menu`; "Beautiful lg", its alphas kept and the y offsets reversed, is the light sheet shadow.
- "Use one shadow strength per component state", "keep them neutral", "not … on dense lists or tiny controls": rows and in-panel controls carry no shadow.

## Applies with a change

- Upstream is light-only. Dark Vidro shadows use `glass-dark-ui`'s single deep layer in Parada's charcoal instead (`docs/design/arquivo/DESIGN-TEMA-2.md` → "Token delta").

## Does not apply

- Tailwind class syntax.
