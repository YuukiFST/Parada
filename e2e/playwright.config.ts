/**
 * E2E suite of Parada, on Flashwright (`@playwright/test` is the `npm:flashwright-test` alias, the same
 * pin as the toolkit's decision 0018; parity on this codebase in docs/EVIDENCIAS.md).
 *
 * Two servers, both started and stopped by the runner:
 *   - dev (Vite, port 5181): every journey runs on `?fake=1`, the seeded fake network and fleet of
 *     src/dev/fakes.ts. Deterministic, and never touches the live feed.
 *   - prod (vite build into e2e/.dist + vite preview, port 4181): only the offline journey, which
 *     needs the service worker. The fakes do not exist in a production build, so /api/vehicles is
 *     answered from a recorded frame (e2e/support/network.ts).
 *   - sub (the same production build with BASE_PATH=/sub/, into e2e/.dist-sub, port 4182): only
 *     the subpath journey (specs/subpath.spec.ts), proving the app works away from a domain root.
 *
 * Run with `pnpm e2e` (e2e/run.mjs); arguments pass through (`pnpm e2e --project=phone`,
 * `pnpm e2e --update-snapshots`).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
export const DEV_URL = 'http://127.0.0.1:5181';
export const PROD_URL = 'http://127.0.0.1:4181';
export const SUB_URL = 'http://127.0.0.1:4182/sub/';

export default defineConfig({
  testDir: path.join(HERE, 'specs'),
  fullyParallel: true,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 4,
  retries: 0,
  forbidOnly: true,
  timeout: 45_000,
  reporter: [['list']],
  outputDir: path.join(HERE, '.results'),
  snapshotPathTemplate: '{testDir}/../snapshots/{platform}/{projectName}/{arg}{ext}',
  updateSnapshots: 'missing',
  expect: {
    timeout: 10_000,
    toHaveScreenshot: { maxDiffPixels: 0, animations: 'disabled', caret: 'hide' },
  },
  use: {
    baseURL: DEV_URL,
    locale: 'pt-BR',
    timezoneId: 'America/Cuiaba',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command:
        'pnpm exec vite --config e2e/vite.config.ts --bypass-lock --port 5181 --strictPort --host 127.0.0.1',
      url: `${DEV_URL}/?fake=1`,
      reuseExistingServer: false,
      cwd: ROOT,
      timeout: 120_000,
      stdout: 'ignore',
    },
    {
      command:
        'pnpm exec vite build --config e2e/vite.config.ts --outDir e2e/.dist --emptyOutDir --logLevel error && pnpm exec vite preview --config e2e/vite.config.ts --bypass-lock --outDir e2e/.dist --port 4181 --strictPort --host 127.0.0.1',
      url: PROD_URL,
      reuseExistingServer: false,
      cwd: ROOT,
      timeout: 180_000,
      stdout: 'ignore',
    },
    {
      command:
        'pnpm exec vite build --config e2e/vite.config.ts --outDir e2e/.dist-sub --emptyOutDir --logLevel error && pnpm exec vite preview --config e2e/vite.config.ts --bypass-lock --outDir e2e/.dist-sub --port 4182 --strictPort --host 127.0.0.1',
      url: SUB_URL,
      env: { BASE_PATH: '/sub/' },
      reuseExistingServer: false,
      cwd: ROOT,
      timeout: 180_000,
      stdout: 'ignore',
    },
  ],
  projects: [
    {
      name: 'phone',
      use: {
        ...devices['Pixel 7'],
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
