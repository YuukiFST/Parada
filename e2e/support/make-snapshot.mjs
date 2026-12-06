// Extracts one upstream frame from the committed live recording into a small fixture the E2E suite
// and the perf ratchet serve as /api/vehicles, so neither ever reaches the live feed.
// Usage: node e2e/support/make-snapshot.mjs [frameIndex=0]
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'fixtures/live/vehicles-2026-12-05.ndjson';
const OUT = 'e2e/fixtures/vehicles-frame.json';
const idx = Number(process.argv[2] ?? 0);
const lines = readFileSync(SRC, 'utf8').split('\n').filter(Boolean);
const frame = JSON.parse(lines[idx]);
writeFileSync(OUT, JSON.stringify(frame) + '\n');
console.log(`${OUT}: frame ${idx} of ${lines.length}, ${frame.payload.vehicles.length} vehicles`);
