import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

// The scoreboard decides which predictions riders see: neither it nor the engine it scores may
// drift unnoticed. Replays a committed recording through the real command.
it(
  'the arrival scoreboard still gives the pinned numbers for the engine',
  { timeout: 90_000 },
  () => {
    const root = resolve(import.meta.dirname, '../..');
    const run = spawnSync(process.execPath, ['scripts/eval/previsoes.ts', '--check'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
  },
);
