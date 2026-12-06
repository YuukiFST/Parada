# `bun lint --type-aware` × ESLint

Rodado em 2026-12-05T17:36:35.097Z por `node evals/bun-lint/rodar.mjs` (AMD Ryzen 5 5500, 12 núcleos, win32).
Bun `1.4.6-canary.1+25c4fca9e`; ESLint v10.16.0.

Config `tipada`:

```js
import tseslint from 'typescript-eslint';
import base from './eslint.config.js';

export default tseslint.config(...base, {
  files: ['src/**/*.{ts,tsx}', 'functions/**/*.ts'],
  languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  rules: {
    '@typescript-eslint/no-floating-promises': 'error',
    '@typescript-eslint/no-misused-promises': 'error',
  },
});
```

## config atual, árvore como está

- ESLint: 0 achados, saída 0; bun lint: 0 achados, saída 0.
- iguais 0, só no ESLint 0, só no bun lint 0: **paridade**.

## config atual, com os defeitos plantados

- ESLint: 2 achados, saída 1; bun lint: 2 achados, saída 1.
- iguais 2, só no ESLint 0, só no bun lint 0: **paridade**.
- plantados esperados nesta config: D4, D5; ESLint pegou D4, D5; bun lint pegou D4, D5.

## config tipada, árvore como está

- ESLint: 7 achados, saída 1; bun lint: 7 achados, saída 1.
- iguais 7, só no ESLint 0, só no bun lint 0: **paridade**.

## config tipada, com os defeitos plantados

- ESLint: 12 achados, saída 1; bun lint: 12 achados, saída 1.
- iguais 12, só no ESLint 0, só no bun lint 0: **paridade**.
- plantados esperados nesta config: D4, D5, D6, D7, D8; ESLint pegou D4, D5, D6, D7, D8; bun lint pegou D4, D5, D6, D7, D8.

## tempo (árvore como está)

- config atual: ESLint 2073 [2059–2114] ms (n=5); bun lint 62 [59–63] ms (n=5); bun lint mais rápido, faixas separadas (33.3×).
- config tipada: ESLint 4017 [3990–4058] ms (n=5); bun lint 128 [122–128] ms (n=5); bun lint mais rápido, faixas separadas (31.4×).

**config atual:** paridade e mais rápido — adotável.
**config tipada:** paridade e mais rápido — adotável.
