import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { packRoads, type PackedRoads } from '../../coletor/rede';
import { ROOT, loadNetwork } from '../eval/aprendizado/rede';
import { buildSegments } from '../eval/aprendizado/trechos';

/** Same hash as `VITE_DATA_VERSION` (vite.config.ts): the app ignores a pace made for other data. */
function dataVersion(): string {
  const hash = createHash('sha256');
  for (const f of ['network.json', 'schedules.json'])
    hash.update(readFileSync(resolve(ROOT, 'public/data', f)));
  return hash.digest('hex').slice(0, 12);
}

export function buildPackedRoads(): PackedRoads {
  const network = loadNetwork();
  return packRoads(network, buildSegments(network), dataVersion());
}
