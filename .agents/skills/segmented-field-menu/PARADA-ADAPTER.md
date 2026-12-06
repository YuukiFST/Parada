# Parada adapter: segmented-field-menu

Not part of the vendored skill (see `../VENDORED.md`).
Governs the **Vidro** style only (`docs/design/arquivo/DESIGN-TEMA-2.md`); never applied to the default style.

Upstream builds an editorial landing-page dock (upper-right, fragment anchors, Solar Duotone icons, a Three.js scene in the demo).
In Parada the same construction is the four-tab bar (Início, Buscar, Perto, Favoritos): floating at the bottom on phones, a row at the top of the side panel on desktop.

## Applies

- Housing with 3–4 px inner padding (Parada: `--space-1`, 4 px), segments of one shared height, a restrained gap.
- Selected segment as a pale plate in an inset dock: white with primary text in light, the pale `--gray-100` plate with dark text in dark (`docs/design/arquivo/DESIGN-TEMA-2.md` → "Docks, segments and wells"). The same dock holds the tab bar, the desktop tab row, the style switcher and the direction selector, whose chosen segment keeps its direction ring.
- "Reserve hover for a smaller change": hover only under `(hover: hover) and (pointer: fine)`, one step (`--color-bg-hover`).
- One `aria-current` per dock (Parada uses `aria-current="page"` because the tabs are routes, not in-page locations), real links, Back behaviour preserved (`src/state/router.ts` already does this).
- Narrow screens: Parada keeps the labels (12 px, `label-12`) at 320 px; icons alone only if a label would truncate, and then each tab keeps its accessible name.

## Does not apply

- Upper-right placement and the footer dock: Parada's tabs sit where the thumb reaches (phone) or at the panel top (desktop), and there is no footer.
- Solar Duotone icons: Parada keeps its own icon set (`src/ui/icons.tsx`, outline at rest, filled when active) in both styles.
- `three.min.js` and the demo scene (not vendored).
- "Determine the current section against a stable reading line": the current tab is the route, not a scroll position.
