/**
 * The screens the alignment check (and the r3 evidence) opens, on the fake network (`?fake=1`,
 * src/dev/fakes.ts) with a fixed location by line 205's west end: every view and the states the
 * fakes can show (loading, a timetable-only line, a stale position, an inferred line). Shared by scripts/align-check.ts and
 * e2e/specs/alignment.spec.ts.
 */
import type { BrowserContext, Page } from '@playwright/test';

export const ORIGIN = { latitude: -15.61004, longitude: -56.13471, accuracy: 20 };
export const SHOPPING = 'lugar:s2vk66ejwne'; // Shopping Barão, data/places.json
const FAVS = JSON.stringify({ lines: ['9100', '9101'], stops: ['5003'] });

export interface AlignView {
  name: string;
  query: string;
  favs?: boolean;
  location?: boolean;
  offline?: boolean;
  /** Waits for the state to be on screen (and may drive the UI to reach it). */
  ready: (page: Page) => Promise<void>;
}

const panel = (page: Page) => page.getByLabel('Painel', { exact: true });
const heading = (page: Page, name?: string | RegExp) =>
  panel(page).getByRole('heading', { level: 2, ...(name ? { name } : {}) });
const settled = async (page: Page) => {
  await panel(page).getByText('Carregando linhas…').waitFor({ state: 'detached' });
};

