#!/usr/bin/env node
// `pnpm e2e`: runs the Flashwright suite with e2e/playwright.config.ts. Arguments pass through.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
if (!existsSync(cli)) {
  console.error('e2e: @playwright/test (flashwright-test) is not installed: run pnpm install.');
  process.exit(1);
}
const r = spawnSync(
  process.execPath,
  [cli, 'test', '-c', path.join(HERE, 'playwright.config.ts'), ...process.argv.slice(2)],
  { cwd: ROOT, stdio: 'inherit' },
);
process.exit(r.status ?? 1);
