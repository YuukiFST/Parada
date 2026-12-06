# Flashwright × Playwright na suíte E2E do Baú

Rodado em 2026-12-05T17:29:40.563Z por `node evals/flashwright/rodar.mjs` (AMD Ryzen 5 5500, 12 núcleos, win32).
Variantes: `flashwright-test@1.64.1-flashwright.12` e `@playwright/test@1.64.1`; tempo de parede do `pnpm e2e` inteiro (build de produção e os dois servidores incluídos), 5 rodadas intercaladas.

| rodada | executor | saída | passaram | falharam | s |
|---|---|---|---|---|---|
| 1 | flashwright | 0 | 28 | 0 | 35.6 |
| 1 | playwright | 0 | 28 | 0 | 47.4 |
| 2 | playwright | 0 | 28 | 0 | 47.1 |
| 2 | flashwright | 0 | 28 | 0 | 36.5 |
| 3 | flashwright | 0 | 28 | 0 | 31.2 |
| 3 | playwright | 0 | 28 | 0 | 39.7 |
| 4 | playwright | 0 | 28 | 0 | 40.6 |
| 4 | flashwright | 0 | 28 | 0 | 33.4 |
| 5 | flashwright | 0 | 28 | 0 | 33.3 |
| 5 | playwright | 0 | 28 | 0 | 42.7 |

- flashwright: 33.4 [31.2–36.5] s (n=5)
- playwright: 42.7 [39.7–47.4] s (n=5)
- veredito: Flashwright mais rápido, faixas separadas
