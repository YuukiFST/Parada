# Parada adapter: composition-patterns

Not part of the vendored skill (see `../VENDORED.md`).
Read this before applying any rule from this folder to Parada.

Parada runs Preact 11 with `@preact/signals`; shared UI state lives in signal stores under `src/state/`, not in React context.

## Applies

- `architecture-avoid-boolean-props`, `patterns-explicit-variants`: component API design, framework-free.
  Example in the code today: `LineBadge` in `src/ui/common.tsx` takes `big` and `probable` booleans.
  Changing that API is the UI engineer's call; raise it, do not refactor it in passing.
- `architecture-compound-components`, `patterns-children-over-render-props`: Preact has `createContext` and children with the same semantics.
- `state-decouple-implementation`, `state-lift-state`: the principle holds.
  In Parada, lifting state usually means a signal in `src/state/` that both components import, which re-renders only the readers.

## Applies with a change

- `state-context-interface`: prefer a module-level signal store in `src/state/` over a context provider.
  Use context only for state that is genuinely per subtree (two instances of a component with different state), which Parada has not needed so far.

## Does not apply

- `react19-no-forwardref`: a React 19 API change.
  How `ref` reaches a function component in Preact 11 is a Preact question: check the Preact 11 release notes before relying on either form, because `forwardRef` needs `preact/compat`, which Parada does not import.
