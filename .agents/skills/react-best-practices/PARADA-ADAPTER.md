# Parada adapter: react-best-practices

Not part of the vendored skill (see `../VENDORED.md`).
Read this before applying any rule from this folder to Parada.

Parada runs Preact 11 with `@preact/signals`, Vite 8, no server rendering, and one Cloudflare Pages Function (`functions/api/vehicles.ts`).
The skill targets React 19 and Next.js, so a rule applies only where the mechanism exists here.

## Measure first

Every rule here is a performance claim.
A change made for one of them must hold or improve `pnpm perf --check` (`.perf/README.md`): bytes are gated at 0 B tolerance, so a "faster" change that adds bytes fails the gate unless the cost is accepted with `pnpm perf --update` in the same commit.
`src/engine` belongs to the engine engineer: suggest `js-*` changes there, do not make them.

## Applies

- `async-parallel`, `async-defer-await`, `async-cheap-condition-before-await`: plain JavaScript.
- `async-dependencies`: the pattern applies; the `better-all` package does not (a new dependency is a question for the owner).
- `bundle-barrel-imports`, `bundle-analyzable-paths`, `bundle-conditional`, `bundle-preload`.
- `bundle-dynamic-imports`: with `import()` instead of `next/dynamic`, as the lazy map chunk already does.
- `client-event-listeners`, `client-passive-event-listeners`, `client-localstorage-schema` (favourites and the speed model are stored in the browser).
- `rerender-defer-reads`: in Preact signals, reading `sig.value` in render subscribes the component; read it with `sig.peek()` inside callbacks that only need the current value.
- `rerender-derived-state`, `rerender-derived-state-no-effect`: derive with `computed()` from `@preact/signals`, never with an effect that writes another signal.
- `rerender-move-effect-to-event`, `rerender-no-inline-components`, `rerender-dependencies`, `rerender-split-combined-hooks`, `rerender-lazy-state-init`, `rerender-functional-setstate`, `rerender-simple-expression-in-memo`, `rerender-use-ref-transient-values`: `preact/hooks` has the same hooks with the same semantics.
- `rendering-animate-svg-wrapper`, `rendering-content-visibility`, `rendering-hoist-jsx`, `rendering-svg-precision`, `rendering-conditional-render`.
- `js-*`: all of them, measured.
- `advanced-event-handler-refs`, `advanced-init-once`, `advanced-use-latest`.

## Does not apply

- `server-*`: no server rendering or React Server Components. The Pages Function is a small proxy; its caching rules are in `README.md` → "Deploy no Cloudflare Pages".
- `async-api-routes`, `async-suspense-boundaries`: no Next.js routes and no streaming.
- `bundle-defer-third-party`: Parada loads no analytics or third-party scripts.
- `client-swr-dedup`: SWR is a React library; the feed has its own poller (`src/realtime/feed.ts`).
- `rerender-memo`, `rerender-memo-with-default-value`: signals already skip renders that do not read the changed value; `memo` needs `preact/compat`, which Parada does not import.
- `rerender-transitions`, `rerender-use-deferred-value`, `rendering-usetransition-loading`: `preact/compat` exports `startTransition` and `useDeferredValue` as synchronous stand-ins, so they schedule nothing.
- `rendering-activity`, `advanced-effect-event-deps`: React 19.2 APIs with no Preact equivalent.
- `rendering-hydration-no-flicker`, `rendering-hydration-suppress-warning`: no hydration; the app renders on the client.
- `rendering-resource-hints`, `rendering-script-defer-async`: React DOM APIs and Next.js scripts; Parada uses `<link>` tags in `index.html` and Vite's module scripts.
