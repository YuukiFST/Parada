import { expect, heading, networkReady, openApp, openLine, panel, test } from '../support/app.ts';

test('a shared line URL restores line and direction in a fresh page', async ({ page, context }) => {
  await openApp(page);
  await networkReady(page);
  await openLine(page, '306');
  await panel(page).getByRole('group', { name: 'Sentido' }).getByRole('button').nth(1).click();
  // `fake=1` rides along in-app navigation (dev only), after the view's own params.
  await expect(page).toHaveURL(/\?linha=9102&sentido=9102-V&fake=1$/);
  const shared = new URL(page.url());

  const fresh = await context.newPage();
  await fresh.goto(`${shared.pathname}${shared.search}`);
  await expect(heading(fresh)).toHaveText('Coxipó / Centro');
  const dirs = panel(fresh).getByRole('group', { name: 'Sentido' }).getByRole('button');
  await expect(dirs.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(dirs.nth(1)).toHaveAccessibleName(/^Volta, .*para Coxipó$/);
  // A reload stays on the fakes and on the view.
  await fresh.reload();
  await expect(heading(fresh)).toHaveText('Coxipó / Centro');
  // A deep link gets the opening tab underneath (Linhas, with no favourite): back closes the view
  // instead of leaving the app.
  await fresh.goBack();
  await expect(panel(fresh).getByRole('heading', { level: 2, name: 'Linhas' })).toBeVisible();
});

test('shared stop and vehicle URLs restore their views', async ({ page }) => {
  await openApp(page, 'ponto=5000');
  await expect(heading(page)).toHaveText(/^Av\. Getúlio Vargas, \d+$/);
  await expect(panel(page).getByText('Ponto 5000', { exact: true })).toBeVisible();

  await openApp(page, 'veiculo=v1000');
  await expect(
    panel(page).getByText('Linha 101 · Centro / CPA III', { exact: true }),
  ).toBeVisible();

  await openApp(page, 'linha=nao-existe');
  await expect(heading(page)).toHaveText('Linha não encontrada');
});
