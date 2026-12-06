/**
 * The app's own vite.config.ts with a private dependency cache, so the suite's dev server can run
 * next to a developer's `pnpm dev` without the two rewriting one optimizer cache.
 */
import { mergeConfig } from 'vite';
import app from '../vite.config.ts';

// The lazy trip chunk is transformed at start: four workers asking a cold server for its modules at
// once left router-build/-rank/-search unanswered (Vite 8.4.1, docs/como-chegar-implementacao.md).
export default mergeConfig(app, {
  cacheDir: 'node_modules/.vite-e2e',
  clearScreen: false,
  server: {
    warmup: { clientFiles: ['./src/ui/trip/plan.tsx', './src/ui/trip/places.ts'] },
    // Test output and builds written while the suite runs (several runs can share one checkout,
    // each with its own results folder): watching them reloaded every open page mid-test.
    watch: { ignored: ['**/e2e/.results*/**', '**/e2e/.dist*/**', '**/.perf/**'] },
  },
});
