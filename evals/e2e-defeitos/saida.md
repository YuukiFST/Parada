# Defeitos plantados na suíte E2E

Rodado em 2026-12-05T17:47:27.090Z por `node evals/e2e-defeitos/rodar.mjs`, numa cópia descartável do projeto.

- **visual** em `src/ui/styles/app.css`: `.section-title` com 2 px a mais de margem inferior.
- **comportamento** em `src/state/favorites.ts`: `writeFavorites` deixa de gravar no localStorage.

Saída do `pnpm e2e` na cópia (código 1, 37.4 s):

```
  1) [phone] › e2e\specs\shell.spec.ts:38:1 › home: every control is named, chrome matches the snapshot 
    Error: expect(locator).toHaveScreenshot(expected) failed
      3471 pixels (ratio 0.02 of all image pixels) are different.
      - 3471 pixels (ratio 0.02 of all image pixels) are different.
      - 3471 pixels (ratio 0.02 of all image pixels) are different.
    > 45 |   await expect(panel(page)).toHaveScreenshot('home-panel.png');
  2) [phone] › e2e\specs\theme.spec.ts:3:1 › theme switch flips the page and persists across reload 
    Error: expect(locator).toHaveScreenshot(expected) failed
      3311 pixels (ratio 0.02 of all image pixels) are different.
      - 3311 pixels (ratio 0.02 of all image pixels) are different.
      - 3311 pixels (ratio 0.02 of all image pixels) are different.
    > 20 |   await expect(panel(page)).toHaveScreenshot('home-panel-dark.png');
  3) [phone] › e2e\specs\favorites.spec.ts:13:1 › favourite line and stop persist across reload ────
    Error: expect(locator).toHaveCount(expected) failed
    > 42 |   await expect(favs).toHaveCount(2);
  4) [desktop] › e2e\specs\shell.spec.ts:38:1 › home: every control is named, chrome matches the snapshot 
    Error: expect(locator).toHaveScreenshot(expected) failed
      3579 pixels (ratio 0.02 of all image pixels) are different.
      - 3579 pixels (ratio 0.02 of all image pixels) are different.
      - 3579 pixels (ratio 0.02 of all image pixels) are different.
    > 45 |   await expect(panel(page)).toHaveScreenshot('home-panel.png');
  5) [desktop] › e2e\specs\theme.spec.ts:3:1 › theme switch flips the page and persists across reload 
    Error: expect(locator).toHaveScreenshot(expected) failed
      3422 pixels (ratio 0.02 of all image pixels) are different.
      - 3422 pixels (ratio 0.02 of all image pixels) are different.
      - 3422 pixels (ratio 0.02 of all image pixels) are different.
    > 20 |   await expect(panel(page)).toHaveScreenshot('home-panel-dark.png');
  6) [desktop] › e2e\specs\favorites.spec.ts:13:1 › favourite line and stop persist across reload ──
    Error: expect(locator).toHaveCount(expected) failed
    > 42 |   await expect(favs).toHaveCount(2);
  6 failed
  22 passed (37.1s)
```
