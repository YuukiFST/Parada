# `bun fmt --check` × `prettier --check`

Rodado em 2026-12-05T17:37:20.093Z por `node evals/bun-fmt/rodar.mjs` (AMD Ryzen 5 5500, 12 núcleos, win32).
Bun `1.4.6-canary.1+25c4fca9e`; Prettier 3.10.2; config `.prettierrc.json` { "singleQuote": true, "printWidth": 100, "trailingComma": "all" }.

## árvore como está

- prettier --check: 54 arquivos a formatar, saída 1; bun fmt --check: 54, saída 1.
- iguais 54, só no Prettier 0, só no bun fmt 0: **mesma lista**.
- depois de formatar com cada um: 173 de 173 arquivos idênticos byte a byte, 0 diferentes.

## com os defeitos plantados

- prettier --check: 55 arquivos a formatar, saída 1; bun fmt --check: 55, saída 1.
- iguais 55, só no Prettier 0, só no bun fmt 0: **mesma lista**.
- depois de formatar com cada um: 185 de 185 arquivos idênticos byte a byte, 0 diferentes.
- plantado de formatação: D12; Prettier acusou D12; bun fmt acusou D12.

## tempo do --check (árvore como está)

- prettier: 1706 [1675–1757] ms (n=5)
- bun fmt: 20 [18–21] ms (n=5)
- veredito: bun fmt mais rápido, faixas separadas (83.8×)

**Adotar:** sim.
