/**
 * Regression (owner's report, 2026-12-10: "às vezes quando seleciono um ônibus diz que não tem
 * nenhum na rota, sendo que no PontoOS está mostrando"). At 07:13 in Cuiabá line 404 had one bus,
 * 4101, running its Volta; the line opened on Ida and read "nenhum ônibus localizado" and "Nenhum
 * ônibus desta linha localizado agora" while PontoOS said "404 · 1 ônibus ao vivo".
 *
 * Fixture: `e2e/fixtures/frame-404-volta.json`, bus 4101 exactly as the MTU feed sent it at
 * 2026-12-10T11:13:12Z, re-timed so its fix is as fresh as it was then (57 s).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { compactJson, filterBody, parseSubset } from '../../src/realtime/subset.ts';
import { slimUpstream, stampBody } from '../../src/realtime/wire.ts';
import { expandSheet, expect, panel, test } from '../support/app.ts';

const FRAME = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'fixtures',
  'frame-404-volta.json',
);

/** The frame re-timed to `nowMs`, filtered as the proxy filters a subset request. */
function body(nowMs: number, query: string): string {
  const frame = JSON.parse(readFileSync(FRAME, 'utf8')) as {
    fetchedAt: number;
    payload: { updatedAt: string; vehicles: { ts: number }[] };
  };
  const shift = Math.round((nowMs - frame.fetchedAt) / 1000);
  const slim = slimUpstream({
    ...frame.payload,
    updatedAt: new Date(Date.parse(frame.payload.updatedAt) + shift * 1000).toISOString(),
    vehicles: frame.payload.vehicles.map((v) => ({ ...v, ts: v.ts + shift })),
  })!;
  const subset = parseSubset(new URLSearchParams(query));
  const json =
    subset && subset !== 'bad' ? compactJson(filterBody(slim, subset)) : JSON.stringify(slim);
  return stampBody(json, nowMs, false);
}

const facts = (page: Page): Locator => page.locator('.line-facts');

test('a line whose only bus runs the other direction never says that no bus of the line was found', async ({
  page,
}) => {
  await page.route(/\/api\/vehicles(?:\?|$)/, (route) =>
    route.fulfill({
      body: body(Date.now(), new URL(route.request().url()).search.slice(1)),
      contentType: 'application/json',
    }),
  );
  await page.goto('/?linha=40745');
  const volta = panel(page)
    .getByRole('group', { name: 'Sentido' })
    .getByRole('button', { name: /^Volta/ });
  // The bus is there, on the Volta.
  await expect(volta).toHaveAccessibleName(/1\sônibus em operação neste sentido/);
  // The line opened on Ida: nothing on screen may say the line has no bus.
  await expect(facts(page)).not.toContainText('nenhum ônibus localizado');
  await expandSheet(page);
  await expect(panel(page)).not.toContainText('Nenhum ônibus desta linha localizado agora');
});