export const VIEWS: AlignView[] = [
  { name: 'inicio-vazio', query: '', ready: settled },
  {
    name: 'inicio-favoritos',
    query: '',
    favs: true,
    ready: async (p) => {
      await settled(p);
      await panel(p).locator('.row').first().waitFor();
    },
  },
  {
    name: 'inicio-offline',
    query: '',
    favs: true,
    offline: true,
    ready: async (p) => {
      await settled(p);
      await panel(p).locator('.row').first().waitFor();
    },
  },
  {
    name: 'buscar',
    query: 'busca=10',
    ready: async (p) => {
      await panel(p).getByRole('list', { name: 'Resultados da busca' }).waitFor();
    },
  },
  {
    name: 'buscar-sem-resultado',
    query: 'busca=zzzzqq',
    ready: async (p) => {
      await settled(p);
      await panel(p).locator('.empty').first().waitFor();
    },
  },
  {
    name: 'perto',
    query: 'aba=perto',
    location: true,
    ready: async (p) => {
      await panel(p).getByRole('list', { name: 'Pontos perto de você' }).waitFor();
    },
  },
  {
    name: 'perto-destino',
    query: `aba=perto&para=${encodeURIComponent(SHOPPING)}`,
    location: true,
    ready: async (p) => {
      await heading(p, 'Perto de você').waitFor();
      await p.waitForTimeout(1500);
    },
  },
  {
    name: 'favoritos',
    query: 'aba=favoritos',
    favs: true,
    ready: async (p) => {
      await heading(p, 'Favoritos').waitFor();
      await panel(p).locator('.row').first().waitFor();
    },
  },
  {
    name: 'favoritos-vazio',
    query: 'aba=favoritos',
    ready: async (p) => {
      await heading(p, 'Favoritos').waitFor();
    },
  },
  {
    name: 'linha',
    query: 'linha=9100',
    ready: async (p) => {
      // The plate is in the map card (on phones over the map, outside the panel).
      await p.locator('.map-card .badge').first().waitFor();
      await panel(p).locator('.segmented').waitFor();
    },
  },
  {
    name: 'linha-horarios',
    query: 'linha=9100&horarios=uteis',
    ready: async (p) => {
      await p.locator('.map-card .badge').first().waitFor();
      await heading(p, 'Horários').waitFor();
      await p.waitForTimeout(800);
    },
  },
  {
    name: 'linhas',
    query: 'aba=linhas',
    favs: true,
    ready: async (p) => {
      await settled(p);
      await panel(p)
        .getByRole('heading', { name: /^Todas as linhas/ })
        .waitFor();
    },
  },
  {
    name: 'pontos',
    query: 'aba=pontos',
    location: true,
    ready: async (p) => {
      // The tab's root asks for the location only on the rider's tap.
      await panel(p).getByRole('button', { name: 'Ver pontos perto de mim' }).click();
      await panel(p).getByRole('list', { name: 'Pontos perto de você' }).waitFor();
      await panel(p).locator('.line-chips-row').first().waitFor();
    },
  },
  {
    name: 'pontos-categoria',
    query: 'aba=pontos&categoria=shopping',
    location: true,
    ready: async (p) => {
      await heading(p, 'Shoppings').waitFor();
      await panel(p).locator('.row').first().waitFor();
    },
  },
  {
    name: 'lugar',
    query: `lugar=${SHOPPING.slice('lugar:'.length)}`,
    ready: async (p) => {
      await heading(p).waitFor();
      await panel(p).locator('.stop-row').first().waitFor({ timeout: 20_000 });
    },
  },
  {
    name: 'ir-para',
    query: 'aba=ir',
    ready: async (p) => {
      await settled(p);
      await heading(p).waitFor();
    },
  },
  {
    name: 'ajustes',
    query: 'aba=ajustes',
    ready: async (p) => {
      await heading(p, 'Ajustes').waitFor();
    },
  },
  {
    name: 'ponto',
    query: 'ponto=5003',
    ready: async (p) => {
      await heading(p).waitFor();
      await p.waitForTimeout(800);
    },
  },
  {
    name: 'linha-so-horario',
    query: 'linha=9105',
    ready: async (p) => {
      await p.locator('.map-card .badge').first().waitFor();
      await panel(p).getByRole('heading', { name: 'Em operação' }).waitFor();
      await p.waitForTimeout(1200);
    },
  },
  {
    name: 'veiculo-posicao-antiga',
    query: 'veiculo=v1013',
    ready: async (p) => {
      await panel(p).locator('.veh-rest').waitFor();
      await p.locator('.map-card').first().waitFor();
    },
  },
  {
    name: 'veiculo-linha-provavel',
    query: 'veiculo=v1015',
    ready: async (p) => {
      await panel(p).locator('.veh-rest').waitFor();
      await p.locator('.map-card').first().waitFor();
    },
  },
  {
    name: 'carregando',
    query: 'lento=60',
    ready: async (p) => {
      await panel(p).getByText('Carregando linhas…').waitFor();
    },
  },
  {
    name: 'veiculo',
    query: 'veiculo=v1000',
    ready: async (p) => {
      await panel(p).locator('.veh-rest').waitFor();
      await p.locator('.map-card').first().waitFor();
    },
  },
  {
    name: 'como-chegar-lista',
    query: `para=${encodeURIComponent(SHOPPING)}`,
    location: true,
    ready: async (p) => {
      await panel(p).getByRole('list', { name: 'Opções' }).getByRole('link').first().waitFor({
        timeout: 20_000,
      });
    },
  },
  {
    name: 'como-chegar-detalhe',
    query: `para=${encodeURIComponent(SHOPPING)}`,
    location: true,
    ready: async (p) => {
      const first = panel(p).getByRole('list', { name: 'Opções' }).getByRole('link').first();
      await first.waitFor({ timeout: 20_000 });
      await first.click();
      await p.waitForURL(/opcao=/);
      await p.waitForTimeout(1200);
    },
  },
  {
    name: 'destino-busca',
    query: 'escolher=para',
    location: true,
    ready: async (p) => {
      await heading(p).waitFor();
      await p.waitForTimeout(600);
    },
  },
];

export async function prepareContext(ctx: BrowserContext, v: AlignView): Promise<void> {
  if (v.location) {
    await ctx.grantPermissions(['geolocation']);
    await ctx.setGeolocation(ORIGIN);
  }
  await ctx.addInitScript(
    ([favs, seed]) => {
      if (seed) localStorage.setItem('parada:favoritos', favs);
    },
    [FAVS, v.favs ? '1' : ''] as const,
  );
}
