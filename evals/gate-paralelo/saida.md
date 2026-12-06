# Gate em série × em paralelo

Rodado em 2026-12-05T17:39:39.626Z por `node evals/gate-paralelo/rodar.mjs` (AMD Ryzen 5 5500, 12 núcleos, win32).
Cadeia `check:passos`: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test`.

## árvore como está

- série: saída 0; paralelo: saída 0; texto **igual**.

## com os defeitos plantados

- série: saída 1; paralelo: saída 1; texto **igual**.

## tempo (árvore como está)

- série: 3271 [3204–3351] ms (n=5)
- paralelo: 2658 [2621–2716] ms (n=5)
- veredito: paralelo mais rápido, faixas separadas (1.2×)

**Adotar o paralelo:** sim.
