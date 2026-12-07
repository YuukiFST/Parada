import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

// A range on screen promises that about 8 in 10 buses come inside it. Replays the committed
// recordings through the real command, warm and just opened.
it(
  'the minutes range on screen still holds 75 to 85 % of the recorded arrivals',
  { timeout: 120_000 },
  () => {
    const root = resolve(import.meta.dirname, '../..');
    const run = spawnSync(process.execPath, ['scripts/eval/faixas.ts', '--check'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
  },
);
