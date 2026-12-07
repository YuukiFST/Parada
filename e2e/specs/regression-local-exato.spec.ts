/** Choosing an exact place for a trip without a search result: on the map, or by its coordinates. */
import { expect, networkReady, openApp, panel, test } from '../support/app.ts';

const CHOOSE = 'escolher=para';

test('um ponto escolhido no mapa vira o destino', async ({ page }) => {
  await openApp(page, CHOOSE);
  await networkReady(page);
  await panel(page).getByRole('button', { name: 'Escolher no mapa' }).click();
  await panel(page).getByRole('button', { name: 'Confirmar este local' }).click();
  await expect(page).toHaveURL(/para=-?\d+\.\d+%2C-?\d+\.\d+/);
  const to = panel(page).getByRole('link', { name: /^Destino: .+\. Alterar destino\.$/ });
  await expect(to).toContainText('ponto no mapa');
});

test('o local confirmado é o que está sob a mira', async ({ page }) => {
  const chosen = () => new URL(page.url()).searchParams.get('para')!.split(',').map(Number);
  const pick = async () => {
    await openApp(page, CHOOSE);
    await networkReady(page);
    await panel(page).getByRole('button', { name: 'Escolher no mapa' }).click();
    const cross = page.locator('.pick-crosshair svg');
    await expect(cross).toBeVisible();
    // The sheet settles at its lowest height first.
    let last = '';
    await expect(async () => {
      const now = JSON.stringify(await cross.boundingBox());
      const still = now === last;
      last = now;
      expect(still).toBe(true);
    }).toPass({ intervals: [300] });
    return JSON.parse(last) as { x: number; y: number; width: number; height: number };
  };
  await pick();
  await panel(page).getByRole('button', { name: 'Confirmar este local' }).click();
  await expect(page).toHaveURL(/para=/);
  const [lat, lng] = chosen();

  // The same pixel of the same map, pressed instead of confirmed.
  const at = await pick();
  await panel(page).getByRole('button', { name: 'Cancelar' }).click();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2, { button: 'right' });
  await panel(page).getByRole('button', { name: 'Ir para cá' }).click();
  await expect(page).toHaveURL(/para=/);
  // One pixel at the opening zoom is about 0.0002 degrees.
  expect(Math.abs(chosen()[0]! - lat!)).toBeLessThan(0.0004);
  expect(Math.abs(chosen()[1]! - lng!)).toBeLessThan(0.0004);
});

test('coordenadas coladas, ou um link de mapa com elas, viram o primeiro resultado', async ({
  page,
}) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await openApp(page, CHOOSE);
  await networkReady(page);
  const field = panel(page).getByRole('searchbox', { name: 'Buscar ponto ou lugar' });
  const first = panel(page).getByRole('list', { name: 'Resultados' }).getByRole('button').first();
  await field.fill(
    'https://www.google.com/maps/place/X/@-15.6,-56.1,17z/data=!3d-15.59262!4d-56.0984',
  );
  await expect(first).toContainText('Usar este local');
  await field.fill('-15.59262, -56.09840');
  await expect(first).toContainText('Usar este local');
  // Typed coordinates may be the rider's home: never in the URL before they choose, never sent.
  expect(page.url()).not.toContain('15.59262');
  await first.click();
  await expect(page).toHaveURL(/para=-15\.59262%2C-56\.0984/);
  expect(asked.filter((u) => u.includes('google.com'))).toEqual([]);
});
