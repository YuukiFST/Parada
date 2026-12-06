# `bun check` × `tsc --noEmit`

Rodado em 2026-12-05T17:36:11.628Z por `node evals/bun-check/rodar.mjs` (AMD Ryzen 5 5500, 12 núcleos, win32).
Bun `1.4.6-canary.1+25c4fca9e`; Version 6.0.3. Projetos: `tsconfig.json` e `tsconfig.node.json`.

## árvore como está

- tsc: 0 erros, saída 0,0; bun check: 0 erros, saída 0,0.
- iguais 0, só no tsc 0, só no bun check 0: **paridade**.

## com os defeitos plantados

- tsc: 9 erros, saída 2,0; bun check: 9 erros, saída 1,0.
- iguais 9, só no tsc 0, só no bun check 0: **paridade**.
- plantados que são de tipo: D1, D2, D3, D4, D5, D8, D9, D10, D11; tsc pegou D1, D2, D3, D4, D5, D8, D9, D10, D11; bun check pegou D1, D2, D3, D4, D5, D8, D9, D10, D11.

<details><summary>todos os achados</summary>

```
= src/state/plantado/importErrado.ts:1:TS2305
= src/state/plantado/importSemUso.ts:1:TS6133
= src/state/plantado/moduloErrado.ts:1:TS2307
= src/state/plantado/promessaCondicao.ts:2:TS2801
= src/state/plantado/semUso.ts:2:TS6133
= src/state/plantado/tipoErrado.ts:1:TS2322
= src/ui/plantado/JsxHook.tsx:4:TS2345
= src/ui/plantado/JsxNativo.tsx:2:TS2322
= src/ui/plantado/JsxProp.tsx:4:TS2322
```
</details>

## tempo (os dois projetos, em sequência, árvore como está)

- tsc: 3150 [3146–3183] ms (n=5)
- bun check: 133 [126–135] ms (n=5)
- veredito: bun check mais rápido, faixas separadas (23.6×)

**Adotar:** sim — paridade nas duas árvores e mais rápido com faixas separadas.
