# Parada adapter: react-view-transitions

Not part of the vendored skill (see `../VENDORED.md`).
Read this before applying anything from this folder to Parada.

## Parada's motion rules win

`docs/DESIGN.md` → "Motion" is the product's motion spec: no motion on tabs, rows, the status dot or hover, and `prefers-reduced-motion` removes every transition.
The vendored `SKILL.md` says to implement every applicable pattern; in Parada, add a view transition only when the UI engineer has decided it, and only where it explains a change of place (list → detail).
The Vercel guidelines agree on the default: "Animate only to clarify cause/effect" (`docs/vercel/web-interface-guidelines.md` → "Animation") and "Default to stillness" (`docs/vercel/design.md` → "Motion and delight").

## Applies

- The browser API: `document.startViewTransition`, `view-transition-name`, the `::view-transition-*` pseudo-elements and the CSS in `references/css-recipes.md`.
- The decision table "When to Animate" and "Choosing Animation Style": hierarchical navigation gets a direction, lateral navigation (the four tabs) gets none.
- Graceful degradation: without `startViewTransition`, navigate without animation.

## Does not apply

- `<ViewTransition>`, `addTransitionType`, `startTransition`, `useDeferredValue` and `Suspense` triggers: React 19.3 APIs. Preact has no `<ViewTransition>`, and `preact/compat`'s `startTransition` runs synchronously.
- `references/nextjs.md`: Next.js only.

## Parada-specific risks to measure before shipping one

- The map is a WebGL canvas redrawn every frame with up to 450 buses. A transition that covers the canvas makes the browser capture it as a still image; scope `view-transition-name` to the panel content, never the map or the page root.
- Preact commits renders asynchronously, so the `startViewTransition` callback must return a promise that resolves after the new view is in the DOM; prove it in an E2E spec.
- Run `pnpm perf --check` (runtime group: `frame_gap_p95_ms`, `longtasks_*`) before and after.
